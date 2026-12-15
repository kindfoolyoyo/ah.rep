import type { NotificationKind, Prisma } from '@prisma/client'

export const titles: Record<NotificationKind, string> = {
  SCHEDULED: 'Назначено занятие',
  RESCHEDULED: 'Расписание занятия изменилось',
  CANCELLED: 'Занятие отменено',
  ASSIGNED: 'Новое домашнее задание',
  SUBMITTED: 'Ученик отправил ответ',
  REVIEWED: 'Репетитор проверил ответ',
}

export function destination(kind: NotificationKind) {
  return ['SCHEDULED', 'RESCHEDULED', 'CANCELLED'].includes(kind) ? 'lessons' : 'homework'
}

// One inbox entry and one durable delivery job share a unique key.
export function enqueue(tx: Prisma.TransactionClient, recipients: string[], kind: NotificationKind, event: string) {
  return tx.notificationDelivery.createMany({
    data: recipients.map(recipientId => ({ recipientId, kind, eventKey: kind + ':' + event })),
    skipDuplicates: true,
  })
}
