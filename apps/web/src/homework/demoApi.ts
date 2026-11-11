// Демо-реализация API ДЗ в памяти браузера: повторяет правила сервера, пока бэкенд не запущен.
// Репетитор в демо — Мария Иванова, ученик — Анна. Задание, отправленное Анне, сразу видно в её кабинете.
import { ApiError } from './types.ts'
import type { Attempt, HomeworkApi, HomeworkStatus, Material, StoredFile, TutorHomeworkDetail } from './types.ts'
import type { AppData } from '../store.ts'

type User = { id: string; name: string }
type HomeworkRow = { id: string; tutorId: string; title: string; subject: string; instructions: string; dueAt: string | null; createdAt: string; materialIds: string[]; clientRequestId: string | null }
type RecipientRow = { id: string; homeworkId: string; studentId: string; attempts: (Attempt & { clientRequestId: string })[] }
type MaterialRow = Material & { ownerId: string; archived: boolean }
export type DemoState = {
  version: 1; counter: number; users: Record<string, User>; activeStudents: Record<string, string[]>
  files: Map<string, { meta: StoredFile; blob: Blob }>; materials: Map<string, MaterialRow>
  homework: Map<string, HomeworkRow>; recipients: Map<string, RecipientRow>
}
export type DemoApi = HomeworkApi & { snapshot(): DemoState }

const TUTOR = 'tutor-maria'
const STUDENT = 'student-anna'

export function createDemoApi(now: () => Date = () => new Date(), saved?: DemoState, context?: () => AppData): DemoApi {
  let counter = 0
  const newId = (prefix: string) => `${prefix}-${++counter}`
  const users: Record<string, User> = {
    [TUTOR]: { id: TUTOR, name: 'Мария Иванова' },
    'tutor-oleg': { id: 'tutor-oleg', name: 'Олег Петров' },
    [STUDENT]: { id: STUDENT, name: 'Анна' },
    'student-maxim': { id: 'student-maxim', name: 'Максим' },
    'student-liza': { id: 'student-liza', name: 'Лиза Смирнова' },
  }
  const activeStudents: Record<string, string[]> = { [TUTOR]: [STUDENT, 'student-maxim', 'student-liza'], 'tutor-oleg': [STUDENT] }
  const files = new Map<string, { meta: StoredFile; blob: Blob }>()
  const urls = new Map<string, string>()
  const materials = new Map<string, MaterialRow>()
  const homework = new Map<string, HomeworkRow>()
  const recipients = new Map<string, RecipientRow>()

  const days = (n: number) => new Date(now().getTime() + n * 86_400_000).toISOString()
  const clone = <T>(value: T): T => structuredClone(value)
  const tick = async () => {
    await new Promise(resolve => setTimeout(resolve, 0))
    if (!context) return
    const data = context()
    users[TUTOR].name = data.profile.name || 'Мария'
    activeStudents[TUTOR] = data.students.map(student => {
      const id = `student-${student.id}`
      users[id] = { id, name: student.name }
      return id
    })
    for (const material of data.materials) {
      const id = `rep-material-${material.id}`
      if (!materials.has(id)) materials.set(id, { id, title: material.title, subject: data.profile.subject || 'Английский', body: material.body, locked: false, createdAt: now().toISOString(), files: [], ownerId:TUTOR, archived:false })
    }
  }
  const fail = (status: number, message: string, field?: string): never => { throw new ApiError(status, message, field ? [{ field, message }] : []) }

  function addFile(name: string, mediaType: string, content: string): StoredFile {
    const blob = new Blob([content], { type: mediaType })
    const meta = { id: newId('file'), name, mediaType, sizeBytes: blob.size }
    files.set(meta.id, { meta, blob })
    return meta
  }
  function addMaterial(ownerId: string, title: string, subject: string, body: string | null, attached: StoredFile[]): Material {
    const material = { id: newId('material'), ownerId, archived: false, title, subject, body, locked: false, createdAt: now().toISOString(), files: attached }
    materials.set(material.id, material)
    return material
  }
  function addHomework(tutorId: string, data: Pick<HomeworkRow, 'title' | 'subject' | 'instructions' | 'dueAt' | 'materialIds'>, studentIds: string[], clientRequestId: string | null = null, createdAt = now().toISOString()): HomeworkRow {
    const row = { id: newId('homework'), tutorId, createdAt, clientRequestId, ...data }
    homework.set(row.id, row)
    for (const materialId of data.materialIds) materials.get(materialId)!.locked = true
    for (const studentId of studentIds) recipients.set(`r-${row.id}-${studentId}`, { id: `r-${row.id}-${studentId}`, homeworkId: row.id, studentId, attempts: [] })
    return row
  }
  function addAttempt(recipient: RecipientRow, body: string | null, attached: StoredFile[], clientRequestId: string, submittedAt = now().toISOString()) {
    const attempt = { id: newId('attempt'), attemptNumber: recipient.attempts.length + 1, body, submittedAt, feedback: null, grade: null, reviewedAt: null, files: attached, clientRequestId }
    recipient.attempts.unshift(attempt)
    return attempt
  }
  function status(row: HomeworkRow, recipient: RecipientRow): HomeworkStatus {
    const latest = recipient.attempts[0]
    if (!latest) return row.dueAt && Date.parse(row.dueAt) < now().getTime() ? 'overdue' : 'assigned'
    return latest.reviewedAt ? 'reviewed' : 'submitted'
  }
  const publicAttempt = ({ clientRequestId: _, ...attempt }: RecipientRow['attempts'][number]): Attempt => attempt
  const publicMaterial = ({ ownerId: _o, archived: _a, ...material }: Material & { ownerId: string; archived: boolean }): Material => material
  const recipientsOf = (homeworkId: string) => [...recipients.values()].filter(r => r.homeworkId === homeworkId)

  function tutorDetail(id: string): TutorHomeworkDetail {
    const row = homework.get(id)
    if (!row || row.tutorId !== TUTOR) return fail(404, 'Задание не найдено.')
    return clone({
      id: row.id, title: row.title, subject: row.subject, instructions: row.instructions, dueAt: row.dueAt, createdAt: row.createdAt,
      materials: row.materialIds.map(mid => publicMaterial(materials.get(mid)!)),
      recipients: recipientsOf(row.id).map(r => ({ id: r.id, student: users[r.studentId], status: status(row, r), attempts: r.attempts.map(publicAttempt) })),
    })
  }

  // ── Стартовые данные ──
  const theory = addMaterial(TUTOR, 'Past Simple — теория', 'Английский', 'Past Simple — простое прошедшее время для завершённых действий.\nСлова-подсказки: yesterday, last week, ago.',
    [addFile('Past Simple — теория.pdf', 'application/pdf', '%PDF-1.4 demo')])
  addMaterial(TUTOR, 'Неправильные глаголы', 'Английский', 'Выучить 20 глаголов из таблицы: go — went — gone, do — did — done …', [])
  const perfect = addMaterial(TUTOR, 'Present Perfect — презентация', 'Английский', null,
    [addFile('Present Perfect.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'demo')])
  const pastSimple = addHomework(TUTOR, { title: 'Past Simple: упражнения 1–5', subject: 'Английский', instructions: 'Прочитайте теорию и сделайте упражнения 1–5 со страницы 2. Ответы — в Word или фото тетради.', dueAt: days(2), materialIds: [theory.id] }, [STUDENT, 'student-maxim'], null, days(-1))
  addAttempt(recipients.get(`r-${pastSimple.id}-student-maxim`)!, 'Сделал все упражнения, в пятом не уверен.', [addFile('Максим — Past Simple.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'demo')], 'seed-1', days(-0.2))
  const done = addHomework(TUTOR, { title: 'Present Perfect: эссе', subject: 'Английский', instructions: 'Напишите 10 предложений о том, что вы уже успели сделать в этом году.', dueAt: days(-5), materialIds: [perfect.id] }, [STUDENT], null, days(-9))
  const reviewed = addAttempt(recipients.get(`r-${done.id}-${STUDENT}`)!, null, [addFile('Эссе Present Perfect.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'demo')], 'seed-2', days(-6))
  Object.assign(reviewed, { feedback: 'Хорошая работа! Обратите внимание: с yesterday Present Perfect не используется — см. предложение 4.', grade: '5', reviewedAt: days(-5.5) })
  addHomework('tutor-oleg', { title: 'Квадратные уравнения', subject: 'Математика', instructions: 'Решите № 412–418 из учебника, фото решений приложите сюда.', dueAt: days(-1), materialIds: [] }, [STUDENT], null, days(-4))

  if (saved) {
    counter = saved.counter
    for (const key of Object.keys(users)) delete users[key]
    Object.assign(users, clone(saved.users))
    for (const key of Object.keys(activeStudents)) delete activeStudents[key]
    Object.assign(activeStudents, clone(saved.activeStudents))
    for (const [target, source] of [[files, saved.files], [materials, saved.materials], [homework, saved.homework], [recipients, saved.recipients]] as const) {
      target.clear()
      for (const [id, value] of source) (target as Map<string, unknown>).set(id, clone(value))
    }
  }

  return {
    snapshot: () => clone({ version:1, counter, users, activeStudents, files, materials, homework, recipients }),
    async materials() {
      await tick()
      return clone([...materials.values()].filter(m => m.ownerId === TUTOR && !m.archived).reverse().map(publicMaterial))
    },
    async createMaterial(input) {
      await tick()
      if (!input.title.trim()) fail(400, 'Введите название.', 'title')
      if (!input.subject.trim()) fail(400, 'Укажите предмет.', 'subject')
      if (!input.body?.trim() && input.fileIds.length === 0) fail(400, 'Добавьте текст или файл.', 'body')
      const attached = input.fileIds.map(id => files.get(id)?.meta ?? fail(400, 'Файл не найден.', 'fileIds'))
      return clone(publicMaterial(materials.get(addMaterial(TUTOR, input.title.trim(), input.subject.trim(), input.body?.trim() || null, attached).id)!))
    },
    async archiveMaterial(id) {
      await tick()
      const material = materials.get(id)
      if (!material || material.ownerId !== TUTOR) fail(404, 'Материал не найден.')
      material!.archived = true
    },
    async students() {
      await tick()
      return activeStudents[TUTOR].map(id => clone(users[id]))
    },
    async tutorHomework() {
      await tick()
      return [...homework.values()].filter(h => h.tutorId === TUTOR).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(row => {
        const counts: Record<HomeworkStatus, number> = { assigned: 0, overdue: 0, submitted: 0, reviewed: 0 }
        const rs = recipientsOf(row.id)
        for (const r of rs) counts[status(row, r)]++
        return { id: row.id, title: row.title, subject: row.subject, dueAt: row.dueAt, createdAt: row.createdAt, students: rs.map(r => users[r.studentId].name), counts }
      })
    },
    async tutorHomeworkDetail(id) {
      await tick()
      return tutorDetail(id)
    },
    async createHomework(input) {
      await tick()
      const existing = [...homework.values()].find(h => h.tutorId === TUTOR && h.clientRequestId === input.clientRequestId)
      if (existing) return tutorDetail(existing.id)
      if (!input.title.trim()) fail(400, 'Введите название.', 'title')
      if (!input.subject.trim()) fail(400, 'Укажите предмет.', 'subject')
      if (!input.instructions.trim() && input.materialIds.length === 0) fail(400, 'Добавьте текст задания или материал.', 'instructions')
      if (input.studentIds.length === 0) fail(400, 'Выберите хотя бы одного ученика.', 'studentIds')
      if (input.dueAt && Date.parse(input.dueAt) <= now().getTime()) fail(400, 'Срок сдачи должен быть в будущем.', 'dueAt')
      if (!input.studentIds.every(id => activeStudents[TUTOR].includes(id))) fail(400, 'Задание можно отправить только своим активным ученикам.', 'studentIds')
      if (!input.materialIds.every(id => materials.get(id)?.ownerId === TUTOR)) fail(400, 'Материал не найден в вашей библиотеке.', 'materialIds')
      const row = addHomework(TUTOR, { title: input.title.trim(), subject: input.subject.trim(), instructions: input.instructions.trim(), dueAt: input.dueAt, materialIds: [...new Set(input.materialIds)] }, [...new Set(input.studentIds)], input.clientRequestId)
      return tutorDetail(row.id)
    },
    async review(submissionId, input) {
      await tick()
      if (!input.feedback.trim() && !input.grade.trim()) fail(400, 'Напишите комментарий или поставьте оценку.', 'feedback')
      for (const r of recipients.values()) {
        const attempt = r.attempts.find(a => a.id === submissionId)
        if (attempt && homework.get(r.homeworkId)!.tutorId === TUTOR) {
          Object.assign(attempt, { feedback: input.feedback.trim() || null, grade: input.grade.trim() || null, reviewedAt: now().toISOString() })
          return clone(publicAttempt(attempt))
        }
      }
      return fail(404, 'Ответ не найден.')
    },
    async studentHomework() {
      await tick()
      return [...recipients.values()].filter(r => r.studentId === STUDENT).map(r => {
        const row = homework.get(r.homeworkId)!
        return { id: r.id, title: row.title, subject: row.subject, tutor: clone(users[row.tutorId]), dueAt: row.dueAt, assignedAt: row.createdAt, status: status(row, r), attempts: r.attempts.length }
      })
    },
    async studentHomeworkDetail(id) {
      await tick()
      const r = recipients.get(id)
      if (!r || r.studentId !== STUDENT) return fail(404, 'Задание не найдено.')
      const row = homework.get(r.homeworkId)!
      return clone({
        id: r.id, title: row.title, subject: row.subject, instructions: row.instructions, dueAt: row.dueAt, assignedAt: row.createdAt,
        tutor: users[row.tutorId], status: status(row, r),
        materials: row.materialIds.map(mid => { const { locked: _, ...m } = publicMaterial(materials.get(mid)!); return m }),
        attempts: r.attempts.map(publicAttempt),
      })
    },
    async submit(recipientId, input) {
      await tick()
      const r = recipients.get(recipientId)
      if (!r || r.studentId !== STUDENT) return fail(404, 'Задание не найдено.')
      const repeated = r.attempts.find(a => a.clientRequestId === input.clientRequestId)
      if (repeated) return clone(publicAttempt(repeated))
      if (!input.body.trim() && input.fileIds.length === 0) fail(400, 'Напишите ответ или приложите файл.', 'body')
      const attached = input.fileIds.map(id => files.get(id)?.meta ?? fail(400, 'Файл не найден.', 'fileIds'))
      return clone(publicAttempt(addAttempt(r, input.body.trim() || null, attached, input.clientRequestId)))
    },
    async upload(file) {
      await tick()
      const meta = { id: newId('file'), name: file.name, mediaType: file.type || 'application/octet-stream', sizeBytes: file.size }
      files.set(meta.id, { meta, blob: file })
      return clone(meta)
    },
    downloadUrl(file) {
      const stored = files.get(file.id)
      if (!stored) return '#'
      if (!urls.has(file.id)) urls.set(file.id, URL.createObjectURL(stored.blob))
      return urls.get(file.id)!
    },
  }
}
