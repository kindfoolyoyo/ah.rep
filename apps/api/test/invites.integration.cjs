require('reflect-metadata')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID, createHash } = require('node:crypto')
const { NestFactory } = require('@nestjs/core')
const { AppModule } = require('../dist/app.module')
const { DatabaseService } = require('../dist/database/database.service')

test('invitations across independent sessions', async t => {
  assert.equal(process.env.LOCAL_MAILPIT, '1')
  assert.notEqual(process.env.NODE_ENV, 'production')
  process.env.NODE_ENV = 'test' // Drive the worker explicitly during failure and restart tests.
  const { NotificationWorker } = require('../dist/notifications/worker')
  async function start() {
    const instance = await NestFactory.create(AppModule, { logger: ['error'] })
    instance.setGlobalPrefix('api')
    await instance.listen(0, '127.0.0.1')
    return instance
  }
  let app = await start()
  t.after(() => app.close())
  const db = app.get(DatabaseService)
  let base = (await app.getUrl()) + '/api/'
  const call = async (cookie, path, body, expected = body ? 201 : 200, origin = process.env.WEB_ORIGIN) => {
    const res = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { cookie, origin, 'X-REP': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = await res.json()
    if (expected) assert.equal(res.status, expected, path + ' ' + (data.message ?? ''))
    return { data, status: res.status, cookie: res.headers.get('set-cookie')?.split(';')[0] }
  }
  async function login(name, role, email = randomUUID() + '@example.test', password) {
    await call('', 'auth/code', { email })
    const mailbox = 'http://127.0.0.1:8025/api/v1/'
    const list = await (await fetch(mailbox + 'messages')).json()
    const msg = list.messages.find(m => m.Subject === 'Код входа в REP' && m.To.some(to => to.Address === email))
    assert.ok(msg)
    const mail = await (await fetch(mailbox + 'message/' + msg.ID)).json()
    const code = mail.Text.match(/[0-9]{8}/)[0]
    const { cookie } = await call('', 'auth/verify', { email, name, role, code, password })
    await call('', 'auth/verify', { email, code }, 400)
    const { me } = (await call(cookie, 'relationships')).data
    return { cookie, email, id: me.id, role: me.role }
  }
  const issue = async actor => (await call(actor.cookie, 'invites', {})).data
  const accept = (actor, link, status) => call(actor.cookie, 'invites/accept', { token: link.token, consent: true }, status)
  const people = async actor => (await call(actor.cookie, 'relationships')).data.people.map(p => p.id).sort()
  const tutor = await login('Татьяна', 'TUTOR')
  const second = await login('Пётр', 'TUTOR')
  const first = await issue(tutor)
  const student = await login('Анна', 'STUDENT')
  const other = await login('Иван', 'STUDENT')

  await t.test('private AI drafts, budget, idempotency and ambiguous timeout', async () => {
    const { AiWorker } = require('../dist/ai/ai.worker')
    const worker = app.get(AiWorker)
    const endpoint = 'ai-drafts'
    const params = { subject: 'Алгебра', topic: 'Дроби', kind: 'Задание', level: '6 класс' }
    const input = { ...params, clientRequestId: randomUUID(), studentId: student.id, answer: 'Не отправлять', fileIds: ['secret'] }
    const create = () => call(tutor.cookie, endpoint, input)
    const current = async () => (await call(tutor.cookie, endpoint)).data.draft
    const original = global.fetch
    const sent = []
    const run = async fail => {
      global.fetch = async (url, opts) => {
        sent.push(JSON.parse(opts.body))
        if (fail) throw new Error('timeout')
        return Response.json({ result: { alternatives: [{ status: 'ALTERNATIVE_STATUS_FINAL', message: { text: 'Сложите дроби' } }] } })
      }
      try { await Promise.all([worker.poll(), worker.poll()]) } finally { global.fetch = original }
    }
    const monthly = await db.aiRequest.count()
    Object.assign(process.env, { AI_API_KEY: 'test', AI_MODEL_URI: 'gpt://test/model', AI_MONTHLY_REQUESTS: String(monthly + 3) })
    await call(student.cookie, endpoint, input, 403)
    await call(student.cookie, endpoint, undefined, 403)
    await call(tutor.cookie, endpoint, { ...input, topic: tutor.email }, 400)
    const [a, b] = await Promise.all([create(), create()])
    assert.equal(a.data.id, b.data.id)
    await call(tutor.cookie, endpoint, { ...input, clientRequestId: randomUUID() }, 409)
    await run(false)
    assert.equal(sent.length, 1)
    assert.deepEqual(JSON.parse(sent[0].messages[1].text), params)
    assert.ok(!JSON.stringify(sent).includes(student.id))
    assert.equal((await current()).result, 'Сложите дроби')
    assert.equal((await call(second.cookie, endpoint)).data.draft, null)
    const save = endpoint + '/' + a.data.id + '/save'
    const edited = { title: 'Дроби', subject: 'Алгебра', body: 'Сложите две дроби' }
    await call(second.cookie, save, edited, 404)
    const [left, right] = await Promise.all([call(tutor.cookie, save, edited), call(tutor.cookie, save, edited)])
    assert.equal(left.data.id, right.data.id)
    const material = await db.material.findUniqueOrThrow({ where: { id: left.data.id } })
    assert.equal(material.publishedAt, null)
    assert.equal(material.body, edited.body)
    input.clientRequestId = randomUUID()
    const next = await create()
    await run(false)
    await call(tutor.cookie, endpoint + '/' + next.data.id + '/discard', {})
    assert.equal(await current(), null)
    input.clientRequestId = randomUUID()
    await create()
    await run(true)
    await create()
    await run(false)
    assert.equal((await current()).state, 'UNKNOWN')
    assert.equal(sent.length, 3)
    await call(second.cookie, endpoint, input, 429)
    for (const key of ['AI_API_KEY', 'AI_MODEL_URI', 'AI_MONTHLY_REQUESTS']) delete process.env[key]
  })
  await t.test('hash only, seven days, no implicit acceptance or role escalation', async () => {
    const row = await db.invite.findUniqueOrThrow({ where: { id: first.id } })
    assert.equal(row.tokenHash, createHash('sha256').update(first.token).digest('hex'))
    assert.ok(Math.abs(+row.expiresAt - +row.createdAt - 7 * 86400000) < 5000)
    await call('', 'invites', {}, 401)
    await call(tutor.cookie, 'invites', {}, 403, 'https://other.invalid')
    await call(student.cookie, 'invites', {}, 403)
    await accept(second, first, 403)
    await call(student.cookie, 'invites/accept', { token: first.token }, 400)
    await db.user.update({ where: { id: student.id }, data: { emailVerifiedAt: null } })
    await accept(student, first, 403)
    await db.user.update({ where: { id: student.id }, data: { emailVerifiedAt: new Date() } })
    const { data } = await call(student.cookie, 'invites/preview', { token: first.token })
    assert.deepEqual(data.tutor, { id: tutor.id, displayName: 'Татьяна' })
    assert.deepEqual(await people(student), [])
  })
  await t.test('one token has exactly one winner, repeated links never duplicate the pair', async () => {
    const results = await Promise.all([accept(student, first, 0), accept(student, first, 0)])
    assert.deepEqual(results.map(r => r.status).sort(), [201, 409])
    await accept(other, first, 409)
    await accept(student, await issue(tutor))
    assert.deepEqual(await people(tutor), [student.id])
    assert.deepEqual(await people(second), [])
    assert.deepEqual(await people(other), [])
  })
  await t.test('lesson determines recipient and subject, foreign materials and lessons are refused', async () => {
    const input = { subject: 'Алгебра', studentId: student.id, startsAt: new Date().toISOString() }
    await call(student.cookie, 'lessons', input, 403)
    await call(second.cookie, 'lessons', input, 404)
    const lesson = (await call(tutor.cookie, 'lessons', input)).data
    const access = 'board-access/' + lesson.id
    assert.deepEqual((await call(tutor.cookie, access)).data, { enabled: false })
    process.env.WHITEBOARD_ENABLED = '1'
    await call('', access, undefined, 401)
    await call(second.cookie, access, undefined, 404)
    await call(other.cookie, access, undefined, 404)
    assert.equal((await call(tutor.cookie, access)).data.role, 'teacher')
    assert.equal((await call(student.cookie, access + '?role=teacher')).data.role, 'student')
    delete process.env.WHITEBOARD_ENABLED
    const material = { title: 'Памятка', subject: input.subject, body: 'Формула', fileIds: [] }
    const mine = (await call(tutor.cookie, 'materials', material)).data
    const foreign = (await call(second.cookie, 'materials', material)).data
    const task = {
      lessonId: lesson.id, title: 'Примеры', instructions: 'Решить', clientRequestId: randomUUID(),
      subject: 'Подмена', studentIds: [other.id], dueAt: new Date(Date.now() + 86400000).toISOString(),
    }
    await call(second.cookie, 'tutor/homework', task, 404)
    await call(tutor.cookie, 'tutor/homework', { ...task, materialIds: [foreign.id] }, 400)
    await call(tutor.cookie, 'tutor/homework', { ...task, materialIds: [mine.id] }, 400)
    await call(tutor.cookie, 'lessons/' + lesson.id + '/materials', { materialId: foreign.id }, 404)
    await call(tutor.cookie, 'lessons/' + lesson.id + '/materials', { materialId: mine.id })
    const send = async () => (await call(tutor.cookie, 'tutor/homework', { ...task, materialIds: [mine.id] })).data
    const saved = await send()
    assert.equal((await send()).id, saved.id)
    assert.equal(saved.lesson.id, lesson.id)
    assert.equal(saved.subject, input.subject)
    assert.deepEqual(saved.recipients.map(r => r.student.id), [student.id])
    assert.deepEqual((await call(other.cookie, 'student/homework')).data, [])
    assert.deepEqual((await call(second.cookie, 'lessons')).data, [])
    const url = 'student/homework/' + saved.recipients[0].id
    await call(other.cookie, url, undefined, 404)
    const detail = (await call(student.cookie, url)).data
    assert.equal(detail.lesson.id, lesson.id)
    assert.equal(detail.materials[0].body, material.body)
    assert.equal(detail.dueAt, task.dueAt)
  })
  await t.test('existing student joins another tutor after login, with isolated lists', async context => {
    const next = await issue(second)
    await call(student.cookie, 'auth/logout', {})
    await call(student.cookie, 'relationships', undefined, 401)
    const again = await login('Другое имя', 'TUTOR', student.email)
    assert.equal(again.role, 'STUDENT')
    await accept(again, next)
    await accept(other, await issue(second))
    assert.deepEqual(await people(again), [tutor.id, second.id].sort())
    await context.test('only the selected student can read a published lesson and its files after login', async () => {
      const lesson = (await call(second.cookie, 'lessons', {
        studentId: other.id, subject: 'Алгебра', startsAt: '2037-01-03T11:00:00.000Z',
      })).data
      const path = 'lessons/' + lesson.id + '/materials'
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
      const form = new FormData()
      form.append('file', new Blob([png], { type: 'image/png' }), 'diagram.png')
      const uploaded = await fetch(base + 'files', {
        method: 'POST', headers: { cookie: second.cookie, origin: process.env.WEB_ORIGIN, 'X-REP': '1' }, body: form,
      })
      assert.equal(uploaded.status, 201)
      const file = await uploaded.json()
      const download = 'files/' + file.id + '/download'
      const input = { title: 'График', subject: 'Алгебра', body: 'Исходный текст', fileIds: [file.id] }
      const draft = (await call(second.cookie, 'materials', input)).data
      const read = path + '/' + draft.id
      const publish = { materialId: draft.id }
      await call(other.cookie, read, undefined, 404)
      await call(other.cookie, download, undefined, 404)
      await call(other.cookie, path, publish, 403)
      await call(tutor.cookie, path, publish, 404)
      await Promise.all([call(second.cookie, path, publish), call(second.cookie, path, publish)])
      const rows = (await call(other.cookie, 'lessons')).data
      assert.equal(rows.find(l => l.id === lesson.id).materials.length, 1)
      await call(again.cookie, read, undefined, 404)
      await call(again.cookie, download, undefined, 404)
      await call(tutor.cookie, read, undefined, 404)
      const copy = (await call(second.cookie, 'materials/' + draft.id + '/copy', {})).data
      const edit = id => fetch(base + 'materials/' + id, {
        method: 'PATCH', headers: { cookie: second.cookie, origin: process.env.WEB_ORIGIN, 'X-REP': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...input, body: 'Новый текст' }),
      })
      assert.equal((await edit(draft.id)).status, 409)
      assert.equal((await edit(copy.id)).status, 200)
      await call(other.cookie, path + '/' + copy.id, undefined, 404)
      await call(other.cookie, 'auth/logout', {})
      const nextSession = await login('Иван', 'STUDENT', other.email)
      other.cookie = nextSession.cookie
      assert.equal((await call(other.cookie, read)).data.body, input.body)
      const response = await fetch(base + download, { headers: { cookie: other.cookie } })
      assert.equal(response.status, 200)
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), png)
    })
    await context.test('only participants see the room and only the owning tutor completes it', async () => {
      const input = {
        studentId: student.id, subject: 'Практика', startsAt: '2037-01-05T11:00:00.000Z',
        meetingUrl: 'https://meet.google.com/abc-defg-hij', boardUrl: 'https://miro.com/app/board/demo',
      }
      for (const invalid of [
        { meetingUrl: 'https://unlisted.invalid/meeting' }, { boardUrl: 'https://meet.google.com/demo' },
        { boardUrl: 'http://miro.com/board' }, { meetingUrl: 'https://zoom.us.invalid/room' },
      ]) await call(tutor.cookie, 'lessons', { ...input, ...invalid }, 400)
      const created = (await call(tutor.cookie, 'lessons', input)).data
      const path = 'lessons/' + created.id
      const finish = path + '/complete'
      const read = async actor => (await call(actor.cookie, path)).data
      await call('', path, undefined, 401)
      await call(other.cookie, path, undefined, 404)
      await call(second.cookie, path, undefined, 404)
      const view = await read(again)
      assert.equal(view.student.id, student.id)
      assert.equal(view.tutor.id, tutor.id)
      assert.equal(view.meetingUrl, input.meetingUrl)
      assert.equal(view.boardUrl, input.boardUrl)
      assert.equal(view.canComplete, false)
      assert.equal((await read(tutor)).canComplete, true)
      const version = { version: view.version }
      await call(again.cookie, finish, version, 403)
      await call(second.cookie, finish, version, 404)
      await call(tutor.cookie, path + '/reschedule', { ...input, ...version, boardUrl: 'https://invalid.test' }, 400)
      await call(tutor.cookie, finish, { version: 5 }, 409)
      assert.equal((await read(again)).status, 'PLANNED')
      const results = await Promise.all([1, 2].map(() => call(tutor.cookie, finish, version, 0)))
      assert.deepEqual(results.map(r => r.status).sort(), [201, 409])
      for (const actor of [tutor, again]) {
        const history = await read(actor)
        assert.equal(history.status, 'COMPLETED')
        assert.ok(history.completedAt)
        assert.equal(history.meetingUrl, null)
        assert.equal(history.boardUrl, null)
        assert.equal(history.canComplete, false)
        await call(tutor.cookie, path + '/cancel', { version: history.version }, 409)
      }
    })
    await context.test('both schedules reject concurrent overlaps and preserve cancellations', async () => {
      const at = hour => new Date(Date.UTC(2035, 2, 1, hour)).toISOString()
      const slot = { subject: 'Алгебра', studentId: student.id, startsAt: at(10), durationMinutes: 60, meetingUrl: 'https://meet.google.com/call' }
      const list = async actor => (await call(actor.cookie, 'lessons')).data
      const book = (actor, patch = {}) => call(actor.cookie, 'lessons', { ...slot, ...patch }, 0)
      for (const bad of [{ durationMinutes: 0 }, { durationMinutes: 2.5 }, { meetingUrl: 'http://example.org' }]) {
        assert.equal((await book(tutor, bad)).status, 400)
      }
      const race = await Promise.all([book(tutor), book(second)])
      assert.deepEqual(race.map(r => r.status).sort(), [201, 409])
      const winner = race[0].status === 201 ? tutor : second
      const loser = winner === tutor ? second : tutor
      const id = race.find(r => r.status === 201).data.id
      const path = 'lessons/' + id
      const update = { ...slot, startsAt: at(11), version: 0 }
      await call(again.cookie, path + '/reschedule', update, 403)
      await call(loser.cookie, path + '/cancel', { version: 0 }, 404)
      assert.equal((await book(loser, { startsAt: at(9), durationMinutes: 61 })).status, 409)
      assert.equal((await book(loser, { startsAt: at(11) })).status, 201)
      await call(winner.cookie, path + '/reschedule', update, 409)
      await call(winner.cookie, path + '/reschedule', { ...update, startsAt: at(13) })
      const moved = (await list(again)).find(row => row.id === id)
      assert.equal(moved.startsAt, at(13))
      assert.equal(moved.meetingUrl, slot.meetingUrl)
      await call(winner.cookie, path + '/cancel', { version: 0 }, 409)
      await call(winner.cookie, path + '/cancel', { version: moved.version })
      const events = await db.notificationDelivery.findMany({
        where: { recipientId: student.id, eventKey: { in: ['SCHEDULED:' + id, 'RESCHEDULED:' + id + ':1', 'CANCELLED:' + id] } },
      })
      assert.equal(events.length, 3)
      for (const actor of [winner, again]) {
        const row = (await list(actor)).find(item => item.id === id)
        assert.equal(row.status, 'CANCELLED')
        assert.ok(row.cancelledAt)
      }
      assert.equal((await book(loser, { startsAt: at(13) })).status, 201)
      const sameTutor = await Promise.all([student, other].map(person => book(second, { startsAt: at(16), studentId: person.id })))
      assert.deepEqual(sameTutor.map(r => r.status).sort(), [201, 409])
    })
    assert.deepEqual(await people(second), [student.id, other.id].sort())
    assert.deepEqual(await people(tutor), [student.id])
  })
  await t.test('standalone homework supports multiple linked students without a lesson', async () => {
    const task = { subject: 'Физика', title: 'Задачи', instructions: 'Решить', studentIds: [student.id, other.id] }
    await call(tutor.cookie, 'tutor/homework', task, 400)
    const result = (await call(second.cookie, 'tutor/homework', task)).data
    const notices = await db.notificationDelivery.findMany({ where: { eventKey: 'ASSIGNED:' + result.id } })
    assert.deepEqual(notices.map(n => n.recipientId).sort(), [student.id, other.id].sort())
    assert.equal(result.lesson, null)
    assert.equal(result.recipients.length, 2)
    const inbox = (await call(other.cookie, 'student/homework')).data
    assert.equal(inbox[0].tutor.id, second.id)
    assert.equal(inbox[0].lesson, null)
  })
  await t.test('revocation and expiration return distinct messages', async () => {
    const link = await issue(tutor)
    const path = 'invites/' + link.id + '/revoke'
    await call(second.cookie, path, {}, 404)
    await call(tutor.cookie, path, {})
    assert.match((await accept(other, link, 410)).data.message, /отозвал/)
    const expired = await issue(tutor)
    await db.invite.update({ where: { id: expired.id }, data: { expiresAt: new Date(0) } })
    assert.match((await accept(other, expired, 410)).data.message, /истёк/)
    assert.deepEqual(await people(tutor), [student.id])
  })
  await t.test('two different students cannot claim the same invitation', async () => {
    const third = await login('Третий репетитор', 'TUTOR')
    const another = await login('Новый ученик', 'STUDENT')
    const link = await issue(third)
    const actors = [other, another]
    const results = await Promise.all(actors.map(actor => accept(actor, link, 0)))
    assert.deepEqual(results.map(r => r.status).sort(), [201, 409])
    const winner = actors[results.findIndex(r => r.status === 201)]
    assert.deepEqual(await people(third), [winner.id])
  })
  await t.test('password login, server role, session revocation and logout', async () => {
    const email = randomUUID() + '@example.test'
    const password = randomUUID()
    const first = await login('Аня', 'STUDENT', email, password)
    await call('', 'auth/login', { email, password }, 403, 'https://other.invalid')
    await call('', 'auth/login', { email, password: randomUUID() }, 401)
    const second = await call('', 'auth/login', { email, password, role: 'TUTOR' })
    const profile = (await call(second.cookie, 'auth/me')).data
    assert.equal(profile.id, first.id)
    assert.equal(profile.role, 'STUDENT')
    assert.equal(profile.displayName, 'Аня')
    assert.equal('passwordHash' in profile, false)
    await call(second.cookie, 'tutor/students', undefined, 403)
    await call(second.cookie, 'student/homework')
    await call(second.cookie, 'files', {}, 403, 'https://other.invalid')
    const replacement = randomUUID()
    const reset = await login('Другое имя', 'TUTOR', email, replacement)
    assert.equal(reset.role, 'STUDENT')
    for (const prior of [first, second]) await call(prior.cookie, 'auth/me', undefined, 401)
    await call('', 'auth/login', { email, password }, 401)
    const fresh = await call('', 'auth/login', { email, password: replacement })
    await call(fresh.cookie, 'auth/logout', {})
    await call(fresh.cookie, 'auth/me', undefined, 401)
  })
  await t.test('two attempts, distinct reviews and private attachments survive an API restart', async () => {
    const lesson = (await call(second.cookie, 'lessons', {
      subject: 'Алгебра', studentId: other.id, startsAt: new Date(Date.now() + 120 * 86400000).toISOString(),
    })).data
    const task = (await call(second.cookie, 'tutor/homework', {
      lessonId: lesson.id, subject: 'Алгебра', title: 'Вычисления', instructions: 'Покажите решение',
      studentIds: [other.id], clientRequestId: randomUUID(),
    })).data
    const detail = 'student/homework/' + task.recipients[0].id
    const submit = detail + '/submissions'
    const readTutor = 'tutor/homework/' + task.id
    const outsider = await login('Саша', 'STUDENT')
    const first = { body: 'Решение', fileIds: [], clientRequestId: randomUUID() }
    await call(other.cookie, submit, { ...first, body: '  ' }, 400)
    await call(outsider.cookie, submit, first, 404)
    const send = async () => (await call(other.cookie, submit, first)).data
    const [a, retry] = await Promise.all([send(), send()])
    assert.equal(a.id, retry.id)
    assert.equal(a.attemptNumber, 1)
    await call(other.cookie, submit, { ...first, body: 'Изменено' }, 409)

    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
    const form = new FormData()
    form.append('file', new Blob([png], { type: 'image/png' }), 'work.png')
    const upload = await fetch(base + 'files', {
      method: 'POST', headers: { cookie: other.cookie, origin: process.env.WEB_ORIGIN, 'X-REP': '1' }, body: form,
    })
    assert.equal(upload.status, 201)
    const file = await upload.json()
    const fileOnly = { fileIds: [file.id], clientRequestId: randomUUID() }
    const b = (await call(other.cookie, submit, fileOnly)).data
    assert.equal(b.attemptNumber, 2)
    assert.equal(b.files[0].id, file.id)
    const review = attempt => 'tutor/submissions/' + attempt.id + '/feedback'
    await call(tutor.cookie, review(a), { feedback: 'Чужой' }, 404)
    await call(other.cookie, review(a), { feedback: 'Подмена' }, 403)
    await call(second.cookie, review(a), { feedback: 'Покажи ход решения' }, 200)
    assert.equal((await call(other.cookie, detail)).data.status, 'submitted')
    await call(second.cookie, review(b), { feedback: 'Теперь верно', grade: '5' }, 200)

    await call(second.cookie, review(a), { feedback: 'Покажи ход решения' }, 200)
    await call('', 'notifications', undefined, 401)
    assert.deepEqual((await call(outsider.cookie, 'notifications')).data, [])
    const inbox = (await call(other.cookie, 'notifications')).data
    assert.equal(inbox.filter(n => n.title === 'Репетитор проверил ответ').length, 2)
    assert.doesNotMatch(JSON.stringify(inbox), /Решение|Покажи ход|Теперь верно|eventKey/)
    const submissions = await db.notificationDelivery.findMany({
      where: { eventKey: { in: [a, b].map(row => 'SUBMITTED:' + row.id) } },
    })
    assert.deepEqual(submissions.map(n => n.recipientId), [second.id, second.id])
    const reserve = (row, attempts) => db.notificationDelivery.update({
      where: { recipientId_eventKey: { recipientId: other.id, eventKey: 'REVIEWED:' + row.id } },
      data: { nextAttemptAt: new Date(0), attempts },
    })
    const recover = await reserve(a, 0)
    const exhausted = await reserve(b, 3)
    const job = id => app.get(DatabaseService).notificationDelivery.findUniqueOrThrow({ where: { id } })
    const original = global.fetch
    global.fetch = async () => new Response(null, { status: 503 })
    try {
      await app.get(NotificationWorker).poll()
    } finally {
      global.fetch = original
    }
    const pending = await job(recover.id)
    assert.equal(pending.status, 'PENDING')
    assert.equal(pending.attempts, 1)
    assert.equal(pending.lastError, 'DELIVERY_FAILED')
    assert.ok(pending.nextAttemptAt > new Date())
    assert.equal((await job(exhausted.id)).status, 'FAILED')
    assert.deepEqual((await call(other.cookie, 'notifications')).data, inbox)
    await reserve(a, 1)
    await app.close()
    app = await start()
    base = (await app.getUrl()) + '/api/'
    const worker = app.get(NotificationWorker)
    await Promise.all([worker.poll(), worker.poll()])
    const sent = await job(recover.id)
    assert.equal(sent.status, 'SENT')
    assert.equal(sent.attempts, 2)
    assert.equal(sent.lastError, null)
    assert.equal((await job(exhausted.id)).attempts, 4)
    const mailbox = 'http://127.0.0.1:8025/api/v1/'
    const list = await (await fetch(mailbox + 'messages?limit=100')).json()
    const reviews = list.messages.filter(m => m.Subject === 'Репетитор проверил ответ · REP' && m.To.some(to => to.Address === other.email))
    assert.equal(reviews.length, 1)
    const mail = await (await fetch(mailbox + 'message/' + reviews[0].ID)).json()
    assert.ok(mail.Text.includes('/#/connections/homework'))
    assert.doesNotMatch(mail.Text, /Решение|Покажи ход|Теперь верно/)
    assert.equal((await call(other.cookie, submit, fileOnly)).data.id, b.id)
    const studentView = (await call(other.cookie, detail)).data
    const tutorView = (await call(second.cookie, readTutor)).data.recipients[0]
    assert.deepEqual(tutorView.attempts, studentView.attempts)
    assert.equal(studentView.status, 'reviewed')
    assert.deepEqual(studentView.attempts.map(row => [row.id, row.body, row.feedback, row.grade]), [
      [b.id, null, 'Теперь верно', '5'], [a.id, 'Решение', 'Покажи ход решения', null],
    ])
    await call(outsider.cookie, detail, undefined, 404)
    await call(tutor.cookie, readTutor, undefined, 404)
    const download = 'files/' + file.id + '/download'
    await call(outsider.cookie, download, undefined, 404)
    await call(tutor.cookie, download, undefined, 404)
    const bytes = await fetch(base + download, { headers: { cookie: second.cookie } })
    assert.equal(bytes.status, 200)
    assert.deepEqual(Buffer.from(await bytes.arrayBuffer()), png)
    if (process.env.RESTORE_FIXTURE) {
      // Separate synthetic accounts for password sign-in on the isolated HTTPS restore.
      const accounts = []
      for (const [name, role] of [['Ирина', 'TUTOR'], ['Лена', 'STUDENT'], ['Антон', 'TUTOR']]) {
        const password = randomUUID()
        const { email } = await login(name, role, undefined, password)
        accounts.push({ email, password })
      }
      require('node:fs').writeFileSync(process.env.RESTORE_FIXTURE, JSON.stringify({
        accounts,
        cookie: other.cookie, detail, download, lesson: lesson.id, hash: createHash('sha256').update(png).digest('hex'),
      }), { mode: 0o600, flag: 'wx' })
    }
  })
})
