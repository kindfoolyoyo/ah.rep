import { createDemoApi } from './demoApi.ts'
import type { DemoApi, DemoState } from './demoApi.ts'
import { ApiError } from './types.ts'
import type { HomeworkApi } from './types.ts'
import type { AppData } from '../store.ts'

export type HomeworkStorage = { read(): Promise<unknown>; write(state: DemoState): Promise<void> }

function validState(value: unknown): value is DemoState {
  if (!value || typeof value !== 'object') return false
  const s = value as DemoState
  const text = (v: unknown): v is string => typeof v === 'string'
  const date = (v: unknown) => text(v) && Number.isFinite(Date.parse(v))
  const ids = (v: unknown): v is string[] => Array.isArray(v) && v.every(text)
  if (s.version !== 1 || !Number.isSafeInteger(s.counter) || s.counter < 0 || !s.users || !s.activeStudents || ![s.files,s.materials,s.homework,s.recipients].every(map => map instanceof Map)) return false
  if (!Object.values(s.users).every(u => u && text(u.id) && text(u.name)) || !s.users['tutor-maria'] || !s.users['student-anna']) return false
  if (!Object.values(s.activeStudents).every(list => ids(list) && list.every(id => s.users[id]))) return false
  const file = (f: unknown): f is { id: string } => !!f && typeof f === 'object' && text((f as {id?:unknown}).id) && s.files.has((f as {id:string}).id)
  for (const [id, f] of s.files) if (!f || f.meta?.id !== id || !text(f.meta.name) || !text(f.meta.mediaType) || !(f.blob instanceof Blob) || f.meta.sizeBytes !== f.blob.size) return false
  for (const [id,m] of s.materials) if (!m || m.id !== id || !s.users[m.ownerId] || !text(m.title) || !text(m.subject) || !(m.body === null || text(m.body)) || !date(m.createdAt) || typeof m.archived !== 'boolean' || typeof m.locked !== 'boolean' || !Array.isArray(m.files) || !m.files.every(file)) return false
  for (const [id,h] of s.homework) if (!h || h.id !== id || !s.users[h.tutorId] || !text(h.title) || !text(h.subject) || !text(h.instructions) || !date(h.createdAt) || !(h.dueAt === null || date(h.dueAt)) || !ids(h.materialIds) || !h.materialIds.every(id => s.materials.has(id)) || !(h.clientRequestId === null || text(h.clientRequestId))) return false
  for (const [id,r] of s.recipients) {
    if (!r || r.id !== id || !s.homework.has(r.homeworkId) || !s.users[r.studentId] || !Array.isArray(r.attempts)) return false
    for (const a of r.attempts) if (!a || !text(a.id) || !Number.isSafeInteger(a.attemptNumber) || a.attemptNumber < 1 || !text(a.clientRequestId) || !(a.body === null || text(a.body)) || !date(a.submittedAt) || !(a.reviewedAt === null || date(a.reviewedAt)) || !(a.feedback === null || text(a.feedback)) || !(a.grade === null || text(a.grade)) || !Array.isArray(a.files) || !a.files.every(file)) return false
  }
  return true
}

function browserStorage(): HomeworkStorage {
  let database: Promise<IDBDatabase> | undefined
  const open = () => database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('rep.homework.v1', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('state')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Database blocked'))
  }).catch(error => { database = undefined; throw error })
  return {
    async read() {
      const db = await open()
      return new Promise((resolve, reject) => {
        const request = db.transaction('state').objectStore('state').get('current')
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    },
    async write(state) {
      const db = await open()
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('state', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
        tx.objectStore('state').put(state, 'current')
      })
    },
  }
}

// shortcut: one active REP tab owns demo state; use the authenticated API for independent devices.
export function persistentDemoApi(context?: () => AppData, storage: HomeworkStorage = browserStorage()): HomeworkApi {
  let impl: DemoApi
  let lane: Promise<unknown> = Promise.resolve()
  let ready: Promise<void> | undefined
  const mutations = new Set(['createMaterial','archiveMaterial','createHomework','review','submit','upload'])
  const initialize = () => ready ??= (async () => {
    try {
      const saved = await storage.read()
      if (saved !== undefined && !validState(saved)) throw new Error('Invalid stored homework')
      impl = createDemoApi(() => new Date(), saved, context)
      if (saved === undefined) await storage.write(impl.snapshot())
    } catch { ready = undefined; throw new ApiError(503, 'Не удалось прочитать сохранённые ДЗ. Исходные данные не изменены. Проверьте доступ к хранилищу браузера.') }
  })()
  function call<K extends Exclude<keyof HomeworkApi,'downloadUrl'>>(name: K, ...args: Parameters<HomeworkApi[K]>): ReturnType<HomeworkApi[K]> {
    const result = lane.then(async () => {
      await initialize()
      const before = impl.snapshot()
      const result = await Reflect.apply(impl[name], impl, args)
      if (mutations.has(name)) {
        try { await storage.write(impl.snapshot()) }
        catch {
          impl = createDemoApi(() => new Date(), before, context)
          throw new ApiError(503, 'Не удалось сохранить ДЗ: хранилище недоступно или заполнено. Изменение не применено. Освободите место и повторите.')
        }
      }
      return result
    })
    lane = result.catch(() => {})
    return result as ReturnType<HomeworkApi[K]>
  }
  return {
    materials: () => call('materials'), createMaterial: input => call('createMaterial',input), archiveMaterial: id => call('archiveMaterial',id),
    students: () => call('students'), tutorHomework: () => call('tutorHomework'), tutorHomeworkDetail: id => call('tutorHomeworkDetail',id),
    createHomework: input => call('createHomework',input), review: (id,input) => call('review',id,input),
    studentHomework: () => call('studentHomework'), studentHomeworkDetail: id => call('studentHomeworkDetail',id), submit: (id,input) => call('submit',id,input),
    upload: file => call('upload',file), downloadUrl: file => impl?.downloadUrl(file) ?? '#',
  }
}
