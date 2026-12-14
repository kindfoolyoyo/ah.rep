import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkAnswer, readRoute, routes, togglePreference } from './demo.ts'
import { initialData, loadData, reducer, saveData, STORAGE_KEY, validData } from './store.ts'
import { boardURL, isSnapshot } from './board-api.ts'

function memoryStorage(initial: string | null = null) {
  const values = new Map<string, string>(initial === null ? [] : [[STORAGE_KEY, initial]])
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
}

test('board links encode room and token; malformed snapshots are rejected', () => {
  const url = new URL(boardURL('lesson/with spaces', 'signed+token&value'), 'http://localhost')
  assert.equal(url.searchParams.get('board'), 'lesson/with spaces')
  assert.equal(url.searchParams.get('token'), 'signed+token&value')
  const snapshot = { id: 'a'.repeat(32), boardId: 'lesson-anna', createdAt: '2026-11-11T12:00:00Z' }
  assert.equal(isSnapshot(snapshot), true)
  assert.equal(isSnapshot({ ...snapshot, id: '../secret' }), false)
  assert.equal(isSnapshot({ ...snapshot, createdAt: 'yesterday' }), false)
  assert.equal(isSnapshot(null), false)
})

test('all reference screens have stable URLs; unknown routes return to the landing', () => {
  for (const route of routes) assert.equal(readRoute(`#${route}`), route)
  assert.equal(readRoute(''), '/')
  assert.equal(readRoute('#/missing'), '/')
})

test('multiple preferences can be selected and deselected without changing the previous state', () => {
  const previous = ['Карточки']
  const selected = togglePreference(previous, 'Повторение')
  assert.deepEqual(selected, ['Карточки', 'Повторение'])
  assert.deepEqual(togglePreference(selected, 'Карточки'), ['Повторение'])
  assert.deepEqual(previous, ['Карточки'])
})

test('homework distinguishes the correct past tense from both distractors', () => {
  assert.equal(checkAnswer('went').correct, true)
  assert.equal(checkAnswer('go').correct, false)
  assert.equal(checkAnswer('gone').correct, false)
})

test('students, dates, materials and homework progress survive a save and reload', () => {
  const storage = memoryStorage()
  const initial = loadData(() => storage)
  assert.equal(initial.writable, true)
  let data = reducer(initial.data, { type: 'student.add', student: { id: 'new-student', name: 'Ольга', subject: 'Физика', level: '' } })
  data = reducer(data, { type: 'lesson.add', lesson: { id: 'new-lesson', studentId: 'new-student', date: '2026-12-15', time: '12:30', duration: 45, format: 'Онлайн' } })
  data = reducer(data, { type: 'material.add', material: { id: 'new-material', title: 'Движение', body: 'Текст материала' } })
  data = reducer(data, { type: 'homework.update', id: 'homework-anna', change: { exerciseIndex: 1, answer: 'did', checked: true, correctCount: 4, feedback: 'Хорошая работа!' } })
  assert.equal(saveData(data, () => storage), '')
  const restored = loadData(() => storage)
  assert.equal(restored.error, '')
  assert.deepEqual(restored.data, data)
  assert.equal(restored.data.students.length, 3)
  assert.equal(restored.data.lessons[0].date, '2026-12-15')
  assert.equal(initial.data.students.length, 2)
})

test('onboarding updates the primary student without erasing added students', () => {
  const data = reducer(initialData(), { type: 'profile.update', change: { student: 'Аня', subject: 'Английский', level: 'B2' } })
  assert.equal(data.students.find(item => item.id === 'anna')?.name, 'Аня')
  assert.equal(data.students.find(item => item.id === 'maxim')?.name, 'Максим')
  assert.equal(data.profile.level, 'B2')
})

test('completed homework and teacher feedback survive reload', () => {
  const storage = memoryStorage()
  const data = reducer(initialData(), { type: 'homework.update', id: 'homework-anna', change: { done: true, correctCount: 8, feedback: 'Всё верно.' } })
  assert.equal(saveData(data, () => storage), '')
  assert.deepEqual(loadData(() => storage).data.homework[0], data.homework[0])
})

test('corrupt or incompatible saved data is preserved instead of silently overwritten', () => {
  for (const raw of ['{broken', '{"version":2}', '{"version":1,"profile":{}}']) {
    const storage = memoryStorage(raw)
    const loaded = loadData(() => storage)
    assert.equal(loaded.writable, false)
    assert.ok(loaded.error)
    assert.equal(storage.getItem(STORAGE_KEY), raw)
  }
})

test('invalid dates, foreign keys, duplicate IDs and quiz positions are rejected', () => {
  const data = initialData()
  assert.equal(validData(data), true)
  assert.equal(validData({ ...data, lessons: [{ ...data.lessons[0], date: '2026-99-99' }] }), false)
  assert.equal(validData({ ...data, lessons: [{ ...data.lessons[0], date: '2026-02-30' }] }), false)
  assert.equal(validData({ ...data, lessons: [{ ...data.lessons[0], studentId: 'missing' }] }), false)
  assert.equal(validData({ ...data, materials: [data.materials[0], data.materials[0]] }), false)
  assert.equal(validData({ ...data, homework: [{ ...data.homework[0], exerciseIndex: 999 }] }), false)
})

test('blocked storage and quota failures produce a recoverable error', () => {
  const blocked = () => { throw new Error('Access denied') }
  assert.equal(loadData(blocked).writable, false)
  assert.ok(saveData(initialData(), blocked))
  const storage = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError') } }
  assert.ok(saveData(initialData(), () => storage))
})
