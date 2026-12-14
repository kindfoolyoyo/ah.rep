// Run only against the disposable CI database after migrations and build.
require('reflect-metadata')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { mkdtemp, rm, stat } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { buffer } = require('node:stream/consumers')
const { DatabaseService } = require('../dist/database/database.service')
const { FileScanner } = require('../dist/homework/file-scanner')
const { LocalFileStorage } = require('../dist/homework/file-storage')
const { FilesService } = require('../dist/homework/files.service')
const { HomeworkService } = require('../dist/homework/homework.service')
const { ALLOWED_FILES, LIMITS } = require('../dist/homework/homework.rules')

const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
const blob = { originalname: 'task.png', buffer: bytes, size: bytes.length }
const hasStatus = code => err => err.getStatus?.() === code

test('web and backend agree on file types and max size', async () => {
  const { ACCEPT, MAX_FILE_BYTES } = await import('../../web/src/homework/logic.ts')
  assert.deepEqual(ACCEPT.split(',').sort(), Object.keys(ALLOWED_FILES).map(ext => '.' + ext).sort())
  assert.equal(MAX_FILE_BYTES, LIMITS.fileBytes)
})

test('attachment lifecycle with a real database, filesystem and ClamD', async t => {
  const db = new DatabaseService()
  const root = await mkdtemp(join(tmpdir(), 'rep-files-'))
  process.env.FILES_DIR = root
  t.after(async () => { await db.$disconnect(); await rm(root, { recursive: true }) })
  const storage = new LocalFileStorage()
  const scanner = new FileScanner()
  const files = new FilesService(db, storage, scanner)
  const homework = new HomeworkService(db, files)
  const user = role => db.user.create({ data: { email: randomUUID() + '@example.invalid', role, displayName: role, passwordHash: 'unusable' } })
  const tutor = await user('TUTOR')
  const student = await user('STUDENT')
  const other = await user('STUDENT')
  const link = await db.tutorStudent.create({ data: { tutorId: tutor.id, studentId: student.id } })
  const download = async (actor, id) => buffer((await files.openForDownload(actor, id)).stream)

  await t.test('reject wrong signatures, disguised containers and oversized buffers', async () => {
    await assert.rejects(files.upload(student, { ...blob, originalname: 'fake.pdf' }), hasStatus(400))
    await assert.rejects(files.upload(student, { ...blob, buffer: Buffer.alloc(LIMITS.fileBytes + 1) }), hasStatus(400))
    await assert.rejects(files.upload(student, { ...blob, originalname: 'fake.docx', buffer: Buffer.from([80,75,3,4,0,0,0,0]) }), hasStatus(400))
    const row = await db.file.findFirstOrThrow({ where: { ownerId: student.id, originalName: 'fake.docx' } })
    assert.equal(row.status, 'REJECTED')
    await assert.rejects(stat(join(root, row.storageKey)), { code: 'ENOENT' })
  })

  await t.test('a positive scanner verdict denies publication', async () => {
    const { createServer } = require('node:net')
    const server = createServer(socket => socket.once('data', () => socket.end('stream: Test FOUND\0')))
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const port = process.env.CLAMD_PORT
    try {
      process.env.CLAMD_PORT = String(server.address().port)
      await assert.rejects(files.upload(student, { ...blob, originalname: 'blocked.png' }), hasStatus(400))
      const row = await db.file.findFirstOrThrow({ where: { ownerId: student.id, originalName: 'blocked.png' } })
      assert.equal(row.status, 'REJECTED')
      await assert.rejects(download(student, row.id), hasStatus(404))
    } finally {
      if (port === undefined) delete process.env.CLAMD_PORT
      else process.env.CLAMD_PORT = port
      server.close()
    }
  })

  const task = await files.upload(tutor, blob)
  const material = await db.material.create({ data: {
    ownerTutorId: tutor.id, title: 'Lesson', subject: 'Math', files: { create: { fileId: task.id } },
  } })
  const hw = await db.homework.create({ data: {
    tutorId: tutor.id, title: 'Practice', subject: 'Math', materials: { create: { materialId: material.id } },
    recipients: { create: { tutorStudentId: link.id } },
  }, include: { recipients: true } })
  const recipient = hw.recipients[0].id
  await t.test('publication grants access only to the intended student', async () => {
    await assert.rejects(download(student, task.id), hasStatus(404))
    await db.material.update({ where: { id: material.id }, data: { publishedAt: new Date() } })
    assert.deepEqual(await download(student, task.id), bytes)
    await assert.rejects(download(other, task.id), hasStatus(404))
    await assert.rejects(files.assertAttachable(student.id, [task.id]), hasStatus(400))
  })

  await t.test('a scanner outage blocks files but leaves text submissions available', async () => {
    const port = process.env.CLAMD_PORT
    try {
      process.env.CLAMD_PORT = '0'
      await assert.rejects(files.upload(student, blob), hasStatus(503))
    } finally {
      if (port === undefined) delete process.env.CLAMD_PORT
      else process.env.CLAMD_PORT = port
    }
    const answer = await homework.submit(student.id, recipient, { body: '42', clientRequestId: randomUUID() })
    assert.equal(answer.body, '42')
  })

  await t.test('retry succeeds and access is reevaluated after archiving', async () => {
    const answer = await files.upload(student, blob)
    await assert.rejects(download(tutor, answer.id), hasStatus(404))
    await homework.submit(student.id, recipient, { fileIds: [answer.id], clientRequestId: randomUUID() })
    assert.deepEqual(await download(tutor, answer.id), bytes)
    await assert.rejects(download(other, answer.id), hasStatus(404))
    await db.tutorStudent.update({ where: { id: link.id }, data: { status: 'ARCHIVED' } })
    await assert.rejects(download(tutor, answer.id), hasStatus(404))
    await assert.rejects(download(student, task.id), hasStatus(404))
    assert.deepEqual(await download(student, answer.id), bytes)
  })

  await t.test('pending files cannot be used and simultaneous reservations respect quota', async () => {
    const pending = await db.file.create({ data: {
      ownerId: other.id, storageKey: randomUUID(), originalName: 'pending.png',
      mediaType: 'image/png', sizeBytes: 200 * 1024 * 1024 - bytes.length,
    } })
    await assert.rejects(download(other, pending.id), hasStatus(404))
    await assert.rejects(files.assertAttachable(other.id, [pending.id]), hasStatus(400))
    const results = await Promise.allSettled([files.upload(other, blob), files.upload(other, blob)])
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1)
    assert.equal(results.find(r => r.status === 'rejected').reason.getStatus(), 413)
    await db.file.update({ where: { id: pending.id }, data: { createdAt: new Date(0) } })
    await files.upload(other, blob)
    assert.equal((await db.file.findUniqueOrThrow({ where: { id: pending.id } })).status, 'REJECTED')
  })
})
