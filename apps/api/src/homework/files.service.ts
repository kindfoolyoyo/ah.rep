import { BadRequestException, Injectable, NotFoundException, PayloadTooLargeException } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { DatabaseService } from '../database/database.service'
import type { AuthUser } from './current-user'
import { FileScanner } from './file-scanner'
import { FileStorage } from './file-storage'
import { checkUpload } from './homework.rules'

/** Квоты пилота (§7): репетитор — 1 ГБ, ученик — 200 МБ, чтобы попытки не съели место. */
const QUOTA_BYTES = { TUTOR: 1024 * 1024 * 1024, STUDENT: 200 * 1024 * 1024 } as const

/** multer (busboy) отдаёт UTF-8 имя, прочитанное как latin1. Перекодируем, только если результат корректен. */
function decodeName(name: string): string {
  if (!/[\u0080-\u00ff]/.test(name) || /[^\u0000-\u00ff]/.test(name)) return name
  const decoded = Buffer.from(name, 'latin1').toString('utf8')
  return decoded.includes('\ufffd') ? name : decoded
}

export type UploadedBlob = { originalname: string; size: number; buffer: Buffer }

@Injectable()
export class FilesService {
  constructor(private readonly db: DatabaseService, private readonly storage: FileStorage, private readonly scanner: FileScanner) {}

  async upload(user: AuthUser, blob: UploadedBlob | undefined) {
    if (!blob) throw new BadRequestException({ errors: [{ field: 'file', message: 'Выберите файл.' }] })
    const originalName = decodeName(blob.originalname)
    const check = checkUpload({ originalName, sizeBytes: blob.buffer.length, head: blob.buffer.subarray(0, 8) })
    if (!check.ok) throw new BadRequestException({ errors: [{ field: 'file', message: check.message }] })

    // A process crash can leave a reservation behind. Expire it on the next upload.
    const expired = await this.db.file.updateManyAndReturn({
      where: { ownerId: user.id, status: 'PENDING', createdAt: { lt: new Date(Date.now() - 15 * 60_000) } },
      data: { status: 'REJECTED' },
      select: { storageKey: true },
    })
    for (const file of expired) await this.storage.remove(file.storageKey)

    const id = randomUUID()
    const storageKey = `${user.id}/${id}`
    const sizeBytes = blob.buffer.length
    const record = await this.db.$transaction(async tx => {
      // Serialize reservations for one owner, never hold the lock during scanning or disk I/O.
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id} FOR UPDATE`
      const used = await tx.file.aggregate({
        where: { ownerId: user.id, status: { in: ['PENDING', 'READY'] } }, _sum: { sizeBytes: true },
      })
      if ((used._sum.sizeBytes ?? 0) + sizeBytes > QUOTA_BYTES[user.role]) {
        throw new PayloadTooLargeException('Место для файлов закончилось.')
      }
      return tx.file.create({
        data: { id, ownerId: user.id, storageKey, originalName: check.safeName, mediaType: check.mediaType, sizeBytes },
      })
    })
    try {
      await this.scanner.scan(blob.buffer)
      await this.storage.put(storageKey, blob.buffer, check.mediaType)
      await this.db.file.update({ where: { id, status: 'PENDING' }, data: { status: 'READY' } })
    } catch (error) {
      // Do not delete a READY object if the database acknowledged the write after a timeout.
      const rejected = await this.db.file.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'REJECTED' } })
      if (rejected.count) await this.storage.remove(storageKey)
      throw error
    }
    return { id: record.id, name: record.originalName, mediaType: record.mediaType, sizeBytes: record.sizeBytes }
  }

  /**
   * Скачать можно свой файл, файл материала урока или ДЗ, выданного этому ученику,
   * или файл сдачи, если ты её автор или репетитор этого ДЗ. Знание id доступа не даёт.
   */
  async openForDownload(user: AuthUser, fileId: string) {
    const activeStudent = { studentId: user.id, status: 'ACTIVE' as const }
    const file = await this.db.file.findFirst({
      where: {
        id: fileId,
        status: 'READY',
        OR: [
          { ownerId: user.id },
          { materials: { some: { material: {
            publishedAt: { not: null },
            OR: [
              { lessons: { some: { lesson: { tutorStudent: activeStudent } } } },
              { homeworks: { some: { homework: { recipients: { some: { tutorStudent: activeStudent } } } } } },
            ],
          } } } },
          { submissions: { some: { submission: { recipient: {
            tutorStudent: { status: 'ACTIVE' },
            OR: [{ tutorStudent: activeStudent }, { homework: { tutorId: user.id } }],
          } } } } },
        ],
      },
    })
    if (!file) throw new NotFoundException()
    return { file, stream: this.storage.read(file.storageKey) }
  }

  /** Файлы, которые пользователь может приложить: только свои и только прошедшие проверку. */
  async assertAttachable(ownerId: string, fileIds: string[]) {
    if (fileIds.length === 0) return
    const count = await this.db.file.count({ where: { id: { in: fileIds }, ownerId, status: 'READY' } })
    if (count !== fileIds.length) throw new BadRequestException({ errors: [{ field: 'fileIds', message: 'Один из файлов не найден или ещё не загрузился.' }] })
  }
}
