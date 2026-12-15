import { enqueue } from '../notifications/events'
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { DatabaseService } from '../database/database.service'
import { FilesService } from './files.service'
import { homeworkStatus, nextAttemptNumber, parseFeedback, parseHomework, parseSubmission } from './homework.rules'
import type { HomeworkStatus } from './homework.rules'
import { materialView } from './materials.service'

const fileSelect = { select: { file: { select: { id: true, originalName: true, mediaType: true, sizeBytes: true } } }, orderBy: { position: 'asc' as const } }
const lessonSelect = { select: { id: true, startsAt: true } }
const materialsInclude = { orderBy: { position: 'asc' as const }, include: { material: { include: { files: fileSelect } } } }
const attemptsInclude = { orderBy: { attemptNumber: 'desc' as const }, include: { files: fileSelect } }

type FileRow = { file: { id: string; originalName: string; mediaType: string; sizeBytes: number } }
const files = (rows: FileRow[]) => rows.map(({ file }) => ({ id: file.id, name: file.originalName, mediaType: file.mediaType, sizeBytes: file.sizeBytes }))

type AttemptRow = { id: string; attemptNumber: number; body: string | null; submittedAt: Date; feedback: string | null; grade: string | null; reviewedAt: Date | null; files: FileRow[] }
const attemptView = (a: AttemptRow) => ({
  id: a.id, attemptNumber: a.attemptNumber, body: a.body, submittedAt: a.submittedAt,
  feedback: a.feedback, grade: a.grade, reviewedAt: a.reviewedAt, files: files(a.files),
})

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
}

@Injectable()
export class HomeworkService {
  constructor(private readonly db: DatabaseService, private readonly filesService: FilesService) {}

  // ───────────── Репетитор ─────────────

  /** Активные ученики репетитора — список для выбора получателей рассылки. */
  async students(tutorId: string) {
    const links = await this.db.tutorStudent.findMany({
      where: { tutorId, status: 'ACTIVE' },
      include: { student: { select: { id: true, displayName: true } } },
      orderBy: { student: { displayName: 'asc' } },
    })
    return links.map(link => ({ id: link.student.id, name: link.student.displayName }))
  }

  /** Создать ДЗ и разослать выбранным ученикам. Всё в одной транзакции; повтор запроса не создаёт дубль. */
  async create(tutorId: string, raw: Record<string, unknown>, now = new Date()) {
    const lessonId = raw.lessonId
    if (lessonId != null && (typeof lessonId !== 'string' || !lessonId.trim())) {
      throw new BadRequestException('Укажите занятие.')
    }
    const clientRequestId = typeof raw.clientRequestId === 'string' ? raw.clientRequestId.trim() : ''
    if (clientRequestId) {
      const existing = await this.db.homework.findUnique({ where: { tutorId_clientRequestId: { tutorId, clientRequestId } } })
      if (existing) {
        if (existing.lessonId !== (lessonId ?? null)) throw new ConflictException('Запрос уже использован для другого задания.')
        return this.tutorDetail(tutorId, existing.id, now)
      }
    }

    try {
      const homework = await this.db.$transaction(async tx => {
        let fields = raw
        if (lessonId) {
          const lesson = await tx.lesson.findFirst({
            where: { id: lessonId, status: { not: 'CANCELLED' }, tutorStudent: { tutorId, status: 'ACTIVE' } },
            select: { subject: true, tutorStudent: { select: { studentId: true } } },
          })
          if (!lesson) throw new NotFoundException('Занятие недоступно.')
          // Neither the subject nor the recipient can be changed by the request.
          fields = { ...raw, subject: lesson.subject, studentIds: [lesson.tutorStudent.studentId] }
        }
        const parsed = parseHomework(fields, now)
        if ('errors' in parsed) throw new BadRequestException({ errors: parsed.errors })
        const input = parsed.value
        const materials = await tx.material.count({
          where: {
            id: { in: input.materialIds }, ownerTutorId: tutorId, archivedAt: null,
            ...(lessonId ? { lessons: { some: { lessonId } } } : {}),
          },
        })
        if (materials !== input.materialIds.length) throw new BadRequestException(lessonId ? 'Сначала опубликуйте материал на уроке.' : 'Материал не найден в вашей библиотеке.')
        const links = await tx.tutorStudent.findMany({
          where: { tutorId, studentId: { in: input.studentIds }, status: 'ACTIVE' }, select: { id: true },
        })
        if (links.length !== input.studentIds.length) throw new BadRequestException('Задание можно отправить только своим активным ученикам.')

        const created = await tx.homework.create({
          data: {
            tutorId, lessonId: lessonId ?? null, title: input.title, subject: input.subject, instructions: input.instructions, dueAt: input.dueAt,
            clientRequestId: input.clientRequestId,
            materials: { create: input.materialIds.map((materialId, position) => ({ materialId, position })) },
            recipients: { create: links.map(link => ({ tutorStudentId: link.id })) },
          },
        })
        // с этого момента материалы заморожены: правка — только через копию
        await tx.material.updateMany({ where: { id: { in: input.materialIds }, publishedAt: null }, data: { publishedAt: now } })
        await enqueue(tx, input.studentIds, 'ASSIGNED', created.id)
        return created
      })
      return this.tutorDetail(tutorId, homework.id, now)
    } catch (error) {
      if (clientRequestId && isUniqueViolation(error)) {
        const existing = await this.db.homework.findUniqueOrThrow({ where: { tutorId_clientRequestId: { tutorId, clientRequestId } } })
        if (existing.lessonId !== (lessonId ?? null)) throw new ConflictException('Запрос уже использован для другого задания.')
        return this.tutorDetail(tutorId, existing.id, now)
      }
      throw error
    }
  }

  /** Список выданных ДЗ со сводкой: сколько сдали, сколько ждут проверки. */
  async tutorList(tutorId: string, now = new Date()) {
    const rows = await this.db.homework.findMany({
      where: { tutorId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        lesson: lessonSelect,
        recipients: {
          include: {
            tutorStudent: { select: { student: { select: { id: true, displayName: true } } } },
            submissions: { select: { attemptNumber: true, reviewedAt: true } },
          },
        },
      },
    })
    return rows.map(hw => {
      const counts: Record<HomeworkStatus, number> = { assigned: 0, overdue: 0, submitted: 0, reviewed: 0 }
      for (const r of hw.recipients) counts[homeworkStatus(hw.dueAt, r.submissions, now)]++
      return {
        id: hw.id, lesson: hw.lesson, title: hw.title, subject: hw.subject, dueAt: hw.dueAt, createdAt: hw.createdAt,
        students: hw.recipients.map(r => r.tutorStudent.student.displayName), counts,
      }
    })
  }

  async tutorDetail(tutorId: string, id: string, now = new Date()) {
    const hw = await this.db.homework.findFirst({
      where: { id, tutorId },
      include: {
        materials: materialsInclude,
        lesson: lessonSelect,
        recipients: {
          include: {
            tutorStudent: { select: { student: { select: { id: true, displayName: true } } } },
            submissions: attemptsInclude,
          },
        },
      },
    })
    if (!hw) throw new NotFoundException()
    return {
      id: hw.id, lesson: hw.lesson, title: hw.title, subject: hw.subject, instructions: hw.instructions, dueAt: hw.dueAt, createdAt: hw.createdAt,
      materials: hw.materials.map(({ material }) => materialView(material)),
      recipients: hw.recipients.map(r => ({
        id: r.id,
        student: { id: r.tutorStudent.student.id, name: r.tutorStudent.student.displayName },
        status: homeworkStatus(hw.dueAt, r.submissions, now),
        attempts: r.submissions.map(attemptView),
      })),
    }
  }

  /** Комментарий и оценка к конкретной попытке. Старые попытки и их комментарии сохраняются. */
  async review(tutorId: string, submissionId: string, raw: Record<string, unknown>, now = new Date()) {
    const parsed = parseFeedback(raw)
    if ('errors' in parsed) throw new BadRequestException({ errors: parsed.errors })
    return this.db.$transaction(async tx => {
      const result = await tx.submission.updateMany({
        where: { id: submissionId, recipient: { homework: { tutorId } } },
        data: { feedback: parsed.value.feedback || null, grade: parsed.value.grade, reviewedAt: now },
      })
      if (result.count === 0) throw new NotFoundException()
      const updated = await tx.submission.findUniqueOrThrow({
        where: { id: submissionId },
        include: { files: fileSelect, recipient: { select: { tutorStudent: { select: { studentId: true } } } } },
      })
      // Editing the same review must not send another notification.
      await enqueue(tx, [updated.recipient.tutorStudent.studentId], 'REVIEWED', submissionId)
      return attemptView(updated)
    })
  }

  // ───────────── Ученик ─────────────

  /** Все ДЗ ученика от всех репетиторов. Группировку «предмет → репетитор» делает интерфейс. */
  async studentList(studentId: string, now = new Date()) {
    const rows = await this.db.homeworkRecipient.findMany({
      where: { tutorStudent: { studentId } },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        homework: { select: { lesson: lessonSelect, title: true, subject: true, dueAt: true, createdAt: true, tutor: { select: { id: true, displayName: true } } } },
        submissions: { select: { attemptNumber: true, reviewedAt: true } },
      },
    })
    return rows.map(r => ({
      id: r.id, lesson: r.homework.lesson, title: r.homework.title, subject: r.homework.subject,
      tutor: { id: r.homework.tutor.id, name: r.homework.tutor.displayName },
      dueAt: r.homework.dueAt, assignedAt: r.homework.createdAt,
      status: homeworkStatus(r.homework.dueAt, r.submissions, now), attempts: r.submissions.length,
    }))
  }

  async studentDetail(studentId: string, recipientId: string, now = new Date()) {
    const r = await this.db.homeworkRecipient.findFirst({
      where: { id: recipientId, tutorStudent: { studentId } },
      include: {
        homework: { include: { lesson: lessonSelect, tutor: { select: { id: true, displayName: true } }, materials: materialsInclude } },
        submissions: attemptsInclude,
      },
    })
    if (!r) throw new NotFoundException()
    const hw = r.homework
    return {
      id: r.id, lesson: hw.lesson, title: hw.title, subject: hw.subject, instructions: hw.instructions, dueAt: hw.dueAt, assignedAt: hw.createdAt,
      tutor: { id: hw.tutor.id, name: hw.tutor.displayName },
      status: homeworkStatus(hw.dueAt, r.submissions, now),
      materials: hw.materials.map(({ material }) => {
        const { locked: _locked, ...view } = materialView(material)
        return view
      }),
      attempts: r.submissions.map(attemptView),
    }
  }

  /** Новая попытка: текст и/или файлы. Повтор с тем же clientRequestId вернёт уже сохранённую попытку. */
  async submit(studentId: string, recipientId: string, raw: Record<string, unknown>) {
    const parsed = parseSubmission(raw)
    if ('errors' in parsed) throw new BadRequestException({ errors: parsed.errors })
    const input = parsed.value

    const recipient = await this.db.homeworkRecipient.findFirst({ where: { id: recipientId, tutorStudent: { studentId } }, select: { homework: { select: { tutorId: true } } } })
    if (!recipient) throw new NotFoundException()

    const replay = (attempt: ReturnType<typeof attemptView>) => {
      if (attempt.body !== input.body || attempt.files.length !== input.fileIds.length ||
          attempt.files.some((file, i) => file.id !== input.fileIds[i])) {
        throw new ConflictException('Ответ изменился. Отправьте его как новую попытку.')
      }
      return attempt
    }
    const existing = await this.findAttempt(recipientId, input.clientRequestId)
    if (existing) return replay(existing)
    await this.filesService.assertAttachable(studentId, input.fileIds)

    try {
      const created = await this.db.$transaction(async tx => {
        const previous = await tx.submission.findMany({ where: { recipientId }, select: { attemptNumber: true } })
        const attempt = await tx.submission.create({
          data: {
            recipientId, attemptNumber: nextAttemptNumber(previous.map(p => p.attemptNumber)),
            body: input.body, clientRequestId: input.clientRequestId,
            files: { create: input.fileIds.map((fileId, position) => ({ fileId, position })) },
          },
          include: { files: fileSelect },
        })
        await enqueue(tx, [recipient.homework.tutorId], 'SUBMITTED', attempt.id)
        return attempt
      })
      return attemptView(created)
    } catch (error) {
      if (!isUniqueViolation(error)) throw error
      const retried = await this.findAttempt(recipientId, input.clientRequestId)
      if (retried) return replay(retried)
      throw new ConflictException('Ответ отправлялся одновременно с другого устройства. Обновите страницу.')
    }
  }

  private async findAttempt(recipientId: string, clientRequestId: string) {
    const row = await this.db.submission.findUnique({
      where: { recipientId_clientRequestId: { recipientId, clientRequestId } },
      include: { files: fileSelect },
    })
    return row ? attemptView(row) : null
  }
}
