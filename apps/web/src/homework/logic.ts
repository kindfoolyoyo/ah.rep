import type { HomeworkStatus, StudentHomeworkItem } from './types.ts'

export const statusLabels: Record<HomeworkStatus, string> = {
  assigned: 'Нужно сделать',
  overdue: 'Просрочено',
  submitted: 'На проверке',
  reviewed: 'Проверено',
}

/** Такие же правила, как на сервере (homework.rules.ts): сервер всё равно перепроверит. */
export const ACCEPT = '.pdf,.doc,.docx,.ppt,.pptx,.jpg,.jpeg,.png'
export const MAX_FILE_BYTES = 20 * 1024 * 1024

export function fileProblem(file: { name: string; size: number }): string | null {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  if (!ACCEPT.split(',').includes(`.${ext}`)) return `«${file.name}»: можно PDF, Word, PowerPoint, JPG или PNG.`
  if (file.size === 0) return `«${file.name}» пустой.`
  if (file.size > MAX_FILE_BYTES) return `«${file.name}» больше 20 МБ.`
  return null
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} КБ`
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} МБ`
}

export function formatDate(iso: string, withTime = true): string {
  return new Date(iso).toLocaleString('ru-RU', withTime
    ? { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }
    : { day: 'numeric', month: 'long' })
}

/** Значение <input type="datetime-local"> (локальное время) → ISO для API. */
export function localInputToIso(value: string): string | null {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

const statusOrder: Record<HomeworkStatus, number> = { overdue: 0, assigned: 1, submitted: 2, reviewed: 3 }

export type SubjectGroup = { subject: string; tutors: { tutor: { id: string; name: string }; items: StudentHomeworkItem[] }[] }

/**
 * Раздел «ДЗ» ученика: предмет → репетитор → задания.
 * Внутри: сначала то, что нужно сделать (просроченное, потом по сроку), в конце проверенное.
 */
export function groupBySubject(items: StudentHomeworkItem[]): SubjectGroup[] {
  const subjects = new Map<string, Map<string, { tutor: { id: string; name: string }; items: StudentHomeworkItem[] }>>()
  for (const item of items) {
    const tutors = subjects.get(item.subject) ?? new Map()
    subjects.set(item.subject, tutors)
    const group = tutors.get(item.tutor.id) ?? { tutor: item.tutor, items: [] }
    tutors.set(item.tutor.id, group)
    group.items.push(item)
  }
  const due = (item: StudentHomeworkItem) => (item.dueAt ? Date.parse(item.dueAt) : Number.POSITIVE_INFINITY)
  return [...subjects.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'ru'))
    .map(([subject, tutors]) => ({
      subject,
      tutors: [...tutors.values()]
        .sort((a, b) => a.tutor.name.localeCompare(b.tutor.name, 'ru'))
        .map(group => ({
          ...group,
          items: [...group.items].sort((a, b) => statusOrder[a.status] - statusOrder[b.status] || due(a) - due(b) || Date.parse(b.assignedAt) - Date.parse(a.assignedAt)),
        })),
    }))
}

export function requestId(): string {
  return globalThis.crypto.randomUUID()
}
