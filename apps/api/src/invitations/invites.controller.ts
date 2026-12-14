import { BadRequestException, Body, ConflictException, Controller, Get, GoneException, Header, HttpException, NotFoundException, Param, Post, UseGuards } from '@nestjs/common'
import { DatabaseService } from '../database/database.service'
import { assertStudent, assertTutor, CurrentUser, type AuthUser } from '../homework/current-user'
import { digest, SameOrigin, secret, VerifiedSession } from './access'

const person = { id: true, displayName: true }
const active = () => ({ revokedAt: null, acceptedAt: null, expiresAt: { gt: new Date() } })
function hashToken(token: unknown) {
  if (typeof token !== 'string' || !/^[\w-]{43}$/.test(token)) throw new BadRequestException('Некорректная ссылка.')
  return digest(token)
}
function unavailable(invite: { revokedAt: Date | null; acceptedAt: Date | null; expiresAt: Date } | null): never {
  if (!invite) throw new NotFoundException('Приглашение не найдено.')
  if (invite.revokedAt) throw new GoneException('Репетитор отозвал приглашение. Попросите новую ссылку.')
  if (invite.acceptedAt) throw new ConflictException('Эту ссылку уже использовали.')
  throw new GoneException('Срок приглашения истёк. Попросите новую ссылку.')
}

@Controller()
@UseGuards(SameOrigin, VerifiedSession)
export class InvitesController {
  constructor(private readonly db: DatabaseService) {}

  @Get('relationships')
  @Header('Cache-Control', 'no-store')
  async dashboard(@CurrentUser() user: AuthUser) {
    const tutor = user.role === 'TUTOR'
    const me = await this.db.user.findUniqueOrThrow({ where: { id: user.id }, select: { ...person, role: true } })
    const links = await this.db.tutorStudent.findMany({
      where: { status: 'ACTIVE', ...(tutor ? { tutorId: user.id } : { studentId: user.id }) },
      select: { tutor: { select: person }, student: { select: person } }, orderBy: { updatedAt: 'desc' },
    })
    const invites = tutor ? await this.db.invite.findMany({
      where: { tutorId: user.id, ...active() }, select: { id: true, expiresAt: true }, orderBy: { createdAt: 'desc' },
    }) : []
    return { me, people: links.map(link => tutor ? link.student : link.tutor), invites }
  }

  @Post('invites')
  @Header('Cache-Control', 'no-store')
  async issue(@CurrentUser() user: AuthUser) {
    assertTutor(user)
    const token = secret()
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id} FOR UPDATE`
      const count = await tx.invite.count({ where: { tutorId: user.id, createdAt: { gt: new Date(Date.now() - 3600000) } } })
      if (count >= 30) throw new HttpException('Слишком много приглашений. Повторите позже.', 429)
      const row = await tx.invite.create({
        data: { tutorId: user.id, tokenHash: digest(token), expiresAt: new Date(Date.now() + 7 * 86400000) },
        select: { id: true, expiresAt: true },
      })
      return { ...row, token }
    })
  }

  @Post('invites/:id/revoke')
  async revoke(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    assertTutor(user)
    const result = await this.db.invite.updateMany({
      where: { id, tutorId: user.id, ...active() }, data: { revokedAt: new Date() },
    })
    if (!result.count) throw new NotFoundException('Активная ссылка не найдена.')
    return { revoked: true }
  }

  @Post('invites/preview')
  async preview(@CurrentUser() user: AuthUser, @Body('token') token: unknown) {
    assertStudent(user)
    const row = await this.db.invite.findUnique({ where: { tokenHash: hashToken(token) }, include: { tutor: { select: person } } })
    if (!row || row.revokedAt || row.acceptedAt || row.expiresAt <= new Date()) return unavailable(row)
    return { tutor: row.tutor, expiresAt: row.expiresAt }
  }

  @Post('invites/accept')
  async accept(@CurrentUser() user: AuthUser, @Body('token') token: unknown, @Body('consent') consent: unknown) {
    assertStudent(user)
    if (consent !== true) throw new BadRequestException('Подтвердите подключение.')
    const tokenHash = hashToken(token)
    return this.db.$transaction(async tx => {
      // Only one transaction can claim this token, including when a revoke races acceptance.
      const claimed = await tx.invite.updateMany({
        where: { tokenHash, ...active() }, data: { studentId: user.id, acceptedAt: new Date() },
      })
      const row = await tx.invite.findUnique({ where: { tokenHash } })
      if (!row || !claimed.count) return unavailable(row)
      const pair = { tutorId: row.tutorId, studentId: user.id }
      await tx.tutorStudent.upsert({
        where: { tutorId_studentId: pair }, create: pair, update: { status: 'ACTIVE' },
      })
      return { connected: true }
    })
  }
}
