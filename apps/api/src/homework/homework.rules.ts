// Правила модуля ДЗ без зависимостей от NestJS и Prisma.
// Их вызывают сервисы, а тесты проверяют их напрямую (node --test).
// Пишем без enum и parameter properties, чтобы файл запускался через --experimental-strip-types.

export const LIMITS = {
  fileBytes: 20 * 1024 * 1024,
  filesPerMaterial: 10,
  filesPerSubmission: 10,
  recipientsPerHomework: 100,
  title: 120,
  subject: 100,
  text: 10_000,
  grade: 10,
} as const

// Расширение → тип содержимого и сигнатура первых байтов файла.
// Архитектура (§7) предлагала только PDF/JPEG/PNG; по запросу команды добавлены Word и PowerPoint.
type Signature = 'pdf' | 'zip' | 'ole' | 'jpeg' | 'png'
export const ALLOWED_FILES: Record<string, { mediaType: string; signature: Signature }> = {
  pdf: { mediaType: 'application/pdf', signature: 'pdf' },
  docx: { mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', signature: 'zip' },
  pptx: { mediaType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', signature: 'zip' },
  doc: { mediaType: 'application/msword', signature: 'ole' },
  ppt: { mediaType: 'application/vnd.ms-powerpoint', signature: 'ole' },
  jpg: { mediaType: 'image/jpeg', signature: 'jpeg' },
  jpeg: { mediaType: 'image/jpeg', signature: 'jpeg' },
  png: { mediaType: 'image/png', signature: 'png' },
}

const SIGNATURES: Record<Signature, number[]> = {
  pdf: [0x25, 0x50, 0x44, 0x46],
  zip: [0x50, 0x4b, 0x03, 0x04],
  ole: [0xd0, 0xcf, 0x11, 0xe0],
  jpeg: [0xff, 0xd8, 0xff],
  png: [0x89, 0x50, 0x4e, 0x47],
}

export type FieldError = { field: string; message: string }

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase()
}

/** Проверяет загружаемый файл по расширению, размеру и реальным первым байтам. */
export function checkUpload(file: { originalName: string; sizeBytes: number; head: Uint8Array }):
  { ok: true; mediaType: string; safeName: string } | { ok: false; message: string } {
  const allowed = ALLOWED_FILES[extensionOf(file.originalName)]
  if (!Object.hasOwn(ALLOWED_FILES, extensionOf(file.originalName))) return { ok: false, message: 'Можно загрузить PDF, Word, PowerPoint, JPG или PNG.' }
  if (file.sizeBytes <= 0) return { ok: false, message: 'Файл пустой.' }
  if (file.sizeBytes > LIMITS.fileBytes) return { ok: false, message: 'Файл больше 20 МБ.' }
  const expected = SIGNATURES[allowed.signature]
  if (!expected.every((byte, i) => file.head[i] === byte)) return { ok: false, message: 'Содержимое файла не совпадает с его расширением.' }
  return { ok: true, mediaType: allowed.mediaType, safeName: safeFileName(file.originalName) }
}

/** Имя для заголовка Content-Disposition: без путей, управляющих символов и кавычек. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  const cleaned = base.replace(/[\u0000-\u001f\u007f"]/g, '').trim().slice(-150)
  return cleaned || 'file'
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function ids(value: unknown): string[] | null {
  if (value === undefined) return []
  if (!Array.isArray(value) || !value.every(item => typeof item === 'string' && item.length > 0 && item.length <= 64)) return null
  return [...new Set(value as string[])]
}

export type MaterialInput = { title: string; subject: string; body: string | null; fileIds: string[] }

export function parseMaterial(raw: Record<string, unknown>): { value: MaterialInput } | { errors: FieldError[] } {
  const errors: FieldError[] = []
  const title = text(raw.title)
  const subject = text(raw.subject)
  const body = text(raw.body)
  const fileIds = ids(raw.fileIds)
  if (!title || title.length > LIMITS.title) errors.push({ field: 'title', message: `Название — от 1 до ${LIMITS.title} символов.` })
  if (!subject || subject.length > LIMITS.subject) errors.push({ field: 'subject', message: 'Укажите предмет.' })
  if (body.length > LIMITS.text) errors.push({ field: 'body', message: 'Текст слишком длинный.' })
  if (!fileIds || fileIds.length > LIMITS.filesPerMaterial) errors.push({ field: 'fileIds', message: `Можно приложить до ${LIMITS.filesPerMaterial} файлов.` })
  else if (!body && fileIds.length === 0) errors.push({ field: 'body', message: 'Добавьте текст или файл.' })
  return errors.length ? { errors } : { value: { title, subject, body: body || null, fileIds: fileIds! } }
}

export type HomeworkInput = {
  title: string; subject: string; instructions: string; dueAt: Date | null
  materialIds: string[]; studentIds: string[]; clientRequestId: string | null
}

export function parseHomework(raw: Record<string, unknown>, now: Date): { value: HomeworkInput } | { errors: FieldError[] } {
  const errors: FieldError[] = []
  const title = text(raw.title)
  const subject = text(raw.subject)
  const instructions = text(raw.instructions)
  const materialIds = ids(raw.materialIds)
  const studentIds = ids(raw.studentIds)
  const clientRequestId = raw.clientRequestId === undefined ? null : text(raw.clientRequestId)
  let dueAt: Date | null = null
  if (raw.dueAt !== undefined && raw.dueAt !== null && raw.dueAt !== '') {
    dueAt = typeof raw.dueAt === 'string' ? new Date(raw.dueAt) : null
    if (!dueAt || Number.isNaN(dueAt.getTime())) errors.push({ field: 'dueAt', message: 'Неверная дата сдачи.' })
    else if (dueAt <= now) errors.push({ field: 'dueAt', message: 'Срок сдачи должен быть в будущем.' })
  }
  if (!title || title.length > LIMITS.title) errors.push({ field: 'title', message: `Название — от 1 до ${LIMITS.title} символов.` })
  if (!subject || subject.length > LIMITS.subject) errors.push({ field: 'subject', message: 'Укажите предмет.' })
  if (instructions.length > LIMITS.text) errors.push({ field: 'instructions', message: 'Текст задания слишком длинный.' })
  if (!materialIds) errors.push({ field: 'materialIds', message: 'Неверный список материалов.' })
  else if (!instructions && materialIds.length === 0) errors.push({ field: 'instructions', message: 'Добавьте текст задания или материал.' })
  if (!studentIds || studentIds.length === 0) errors.push({ field: 'studentIds', message: 'Выберите хотя бы одного ученика.' })
  else if (studentIds.length > LIMITS.recipientsPerHomework) errors.push({ field: 'studentIds', message: 'Слишком много получателей.' })
  if (clientRequestId !== null && (clientRequestId.length < 8 || clientRequestId.length > 100)) errors.push({ field: 'clientRequestId', message: 'Неверный идентификатор запроса.' })
  return errors.length ? { errors } : { value: { title, subject, instructions, dueAt, materialIds: materialIds!, studentIds: studentIds!, clientRequestId } }
}

export type SubmissionInput = { body: string | null; fileIds: string[]; clientRequestId: string }

export function parseSubmission(raw: Record<string, unknown>): { value: SubmissionInput } | { errors: FieldError[] } {
  const errors: FieldError[] = []
  const body = text(raw.body)
  const fileIds = ids(raw.fileIds)
  const clientRequestId = text(raw.clientRequestId)
  if (body.length > LIMITS.text) errors.push({ field: 'body', message: 'Ответ слишком длинный.' })
  if (!fileIds || fileIds.length > LIMITS.filesPerSubmission) errors.push({ field: 'fileIds', message: `Можно приложить до ${LIMITS.filesPerSubmission} файлов.` })
  else if (!body && fileIds.length === 0) errors.push({ field: 'body', message: 'Напишите ответ или приложите файл.' })
  if (clientRequestId.length < 8 || clientRequestId.length > 100) errors.push({ field: 'clientRequestId', message: 'Неверный идентификатор запроса.' })
  return errors.length ? { errors } : { value: { body: body || null, fileIds: fileIds!, clientRequestId } }
}

export function parseFeedback(raw: Record<string, unknown>): { value: { feedback: string; grade: string | null } } | { errors: FieldError[] } {
  const feedback = text(raw.feedback)
  const grade = text(raw.grade)
  const errors: FieldError[] = []
  if (!feedback && !grade) errors.push({ field: 'feedback', message: 'Напишите комментарий или поставьте оценку.' })
  if (feedback.length > LIMITS.text) errors.push({ field: 'feedback', message: 'Комментарий слишком длинный.' })
  if (grade.length > LIMITS.grade) errors.push({ field: 'grade', message: `Оценка — до ${LIMITS.grade} символов.` })
  return errors.length ? { errors } : { value: { feedback, grade: grade || null } }
}

export type HomeworkStatus = 'assigned' | 'overdue' | 'submitted' | 'reviewed'

/**
 * Статус ДЗ у конкретного ученика не хранится в базе, а вычисляется из попыток (§5 архитектуры):
 * нет попыток → «назначено» или «просрочено»; последняя попытка проверена → «проверено»; иначе «сдано».
 */
export function homeworkStatus(dueAt: Date | null, attempts: { attemptNumber: number; reviewedAt: Date | null }[], now: Date): HomeworkStatus {
  if (attempts.length === 0) return dueAt && dueAt < now ? 'overdue' : 'assigned'
  const latest = attempts.reduce((a, b) => (b.attemptNumber > a.attemptNumber ? b : a))
  return latest.reviewedAt ? 'reviewed' : 'submitted'
}

export function nextAttemptNumber(existing: number[]): number {
  return existing.reduce((max, n) => Math.max(max, n), 0) + 1
}
