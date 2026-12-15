import { BadRequestException, Body, ConflictException, Controller, Get, Header, HttpException, NotFoundException, Param, Post, ServiceUnavailableException, UseGuards } from '@nestjs/common'
import type { Prisma } from '@prisma/client'
import { DatabaseService } from '../database/database.service'
import { CurrentUser, assertTutor, type AuthUser } from '../homework/current-user'
import { parseMaterial } from '../homework/homework.rules'
import { SameOrigin, VerifiedSession } from '../invitations/access'

const view = { id: true, subject: true, topic: true, state: true, result: true }
export function config() {
  const { AI_MODEL_URI: modelUri, AI_API_KEY: key, AI_MONTHLY_REQUESTS } = process.env
  const limit = Number(AI_MONTHLY_REQUESTS)
  return modelUri && key && Number.isSafeInteger(limit) && limit > 0 ? { modelUri, key, limit } : null
}

// Serialize only admission and claims across API replicas. No network I/O under this lock.
export async function lock(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(142652)`
}

@Controller('ai-drafts')
@UseGuards(VerifiedSession, SameOrigin)
export class AiController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async current(@CurrentUser() user: AuthUser) {
    assertTutor(user)
    const draft = await this.db.aiRequest.findFirst({
      where: { tutorId: user.id }, orderBy: { createdAt: 'desc' }, select: view,
    })
    return { enabled: !!config(), draft: draft && !['SAVED', 'DISCARDED'].includes(draft.state) ? draft : null }
  }

  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() raw: Record<string, unknown>) {
    assertTutor(user)
    const tutorId = user.id
    function field(name: string, max: number) {
      const value = raw?.[name]
      if (typeof value !== 'string' || !value.trim() || value.length > max || /[\x00-\x1f@]/.test(value)) {
        throw new BadRequestException('Проверьте поля и уберите личные данные.')
      }
      return value.trim()
    }
    const clientRequestId = field('clientRequestId', 80)
    const input = { subject: field('subject', 100), topic: field('topic', 120), level: field('level', 50), kind: field('kind', 15) }
    if (!['Задание', 'Объяснение'].includes(input.kind)) throw new BadRequestException()
    return this.db.$transaction(async tx => {
      await lock(tx)
      const prior = await tx.aiRequest.findUnique({ where: { tutorId_clientRequestId: { tutorId, clientRequestId } } })
      if (prior) {
        if (Object.entries(input).some(([k, v]) => prior[k as keyof typeof input] !== v)) throw new ConflictException()
        return { id: prior.id }
      }
      const settings = config()
      if (!settings) throw new ServiceUnavailableException('ИИ отключён. Создайте материал вручную.')
      const active = await tx.aiRequest.count({ where: { tutorId, state: { in: ['QUEUED', 'RUNNING', 'READY'] } } })
      if (active) throw new ConflictException('Сначала завершите текущую работу с черновиком.')
      const month = new Date()
      month.setUTCDate(1)
      month.setUTCHours(0, 0, 0, 0)
      const used = await tx.aiRequest.count({ where: { createdAt: { gte: month } } })
      const daily = await tx.aiRequest.count({ where: { tutorId, createdAt: { gte: new Date(Date.now() - 86400000) } } })
      if (used >= settings.limit || daily >= 10) throw new HttpException('Лимит генераций исчерпан. Создайте материал вручную.', 429)
      return tx.aiRequest.create({ data: { tutorId, clientRequestId, ...input }, select: { id: true } })
    })
  }

  @Post(':id/discard')
  async discard(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    assertTutor(user)
    const changed = await this.db.aiRequest.updateMany({
      where: { id, tutorId: user.id, state: 'READY' }, data: { state: 'DISCARDED', result: null },
    })
    if (!changed.count) throw new NotFoundException()
    return { discarded: true }
  }

  @Post(':id/save')
  async save(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() raw: Record<string, unknown>) {
    assertTutor(user)
    const parsed = parseMaterial({ title: raw?.title, subject: raw?.subject, body: raw?.body, fileIds: [] })
    if ('errors' in parsed) throw new BadRequestException({ errors: parsed.errors })
    const { title, subject, body } = parsed.value
    return this.db.$transaction(async tx => {
      const where = { id, tutorId: user.id }
      const claimed = await tx.aiRequest.updateMany({ where: { ...where, state: 'READY' }, data: { state: 'SAVED' } })
      if (!claimed.count) {
        const saved = await tx.aiRequest.findFirst({ where: { ...where, state: 'SAVED' } })
        if (!saved) throw new NotFoundException()
        return { id: saved.materialId }
      }
      const source = await tx.aiRequest.findUniqueOrThrow({ where: { id }, select: { topic: true, subject: true, result: true } })
      const edited = title !== source.topic || subject !== source.subject || body !== source.result
      const material = await tx.material.create({ data: { title, subject, body, ownerTutorId: user.id }, select: { id: true } })
      await tx.aiRequest.update({ where: { id }, data: { materialId: material.id, edited } })
      return material
    })
  }
}
