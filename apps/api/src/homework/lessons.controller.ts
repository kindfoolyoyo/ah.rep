import { BadRequestException, Body, Controller, Get, NotFoundException, Post, UseGuards } from '@nestjs/common'
import { DatabaseService } from '../database/database.service'
import { VerifiedSession, SameOrigin } from '../invitations/access'
import { CurrentUser, assertTutor, type AuthUser } from './current-user'

@Controller('lessons')
@UseGuards(VerifiedSession, SameOrigin)
export class LessonsController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async list(@CurrentUser() user: AuthUser) {
    const tutor = user.role === 'TUTOR'
    const person = { select: { id: true, displayName: true } }
    const rows = await this.db.lesson.findMany({
      where: { tutorStudent: { status: 'ACTIVE', ...(tutor ? { tutorId: user.id } : { studentId: user.id }) } },
      select: {
        id: true, subject: true, startsAt: true,
        tutorStudent: { select: { student: person, tutor: person } },
        homeworks: { select: { title: true }, orderBy: { createdAt: 'desc' } },
      },
      orderBy: { startsAt: 'desc' },
    })
    return rows.map(({ tutorStudent, ...lesson }) => ({
      ...lesson, participant: tutor ? tutorStudent.student : tutorStudent.tutor,
    }))
  }

  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() input: Record<string, unknown>) {
    assertTutor(user)
    const subject = typeof input?.subject === 'string' ? input.subject.trim() : ''
    const startsAt = typeof input?.startsAt === 'string' ? new Date(input.startsAt) : null
    if (!subject || subject.length > 100 || !startsAt || !Number.isFinite(startsAt.getTime()) || typeof input.studentId !== 'string') {
      throw new BadRequestException('Укажите ученика, предмет и дату занятия.')
    }
    const link = await this.db.tutorStudent.findFirst({
      where: { tutorId: user.id, studentId: input.studentId, status: 'ACTIVE' }, select: { id: true },
    })
    if (!link) throw new NotFoundException('Ученик недоступен.')
    return this.db.lesson.create({
      data: { tutorStudentId: link.id, startsAt, subject }, select: { id: true },
    })
  }
}
