import { NotificationWorker } from './notifications/worker'
import { InboxController } from './notifications/inbox.controller'
import { EmailController } from './invitations/email.controller'
import { InvitesController } from './invitations/invites.controller'
import { Module } from '@nestjs/common'
import { DatabaseModule } from './database/database.module'
import { HealthController } from './health/health.controller'
import { HomeworkModule } from './homework/homework.module'

@Module({
  imports: [DatabaseModule, HomeworkModule],
  providers: [NotificationWorker],
  controllers: [InboxController, HealthController, EmailController, InvitesController],
})
export class AppModule {}
