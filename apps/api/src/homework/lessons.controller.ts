import { enqueue } from '../notifications/events'
import { allowedHosts, lessonUrl } from './lesson-links'
import { fileView, materialView } from './materials.service'
import { BadRequestException, Body, ConflictException, Controller, Get, Header, Param, NotFoundException, Post, UseGuards } from '@nestjs/common'
import { DatabaseService } from '../database/database.service'
import { VerifiedSession, SameOrigin } from '../invitations/access'
import { CurrentUser, assertTutor, type AuthUser } from './current-user'

@Controller('lessons')
@UseGuards(VerifiedSession, SameOrigin)
export class LessonsController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  async list(@CurrentUser() user: AuthUser) {
    return this.visibleLessons(user)
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  async detail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    const [lesson] = await this.visibleLessons(user, id)
    if (!lesson) throw new NotFoundException('Занятие недоступно.')
    return lesson
  }

  private async visibleLessons(user: AuthUser, id?: string) {
    const tutor = user.role === 'TUTOR'
    const person = { select: { id: true, displayName: true } }
    const rows = await this.db.lesson.findMany({
      where: { id, tutorStudent: { status: 'ACTIVE', ...(tutor ? { tutorId: user.id } : { studentId: user.id }) } },
      select: {
        id: true, subject: true, startsAt: true,
        durationMinutes: true, meetingUrl: true, boardUrl: true, completedAt: true, status: true, version: true, cancelledAt: true,
        tutorStudent: { select: { student: person, tutor: person } },
        materials: {
          select: { material: { select: { id: true, title: true } } },
          orderBy: { publishedAt: 'asc' },
        },
        homeworks: { select: { title: true }, orderBy: { createdAt: 'desc' } },
      },
      orderBy: { startsAt: "asc" },
    })
    return rows.map(({ tutorStudent, materials, ...lesson }) => ({
      ...lesson,
      meetingUrl: lesson.status === 'PLANNED' ? lessonUrl(lesson.meetingUrl, 'call') : null,
      boardUrl: lesson.status === 'PLANNED' ? lessonUrl(lesson.boardUrl, 'board') : null,
      tutor: tutorStudent.tutor, student: tutorStudent.student, canComplete: tutor && lesson.status === 'PLANNED',
      materials: materials.map(item => item.material), participant: tutor ? tutorStudent.student : tutorStudent.tutor,
    }))
  }

  @Get(':id/materials/:materialId')
  @Header('Cache-Control', 'private, no-store')
  async readMaterial(@CurrentUser() user: AuthUser, @Param('id') lessonId: string, @Param('materialId') materialId: string) {
    const participant = user.role === 'TUTOR' ? { tutorId: user.id } : { studentId: user.id }
    const row = await this.db.lessonMaterial.findFirst({
      where: {
        lessonId, materialId, lesson: { tutorStudent: { ...participant, status: 'ACTIVE' } },
        material: { publishedAt: { not: null } },
      },
      select: { material: { include: { files: fileView } } },
    })
    if (!row) throw new NotFoundException('Материал недоступен.')
    return materialView(row.material)
  }

  @Post(':id/materials')
  async publish(@CurrentUser() user: AuthUser, @Param('id') lessonId: string, @Body() input: Record<string, unknown>) {
    assertTutor(user)
    const materialId = input?.materialId
    if (typeof materialId !== 'string' || !materialId) throw new BadRequestException('Выберите материал.')
    return this.db.$transaction(async tx => {
      const lessons = await tx.$queryRaw<{ id: string }[]>`
        SELECT l.id FROM "Lesson" l JOIN "TutorStudent" t ON t.id = l."tutorStudentId"
        WHERE l.id = ${lessonId} AND l.status <> 'CANCELLED'
          AND t."tutorId" = ${user.id} AND t.status = 'ACTIVE'
        FOR UPDATE OF l FOR SHARE OF t`
      if (!lessons.length) throw new NotFoundException('Занятие недоступно.')
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "Material" WHERE id = ${materialId} AND "ownerTutorId" = ${user.id}
          AND "archivedAt" IS NULL FOR UPDATE`
      if (!rows.length) throw new NotFoundException('Материал недоступен.')
      await tx.material.updateMany({ where: { id: materialId, publishedAt: null }, data: { publishedAt: new Date() } })
      return tx.lessonMaterial.upsert({
        where: { lessonId_materialId: { lessonId, materialId } },
        create: { lessonId, materialId }, update: {},
      })
    })
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() input: Record<string, unknown>) {
    return this.save(user, input)
  }

  @Post(':id/reschedule')
  move(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() input: Record<string, unknown>) {
    return this.save(user, input, id)
  }

  @Post(':id/cancel')
  cancel(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() input: Record<string, unknown>) {
    return this.save(user, input, id, 'CANCELLED')
  }

  @Post(':id/complete')
  complete(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() input: Record<string, unknown>) {
    return this.save(user, input, id, 'COMPLETED')
  }

  private async save(user: AuthUser, input: Record<string, unknown>, id?: string, transition?: 'CANCELLED' | 'COMPLETED') {
    assertTutor(user)
    const tutorId = user.id
    const subject = typeof input?.subject === 'string' ? input.subject.trim() : ''
    if (!id && (!subject || subject.length > 100 || typeof input?.studentId !== 'string')) {
      throw new BadRequestException('Укажите ученика и предмет.')
    }
    const slot = transition ? null : readSlot(input)
    return this.db.$transaction(async tx => {
      const link = await tx.tutorStudent.findFirst({
        where: { tutorId, status: 'ACTIVE', ...(id ? { lessons: { some: { id } } } : { studentId: String(input.studentId) }) },
        select: { id: true, studentId: true },
      })
      if (!link) throw new NotFoundException('Занятие или ученик недоступны.')
      const studentId = link.studentId
      // All writers acquire participant rows in the same order. The next READ COMMITTED
      // statement sees reservations made by the preceding transaction, even for another pair.
      await tx.$queryRaw`SELECT id FROM "User" WHERE id IN (${tutorId}, ${studentId}) ORDER BY id FOR UPDATE`
      const active = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "TutorStudent"
        WHERE id = ${link.id} AND status = 'ACTIVE' FOR SHARE`
      if (!active.length) throw new NotFoundException('Связь с учеником неактивна.')
      if (id) {
        const existing = await tx.lesson.findUnique({ where: { id } })
        if (!existing || existing.status !== 'PLANNED' || existing.version !== input?.version) {
          throw new ConflictException('Расписание изменилось. Обновите список занятий.')
        }
        if (transition) {
          const updated = await tx.lesson.update({
            where: { id },
            data: {
              status: transition, version: { increment: 1 },
              ...(transition === 'COMPLETED' ? { completedAt: new Date() } : { cancelledAt: new Date() }),
            },
            select: { id: true, status: true, version: true, completedAt: true },
          })
          if (transition === 'CANCELLED') await enqueue(tx, [studentId], 'CANCELLED', id)
          return updated
        }
      }
      if (!slot) throw new BadRequestException()
      const start = slot.startsAt.getTime()
      const nearby = await tx.lesson.findMany({
        where: {
          ...(id ? { id: { not: id } } : {}), status: { not: 'CANCELLED' },
          tutorStudent: { OR: [{ tutorId }, { studentId }] },
          // The database caps a lesson at one day. Adjacent intervals are allowed.
          startsAt: { gt: new Date(start - 86400000), lt: new Date(start + slot.durationMinutes * 60000) },
        },
        select: { startsAt: true, durationMinutes: true },
      })
      if (nearby.some(row => row.startsAt.getTime() + row.durationMinutes * 60000 > start)) {
        throw new ConflictException('У вас или ученика уже есть занятие в это время.')
      }
      if (id) {
        const updated = await tx.lesson.update({
          where: { id }, data: { ...slot, version: { increment: 1 } }, select: { id: true, version: true },
        })
        await enqueue(tx, [studentId], 'RESCHEDULED', id + ':' + updated.version)
        return { id }
      }
      const created = await tx.lesson.create({ data: { tutorStudentId: link.id, subject, ...slot }, select: { id: true } })
      await enqueue(tx, [studentId], 'SCHEDULED', created.id)
      return created
    }, { isolationLevel: 'ReadCommitted' })
  }
}

function readSlot(input: Record<string, unknown>) {
  const raw = input?.startsAt
  const startsAt = typeof raw === 'string' ? new Date(raw) : new Date(NaN)
  if (typeof raw !== 'string' || !Number.isFinite(startsAt.getTime()) || startsAt.toISOString() !== raw ||
      startsAt.getUTCFullYear() < 1900 || startsAt.getUTCFullYear() > 9999) {
    throw new BadRequestException('Проверьте дату и время занятия.')
  }
  const durationMinutes = input.durationMinutes === undefined ? 60 : input.durationMinutes
  if (typeof durationMinutes !== 'number' || !Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 1440) {
    throw new BadRequestException('Укажите длительность от 1 до 1440 минут.')
  }
  return {
    startsAt, durationMinutes,
    meetingUrl: readLink(input.meetingUrl, 'call'),
    boardUrl: input.boardUrl === undefined ? undefined : readLink(input.boardUrl, 'board'),
  }
}

function readLink(raw: unknown, kind: 'call' | 'board') {
  if (raw == null || (typeof raw === 'string' && !raw.trim())) return null
  const url = lessonUrl(raw, kind)
  if (url) return url
  const hosts = allowedHosts(kind)
  const label = kind === 'call' ? 'Звонок' : 'Доска'
  throw new BadRequestException(hosts.length
    ? label + ' — укажите HTTPS-ссылку на ' + hosts.join(', ')
    : label + ' — внешние ссылки отключены.')
}
