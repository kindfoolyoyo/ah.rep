import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common'
import { DatabaseService } from '../database/database.service'
import { destination, titles } from './events'
import { sendMail } from './mail'

const retryAfter = [60_000, 300_000, 900_000]
const maxAttempts = retryAfter.length + 1
const leaseMs = 60_000

@Injectable()
export class NotificationWorker implements OnModuleInit, OnModuleDestroy {
  constructor(private readonly db: DatabaseService) {}
  private readonly logger = new Logger(NotificationWorker.name)
  private timer?: NodeJS.Timeout
  private running?: Promise<void>

  onModuleInit() {
    if (process.env.REP_RESTORE_CHECK === '1' || !process.env.WEB_ORIGIN || process.env.NODE_ENV === 'test') return
    this.timer = setInterval(() => {
      if (!this.running) this.running = this.poll()
        .catch(() => this.logger.error('Не удалось обработать очередь уведомлений'))
        .finally(() => { this.running = undefined })
    }, 5000)
    this.timer.unref()
  }

  async onModuleDestroy() {
    clearInterval(this.timer)
    await this.running
  }

  async poll() {
    // Reserving before I/O makes work recoverable without keeping database locks during HTTP.
    const now = new Date()
    await this.db.notificationDelivery.updateMany({
      where: { status: 'PENDING', nextAttemptAt: { lte: now }, attempts: { gte: maxAttempts } },
      data: { status: 'FAILED', lastError: 'LEASE_EXPIRED' },
    })
    const jobs = await this.db.$transaction(async tx => {
      const ids = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "NotificationDelivery"
        WHERE status = 'PENDING' AND "nextAttemptAt" <= ${now} AND attempts < ${maxAttempts}
        ORDER BY "nextAttemptAt", id LIMIT 8 FOR UPDATE SKIP LOCKED`
      if (!ids.length) return []
      return tx.notificationDelivery.updateManyAndReturn({
        where: { id: { in: ids.map(row => row.id) } },
        data: { attempts: { increment: 1 }, nextAttemptAt: new Date(now.getTime() + leaseMs) },
      })
    })
    await Promise.all(jobs.map(async job => {
      const where = { id: job.id, status: 'PENDING' as const, attempts: job.attempts }
      const user = await this.db.user.findUnique({
        where: { id: job.recipientId }, select: { email: true, emailVerifiedAt: true },
      })
      if (!user?.emailVerifiedAt) {
        await this.db.notificationDelivery.updateMany({ where, data: { status: 'FAILED', lastError: 'UNVERIFIED' } })
        return
      }
      try {
        const origin = new URL(process.env.WEB_ORIGIN ?? '')
        if (origin.protocol !== 'https:' && process.env.NODE_ENV === 'production') throw new Error('origin')
        const url = origin.origin + '/#/connections/' + destination(job.kind)
        await sendMail(user.email, titles[job.kind] + ' · REP', titles[job.kind] + '.\n\nОткрыть кабинет REP: ' + url, job.id)
      } catch {
        const exhausted = job.attempts >= maxAttempts
        await this.db.notificationDelivery.updateMany({
          where, data: {
            status: exhausted ? 'FAILED' : 'PENDING', lastError: 'DELIVERY_FAILED',
            nextAttemptAt: new Date(Date.now() + (retryAfter[job.attempts - 1] ?? 0)),
          },
        })
        if (exhausted) this.logger.warn('Доставка уведомления не удалась: ' + job.id)
        return
      }
      await this.db.notificationDelivery.updateMany({ where, data: { status: 'SENT', sentAt: new Date(), lastError: null } })
    }))
  }
}
