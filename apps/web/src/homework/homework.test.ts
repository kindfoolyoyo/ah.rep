import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSubmitter } from './submission.ts'
import { createDemoApi } from './demoApi.ts'
import { fileProblem, groupBySubject, localInputToIso } from './logic.ts'
import type { ApiError, StudentHomeworkItem } from './types.ts'
import { persistentDemoApi } from './storage.ts'
import type { HomeworkStorage } from './storage.ts'
import { initialData } from '../store.ts'

const now = new Date('2026-11-11T12:00:00Z')

test('homework, file bytes and feedback survive reopening; recipients follow the shared student list', async () => {
  let state: unknown
  const storage: HomeworkStorage = { read: async () => structuredClone(state), write: async value => { state = structuredClone(value) } }
  const shared = initialData()
  shared.students.push({id:'new',name:'Ольга',subject:'Физика',level:''})
  const make = () => persistentDemoApi(() => shared, storage)
  let api = make()
  assert.deepEqual((await api.students()).map(s=>s.name), ['Анна','Максим','Ольга'])
  const [material] = await api.materials()
  const created = await api.createHomework({title:'Сохраняемое ДЗ',subject:'Английский',instructions:'Ответьте текстом',dueAt:null,materialIds:[material.id],studentIds:['student-anna','student-new'],clientRequestId:'persistent-homework'})
  api = make()
  const mine = (await api.studentHomework()).find(h=>h.title==='Сохраняемое ДЗ')!
  const uploaded = await api.upload(new File(['answer bytes'],'answer.docx',{type:'application/octet-stream'}))
  const attempt = await api.submit(mine.id,{body:'Готово',fileIds:[uploaded.id],clientRequestId:'persistent-answer'})
  api = make()
  await api.review(attempt.id,{feedback:'Верно',grade:'5'})
  api = make()
  const detail = await api.studentHomeworkDetail(mine.id)
  assert.equal(detail.status,'reviewed')
  assert.equal(detail.attempts[0].feedback,'Верно')
  const {files} = state as ReturnType<ReturnType<typeof createDemoApi>['snapshot']>
  assert.equal(await files.get(uploaded.id)!.blob.text(),'answer bytes')
  assert.equal((await api.tutorHomeworkDetail(created.id)).recipients[1].student.name,'Ольга')
})

test('failed homework storage does not report success or overwrite corrupt data', async () => {
  let state: unknown
  let failWrite = false
  const storage: HomeworkStorage = {read:async()=>structuredClone(state),write:async value=>{ if(failWrite) throw new Error('quota'); state=structuredClone(value) }}
  const api = persistentDemoApi(undefined,storage)
  const before = await api.materials()
  failWrite=true
  await assert.rejects(api.createMaterial({title:'Unsaved',subject:'Test',body:'Body',fileIds:[]}), /Не удалось сохранить/)
  assert.deepEqual(await api.materials(),before)
  state={version:999}
  failWrite=false
  const broken = persistentDemoApi(undefined,storage)
  await assert.rejects(broken.materials(),/Исходные данные не изменены/)
  assert.deepEqual(state,{version:999})
})

test('student homework is grouped by subject, then tutor; overdue and pending go first', () => {
  const item = (id: string, subject: string, tutor: string, status: StudentHomeworkItem['status'], dueAt: string | null): StudentHomeworkItem =>
    ({ id, title: id, subject, tutor: { id: tutor, name: tutor }, dueAt, assignedAt: '2026-11-01T00:00:00Z', status, attempts: 0 })
  const groups = groupBySubject([
    item('a', 'Математика', 'Олег', 'reviewed', null),
    item('b', 'Английский', 'Мария', 'assigned', '2026-11-20T00:00:00Z'),
    item('c', 'Английский', 'Мария', 'overdue', '2026-11-01T00:00:00Z'),
    item('d', 'Английский', 'Мария', 'assigned', '2026-11-15T00:00:00Z'),
  ])
  assert.deepEqual(groups.map(g => g.subject), ['Английский', 'Математика'])
  assert.deepEqual(groups[0].tutors[0].items.map(i => i.id), ['c', 'd', 'b'])
})

test('client-side file check mirrors the server rules', () => {
  assert.equal(fileProblem({ name: 'ДЗ.docx', size: 10 }), null)
  assert.equal(fileProblem({ name: 'slides.PPTX', size: 10 }), null)
  assert.match(fileProblem({ name: 'archive.zip', size: 10 })!, /можно PDF/)
  assert.match(fileProblem({ name: 'big.pdf', size: 21 * 1024 * 1024 })!, /20 МБ/)
  assert.equal(localInputToIso(''), null)
})

test('full cycle: tutor sends homework to selected students, student submits, tutor reviews', async () => {
  const api = createDemoApi(() => now)
  const [material] = await api.materials()
  const students = await api.students()
  const anna = students.find(s => s.name === 'Анна')!
  const liza = students.find(s => s.name === 'Лиза Смирнова')!

  const created = await api.createHomework({ title: 'Irregular verbs', subject: 'Английский', instructions: 'Выучить таблицу', dueAt: '2026-11-13T12:00:00Z', materialIds: [material.id], studentIds: [anna.id, liza.id], clientRequestId: 'req-create-1' })
  assert.deepEqual(created.recipients.map(r => [r.student.name, r.status]), [['Анна', 'assigned'], ['Лиза Смирнова', 'assigned']])
  // повтор того же запроса (обрыв сети) не создаёт второе ДЗ
  const repeated = await api.createHomework({ title: 'Irregular verbs', subject: 'Английский', instructions: 'Выучить таблицу', dueAt: null, materialIds: [], studentIds: [anna.id], clientRequestId: 'req-create-1' })
  assert.equal(repeated.id, created.id)
  // материал, выданный в ДЗ, заблокирован для правки
  assert.equal((await api.materials()).find(m => m.id === material.id)!.locked, true)

  const mine = (await api.studentHomework()).find(h => h.title === 'Irregular verbs')!
  assert.equal(mine.tutor.name, 'Мария Иванова')
  const detail = await api.studentHomeworkDetail(mine.id)
  assert.equal(detail.materials[0].title, material.title)

  const file = await api.upload(new File(['ответ'], 'ответ.docx'))
  const attempt = await api.submit(mine.id, { body: '', fileIds: [file.id], clientRequestId: 'req-submit-1' })
  assert.equal(attempt.attemptNumber, 1)
  assert.equal((await api.submit(mine.id, { body: '', fileIds: [file.id], clientRequestId: 'req-submit-1' })).id, attempt.id)
  assert.equal((await api.studentHomework()).find(h => h.id === mine.id)!.status, 'submitted')

  await api.review(attempt.id, { feedback: 'Отлично', grade: '5' })
  const afterReview = await api.studentHomeworkDetail(mine.id)
  assert.equal(afterReview.status, 'reviewed')
  assert.equal(afterReview.attempts[0].feedback, 'Отлично')

  // вторая попытка после проверки снова ждёт проверки, первая с комментарием сохраняется
  await api.submit(mine.id, { body: 'Исправила', fileIds: [], clientRequestId: 'req-submit-2' })
  const second = await api.studentHomeworkDetail(mine.id)
  assert.equal(second.status, 'submitted')
  assert.deepEqual(second.attempts.map(a => [a.attemptNumber, a.feedback]), [[2, null], [1, 'Отлично']])
})

test('the demo enforces the same validation as the server', async () => {
  const api = createDemoApi(() => now)
  await assert.rejects(api.createHomework({ title: 'X', subject: 'Y', instructions: 'Z', dueAt: null, materialIds: [], studentIds: [], clientRequestId: 'req-x-0001' }),
    (error: ApiError) => error.errors[0].field === 'studentIds')
  await assert.rejects(api.createHomework({ title: 'X', subject: 'Y', instructions: 'Z', dueAt: null, materialIds: [], studentIds: ['someone-else'], clientRequestId: 'req-x-0002' }),
    (error: ApiError) => error.status === 400)
  await assert.rejects(api.createHomework({ title: 'X', subject: 'Y', instructions: 'Z', dueAt: '2026-11-10T00:00:00Z', materialIds: [], studentIds: ['student-anna'], clientRequestId: 'req-x-0003' }),
    (error: ApiError) => error.errors[0].field === 'dueAt')
  const [first] = await api.studentHomework()
  await assert.rejects(api.submit(first.id, { body: ' ', fileIds: [], clientRequestId: 'req-x-0004' }), (error: ApiError) => error.errors[0].field === 'body')
})

test('the seeded student view shows homework from two tutors, including an overdue one', async () => {
  const api = createDemoApi(() => now)
  const groups = groupBySubject(await api.studentHomework())
  assert.deepEqual(groups.map(g => [g.subject, g.tutors[0].tutor.name]), [['Английский', 'Мария Иванова'], ['Математика', 'Олег Петров']])
  assert.equal(groups[1].tutors[0].items[0].status, 'overdue')
})

test('lost response: identical retry reuses the attempt, removing the file sends a new one', async () => {
  const api = createDemoApi(() => now)
  const [hw] = await api.studentHomework()
  const file = await api.upload(new File(['ответ'], 'ответ.docx'))
  let loseResponse = true
  const send = createSubmitter({
    async submit(id, input) {
      const result = await api.submit(id, input)
      if (loseResponse) throw new Error('offline')
      return result
    },
  })
  const before = (await api.studentHomeworkDetail(hw.id)).attempts.length
  await assert.rejects(send(hw.id, 'Ответ', [file.id]), /offline/)
  await assert.rejects(send(hw.id, 'Ответ', [file.id]), /offline/)
  loseResponse = false
  const edited = await send(hw.id, 'Ответ', [])
  assert.equal(edited.attemptNumber, before + 2)
  assert.deepEqual(edited.files, [])
  loseResponse = true
  await assert.rejects(send(hw.id, 'Черновик', []), /offline/)
  loseResponse = false
  const corrected = await send(hw.id, 'Исправлено', [])
  assert.equal(corrected.body, 'Исправлено')
  assert.equal(corrected.attemptNumber, before + 4)
  assert.notEqual((await send(hw.id, 'Исправлено', [])).id, corrected.id)
})

test('unconfirmed A survives offline B and reopening the form, confirmed A gets a fresh key', async () => {
  const keys: string[] = []
  const api = createDemoApi(() => now)
  const [hw] = await api.studentHomework()
  const transport = {
    async submit(id: string, input: Parameters<typeof api.submit>[1]) {
      keys.push(input.clientRequestId)
      if (input.body === 'B') throw new Error('offline')
      const result = await api.submit(id, input)
      if (keys.length === 1) throw new Error('lost')
      return result
    },
  }
  const before = (await api.studentHomeworkDetail(hw.id)).attempts.length
  const send = createSubmitter(transport)
  await assert.rejects(send(hw.id, 'A', []), /lost/)
  await assert.rejects(send(hw.id, 'B', []), /offline/)
  const again = createSubmitter(transport)
  assert.equal((await again(hw.id, 'A', [])).attemptNumber, before + 1)
  assert.equal(keys[0], keys[2])
  assert.notEqual(keys[0], keys[1])
  assert.equal((await again(hw.id, 'A', [])).attemptNumber, before + 2)
  assert.notEqual(keys[2], keys[3])
})

test('reselecting the same file reuses its upload, changed bytes require a new upload', async () => {
  const api = createDemoApi(() => now)
  const [hw] = await api.studentHomework()
  let uploads = 0
  let lose = true
  const send = createSubmitter({ async submit(id, input) {
    const result = await api.submit(id, input)
    if (lose) throw new Error('lost')
    return result
  } })
  function submit(text: string) {
    const file = new File([text], 'answer.docx')
    return send(hw.id, '', [file], async () => { uploads++; return [(await api.upload(file)).id] })
  }
  await assert.rejects(submit('A'), /lost/)
  await assert.rejects(submit('B'), /lost/)
  lose = false
  const result = await submit('A')
  assert.equal(uploads, 2)
  assert.equal(result.files.length, 1)
})
