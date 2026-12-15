import { Controller, Get, Header, UseGuards } from '@nestjs/common'
import { DatabaseService } from '../database/database.service'
import { CurrentUser, type AuthUser } from '../homework/current-user'
import { VerifiedSession } from '../invitations/access'
import { destination, titles } from './events'

@Controller('notifications')
@UseGuards(VerifiedSession)
export class InboxController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(@CurrentUser() user: AuthUser) {
    const rows = await this.db.notificationDelivery.findMany({
      where: { recipientId: user.id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 50,
      select: { id: true, kind: true, createdAt: true },
    })
    return rows.map(({ id, kind, createdAt }) => ({ id, createdAt, title: titles[kind], section: destination(kind) }))
  }
}
