import { exercises } from './demo.ts'

export const STORAGE_KEY = 'rep.mvp.v1'

export type DemoProfile = { name: string; subject: string; format: string; duration: number | null; student: string; level: string; week: string[]; goal: string; preferences: string[] }
export type Student = { id: string; name: string; subject: string; level: string }
export type Lesson = { id: string; studentId: string; date: string; time: string; duration: number; format: string }
export type Material = { id: string; title: string; body: string }
export type Homework = { id: string; studentId: string; title: string; dueDate: string; done: boolean; feedback: string; exerciseIndex: number; answer: string; checked: boolean; correctCount: number }
export type AppData = { version: 1; profile: DemoProfile; students: Student[]; lessons: Lesson[]; materials: Material[]; homework: Homework[] }
export type Action =
  | { type: 'profile.update'; change: Partial<DemoProfile> }
  | { type: 'student.add'; student: Student }
  | { type: 'lesson.add'; lesson: Lesson }
  | { type: 'material.add'; material: Material }
  | { type: 'homework.update'; id: string; change: Partial<Omit<Homework, 'id' | 'studentId'>> }

export function initialData(): AppData {
  return {
    version: 1,
    profile: { name: 'Мария', subject: '', format: '', duration: null, student: 'Анна', level: 'B1', week: ['10:00 — 18:00', '10:00 — 18:00', '', '10:00 — 18:00', '10:00 — 18:00'], goal: '', preferences: [] },
    students: [{ id: 'anna', name: 'Анна', subject: 'Английский', level: 'B1' }, { id: 'maxim', name: 'Максим', subject: 'Математика', level: '' }],
    lessons: [{ id: 'lesson-anna', studentId: 'anna', date: '2026-10-22', time: '17:00', duration: 60, format: 'Онлайн' }, { id: 'lesson-maxim', studentId: 'maxim', date: '2026-10-22', time: '19:00', duration: 60, format: 'Онлайн' }],
    materials: [{ id: 'past-simple', title: 'Past Simple', body: 'Past Simple — простое прошедшее время. Используйте его для завершённых действий в прошлом.\n\nI played yesterday.\nI went to the cinema last week.\n\nСлова-подсказки: yesterday, last week, two days ago.' }],
    homework: [{ id: 'homework-anna', studentId: 'anna', title: 'Past Simple · 8 заданий', dueDate: '2026-10-23', done: false, feedback: '', exerciseIndex: 0, answer: '', checked: false, correctCount: 2 }],
  }
}

export function reducer(data: AppData, action: Action): AppData {
  switch (action.type) {
    case 'profile.update': {
      const profile = { ...data.profile, ...action.change }
      return { ...data, profile, students: data.students.map(student => student.id === 'anna' ? { ...student, name: profile.student || 'Анна', subject: profile.subject || 'Английский', level: profile.level } : student) }
    }
    case 'student.add': return { ...data, students: [...data.students, action.student] }
    case 'lesson.add': return { ...data, lessons: [action.lesson, ...data.lessons] }
    case 'material.add': return { ...data, materials: [...data.materials, action.material] }
    case 'homework.update': return { ...data, homework: data.homework.map(homework => homework.id === action.id ? { ...homework, ...action.change } : homework) }
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function strings(value: Record<string, unknown>, keys: string[]): boolean {
  return keys.every(key => typeof value[key] === 'string')
}
function stringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}
function date(value: unknown): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T12:00:00Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

export function validData(value: unknown): value is AppData {
  if (!record(value) || value.version !== 1 || !record(value.profile)) return false
  const profile = value.profile
  if (!strings(profile, ['name', 'subject', 'format', 'student', 'level', 'goal']) || !stringArray(profile.week) || profile.week.length !== 5 || !stringArray(profile.preferences) || !(profile.duration === null || [45, 60, 90].includes(profile.duration as number))) return false
  if (!Array.isArray(value.students) || !value.students.every(item => record(item) && strings(item, ['id', 'name', 'subject', 'level']) && item.id !== '')) return false
  const studentIds = new Set(value.students.map(item => item.id))
  if (!studentIds.has('anna') || studentIds.size !== value.students.length) return false
  if (!Array.isArray(value.lessons) || !value.lessons.every(item => record(item) && strings(item, ['id', 'studentId', 'date', 'time', 'format']) && studentIds.has(item.studentId) && date(item.date) && /^([01]\d|2[0-3]):[0-5]\d$/.test(item.time as string) && Number.isInteger(item.duration) && Number(item.duration) > 0)) return false
  if (!Array.isArray(value.materials) || !value.materials.every(item => record(item) && strings(item, ['id', 'title', 'body']))) return false
  if (!Array.isArray(value.homework) || !value.homework.every(item => record(item) && strings(item, ['id', 'studentId', 'title', 'dueDate', 'feedback', 'answer']) && studentIds.has(item.studentId) && date(item.dueDate) && typeof item.done === 'boolean' && typeof item.checked === 'boolean' && Number.isInteger(item.exerciseIndex) && Number(item.exerciseIndex) >= 0 && Number(item.exerciseIndex) < exercises.length && Number.isInteger(item.correctCount) && Number(item.correctCount) >= 0 && Number(item.correctCount) <= 8)) return false
  for (const items of [value.lessons, value.materials, value.homework]) {
    if (items.some(item => !item.id) || new Set(items.map(item => item.id)).size !== items.length) return false
  }
  return value.homework.some(item => item.id === 'homework-anna' && item.studentId === 'anna')
}

type StorageAccess = Pick<Storage, 'getItem' | 'setItem'>

export function loadData(storage: () => StorageAccess = () => window.localStorage): { data: AppData; writable: boolean; error: string } {
  try {
    const raw = storage().getItem(STORAGE_KEY)
    if (raw === null) return { data: initialData(), writable: true, error: '' }
    const parsed: unknown = JSON.parse(raw)
    if (!validData(parsed)) throw new Error('Invalid saved data')
    return { data: parsed, writable: true, error: '' }
  } catch {
    return { data: initialData(), writable: false, error: 'Не удалось прочитать сохранённые данные. Исходная копия не изменена. Сейчас открыт демонстрационный набор; изменения не будут сохранены. Проверьте доступ браузера к хранилищу.' }
  }
}

export function saveData(data: AppData, storage: () => StorageAccess = () => window.localStorage): string {
  try {
    storage().setItem(STORAGE_KEY, JSON.stringify(data))
    return ''
  } catch {
    return 'Не удалось сохранить изменения в браузере. Они доступны до обновления страницы. Возможно, хранилище заполнено или сохранение запрещено настройками браузера.'
  }
}
