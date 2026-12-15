const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { PrismaClient } = require('@prisma/client')
const { report } = require('../scripts/pilot.cjs')

test('pilot counts distinct lessons, mature pairs, edited publications and first submissions', async t => {
  const db = new PrismaClient()
  t.after(() => db.$disconnect())
  const rollback = new Error('test complete')
  await assert.rejects(db.$transaction(async tx => {
    const at = hours => new Date(Date.UTC(2025, 0, 1, hours))
    const user = async role => (await tx.user.create({ data: {
      role, email: randomUUID() + '@example.test', passwordHash: 'invalid', displayName: 'Private',
    } })).id
    const tutorId = await user('TUTOR')
    const read = end => report(tx, at(0), at(end), [tutorId])
    assert.equal((await read(400)).repeatedNextWeek.percent, null)
    const invite = { tutorId, createdAt: at(0), expiresAt: at(168) }
    await tx.invite.create({ data: { ...invite, tokenHash: randomUUID() } })
    for (const join of [1, 2, 100]) {
      const studentId = await user('STUDENT')
      await tx.invite.create({ data: { ...invite, tokenHash: randomUUID(), studentId, acceptedAt: at(join) } })
      const tutorStudentId = (await tx.tutorStudent.create({ data: { tutorId, studentId } })).id
      const plan = hours => tx.lesson.create({ data: {
        tutorStudentId, subject: 'Private', createdAt: at(join + hours),
        startsAt: at(join + hours + 1), completedAt: at(join + hours + 2), status: 'COMPLETED',
      } })
      const issue = async (lesson, offset) => {
        const createdAt = at(join + offset)
        const hw = await tx.homework.create({ data: { title: 'Private', tutorId, subject: 'Private', lessonId: lesson.id, createdAt } })
        return tx.homeworkRecipient.create({ data: { tutorStudentId, homeworkId: hw.id, createdAt } })
      }
      const first = await plan(3)
      const task = await issue(first, 6)
      if (join === 1) {
        for (const attemptNumber of [1, 2]) {
          await tx.submission.create({ data: { recipientId: task.id, clientRequestId: randomUUID(), attemptNumber, body: 'Private', submittedAt: at(8 + attemptNumber) } })
        }
        await issue(await plan(166), 168)
      } else await issue(first, 180)
    }
    const material = await tx.material.create({ data: { title: 'Private', subject: 'Private', ownerTutorId: tutorId, publishedAt: at(90) } })
    for (const edited of [true, false]) {
      await tx.aiRequest.create({ data: {
        tutorId, subject: 'Private', topic: 'Private', level: 'Private', kind: 'Задание',
        clientRequestId: randomUUID(), generatedAt: at(20), edited, state: edited ? 'SAVED' : 'DISCARDED',
        materialId: edited ? material.id : null,
      } })
    }
    const data = await read(400)
    assert.equal(data.invitationsAccepted.percent, 75)
    assert.equal(data.medianHoursToAssignment, 3)
    assert.equal(data.lessonWithHomework.n, 3)
    assert.deepEqual(data.homeworkAnswered, { n: 1, total: 6, percent: 16.7 })
    assert.deepEqual(data.repeatedNextWeek, { n: 1, total: 2, percent: 50 })
    assert.equal(data.editedDraftsPublished.percent, 50)
    assert.equal((await read(337)).repeatedNextWeek.total, 1)
    assert.equal((await read(90)).editedDraftsPublished.n, 0)
    assert.ok(!JSON.stringify(data).includes(tutorId))
    assert.ok(!JSON.stringify(data).includes('Private'))
    throw rollback
  }), err => {
    if (err !== rollback) throw err
    return true
  })
})
