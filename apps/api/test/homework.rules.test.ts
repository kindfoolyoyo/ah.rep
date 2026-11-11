import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkUpload, homeworkStatus, nextAttemptNumber, parseFeedback, parseHomework, parseMaterial, parseSubmission, safeFileName } from '../src/homework/homework.rules.ts'

const now = new Date('2026-11-11T12:00:00Z')
const bytes = (...values: number[]) => new Uint8Array([...values, 0, 0, 0, 0])

test('files are accepted only when extension, size and real content agree', () => {
  assert.deepEqual(checkUpload({ originalName: 'Past Simple.pdf', sizeBytes: 1000, head: bytes(0x25, 0x50, 0x44, 0x46) }),
    { ok: true, mediaType: 'application/pdf', safeName: 'Past Simple.pdf' })
  assert.equal(checkUpload({ originalName: 'ДЗ.DOCX', sizeBytes: 1000, head: bytes(0x50, 0x4b, 0x03, 0x04) }).ok, true)
  assert.equal(checkUpload({ originalName: 'slides.pptx', sizeBytes: 1000, head: bytes(0x50, 0x4b, 0x03, 0x04) }).ok, true)
  assert.equal(checkUpload({ originalName: 'photo.jpg', sizeBytes: 1000, head: bytes(0xff, 0xd8, 0xff) }).ok, true)
  // переименованный exe/html не проходит
  assert.equal(checkUpload({ originalName: 'virus.pdf', sizeBytes: 1000, head: bytes(0x4d, 0x5a) }).ok, false)
  assert.equal(checkUpload({ originalName: 'page.html', sizeBytes: 1000, head: bytes(0x3c) }).ok, false)
  assert.equal(checkUpload({ originalName: 'big.pdf', sizeBytes: 21 * 1024 * 1024, head: bytes(0x25, 0x50, 0x44, 0x46) }).ok, false)
  assert.equal(checkUpload({ originalName: 'empty.pdf', sizeBytes: 0, head: bytes() }).ok, false)
})

test('file names cannot carry paths or header-breaking characters', () => {
  assert.equal(safeFileName('../../etc/passwd'), 'passwd')
  assert.equal(safeFileName('C:\\Users\\a\\work "final".docx'), 'work final.docx')
  assert.equal(safeFileName('\n'), 'file')
})

test('homework needs a title, subject, recipients and either text or a material', () => {
  const ok = parseHomework({ title: ' Past Simple ', subject: 'Английский', instructions: 'Сделать упр. 3', studentIds: ['s1', 's1', 's2'] }, now)
  assert.ok('value' in ok)
  assert.equal(ok.value.title, 'Past Simple')
  assert.deepEqual(ok.value.studentIds, ['s1', 's2'])
  assert.equal(ok.value.dueAt, null)

  const onlyMaterial = parseHomework({ title: 'A', subject: 'B', materialIds: ['m1'], studentIds: ['s1'] }, now)
  assert.ok('value' in onlyMaterial)

  const bad = parseHomework({ title: '', subject: '', studentIds: [], dueAt: '2026-11-10T10:00:00Z' }, now)
  assert.ok('errors' in bad)
  assert.deepEqual(bad.errors.map(e => e.field).sort(), ['dueAt', 'instructions', 'studentIds', 'subject', 'title'])

  const wrongTypes = parseHomework({ title: 'A', subject: 'B', instructions: 'x', studentIds: 's1', materialIds: [1] }, now)
  assert.ok('errors' in wrongTypes)
  assert.deepEqual(wrongTypes.errors.map(e => e.field).sort(), ['materialIds', 'studentIds'])
})

test('a submission needs text or a file and a request id for safe retries', () => {
  assert.ok('value' in parseSubmission({ body: 'ответ', clientRequestId: 'req-12345' }))
  assert.ok('value' in parseSubmission({ fileIds: ['f1'], clientRequestId: 'req-12345' }))
  const empty = parseSubmission({ body: '   ', clientRequestId: 'x' })
  assert.ok('errors' in empty)
  assert.deepEqual(empty.errors.map(e => e.field).sort(), ['body', 'clientRequestId'])
})

test('materials and feedback validate their fields', () => {
  assert.ok('value' in parseMaterial({ title: 'Неправильные глаголы', subject: 'Английский', fileIds: ['f1'] }))
  assert.ok('errors' in parseMaterial({ title: 'Пусто', subject: 'Английский' }))
  assert.deepEqual(parseFeedback({ grade: ' 5 ' }), { value: { feedback: '', grade: '5' } })
  assert.ok('errors' in parseFeedback({}))
})

test('status is derived from attempts: the latest attempt decides', () => {
  const due = new Date('2026-11-12T12:00:00Z')
  const past = new Date('2026-11-10T12:00:00Z')
  assert.equal(homeworkStatus(due, [], now), 'assigned')
  assert.equal(homeworkStatus(null, [], now), 'assigned')
  assert.equal(homeworkStatus(past, [], now), 'overdue')
  assert.equal(homeworkStatus(past, [{ attemptNumber: 1, reviewedAt: null }], now), 'submitted')
  assert.equal(homeworkStatus(due, [{ attemptNumber: 1, reviewedAt: now }], now), 'reviewed')
  // ученик пересдал после проверки — снова ждёт проверки
  assert.equal(homeworkStatus(due, [{ attemptNumber: 2, reviewedAt: null }, { attemptNumber: 1, reviewedAt: now }], now), 'submitted')
  assert.equal(nextAttemptNumber([]), 1)
  assert.equal(nextAttemptNumber([1, 3, 2]), 4)
})
