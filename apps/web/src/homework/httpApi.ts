import { ApiError } from './types.ts'
import type { HomeworkApi, LessonCard, Material } from './types.ts'

// API работает под тем же origin по /api (§6, §11); сессия — в HttpOnly cookie.
const BASE = '/api'

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.method && init.method !== 'GET') headers.set('X-REP', '1')
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json')
  let response: Response
  try {
    response = await fetch(`${BASE}${path}`, { ...init, headers, credentials: 'same-origin' })
  } catch {
    throw new ApiError(0, 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.')
  }
  if (response.status === 204) return undefined as T
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const errors = Array.isArray(data?.errors) ? data.errors : Array.isArray(data?.message?.errors) ? data.message.errors : []
    const message = typeof data?.message === 'string' ? data.message : errors[0]?.message ?? 'Не получилось выполнить действие.'
    throw new ApiError(response.status, message, errors)
  }
  if (data === null) throw new ApiError(502, 'Не удалось прочитать ответ сервера.')
  return data as T
}

const json = (body: unknown) => JSON.stringify(body)

export const httpApi: HomeworkApi = {
  materials: () => request('/materials'),
  createMaterial: input => request('/materials', { method: 'POST', body: json(input) }),
  archiveMaterial: id => request(`/materials/${id}`, { method: 'DELETE' }),
  students: () => request('/tutor/students'),
  tutorHomework: () => request('/tutor/homework'),
  tutorHomeworkDetail: id => request(`/tutor/homework/${id}`),
  createHomework: input => request('/tutor/homework', { method: 'POST', body: json(input) }),
  review: (submissionId, input) => request(`/tutor/submissions/${submissionId}/feedback`, { method: 'POST', body: json(input) }),
  studentHomework: () => request('/student/homework'),
  studentHomeworkDetail: id => request(`/student/homework/${id}`),
  submit: (recipientId, input) => request(`/student/homework/${recipientId}/submissions`, { method: 'POST', body: json(input) }),
  upload: file => {
    const form = new FormData()
    form.append('file', file)
    return request('/files', { method: 'POST', body: form })
  },
  downloadUrl: file => `${BASE}/files/${file.id}/download`,
}

type Slot = { startsAt: string; durationMinutes: number; meetingUrl: string; boardUrl: string }
export const lessonsApi = {
  detail: (id: string) => request<LessonCard>('/lessons/' + id),
  complete: (lesson: LessonCard) => request('/lessons/' + lesson.id + '/complete', {
    method: 'POST', body: json({ version: lesson.version }),
  }),
  publish: (id: string, materialId: string) => request('/lessons/' + id + '/materials', { method: 'POST', body: json({ materialId }) }),
  read: (id: string, materialId: string) => request<Material>('/lessons/' + id + '/materials/' + materialId),
  list: () => request<LessonCard[]>('/lessons'),
  create: (input: Slot & { studentId: string; subject: string }) =>
    request<{ id: string }>('/lessons', { method: 'POST', body: json(input) }),
  move: (lesson: LessonCard, slot: Slot) =>
    request('/lessons/' + lesson.id + '/reschedule', { method: 'POST', body: json({ ...slot, version: lesson.version }) }),
  cancel: (lesson: LessonCard) =>
    request('/lessons/' + lesson.id + '/cancel', { method: 'POST', body: json({ version: lesson.version }) }),
}
