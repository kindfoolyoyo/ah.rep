import { BadRequestException, Injectable, NotFoundException, PayloadTooLargeException } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { DatabaseService } from '../database/database.service'
import type { AuthUser } from './current-user'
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
  constructor(private readonly db: DatabaseService, private readonly storage: FileStorage) {}

  async upload(user: AuthUser, blob: UploadedBlob | undefined) {
    if (!blob) throw new BadRequestException({ errors: [{ field: 'file', message: 'Выберите файл.' }] })
    const originalName = decodeName(blob.originalname)
    const check = checkUpload({ originalName, sizeBytes: blob.size, head: blob.buffer.subarray(0, 8) })
    if (!check.ok) throw new BadRequestException({ errors: [{ field: 'file', message: check.message }] })

    const used = await this.db.file.aggregate({ where: { ownerId: user.id, status: 'READY' }, _sum: { sizeBytes: true } })
    if ((used._sum.sizeBytes ?? 0) + blob.size > QUOTA_BYTES[user.role]) throw new PayloadTooLargeException('Место для файлов закончилось.')

    const id = randomUUID()
    const storageKey = `${user.id}/${id}`
    const record = await this.db.file.create({
      data: { id, ownerId: user.id, storageKey, originalName: check.safeName, mediaType: check.mediaType, sizeBytes: blob.size },
    })
    try {
      await this.storage.put(storageKey, blob.buffer)
    } catch (error) {
      await this.db.file.update({ where: { id }, data: { status: 'REJECTED' } })
      throw error
    }
    // Здесь же позже встанет антивирусная проверка (фоновая задача) — до неё файл оставался бы PENDING.
    await this.db.file.update({ where: { id }, data: { status: 'READY' } })
    return { id: record.id, name: record.originalName, mediaType: record.mediaType, sizeBytes: record.sizeBytes }
  }

  /**
   * Скачать можно свой файл, файл материала из ДЗ, выданного этому ученику,
   * или файл сдачи, если ты её автор или репетитор этого ДЗ. Знание id доступа не даёт.
   */
  async openForDownload(user: AuthUser, fileId: string) {
    const file = await this.db.file.findFirst({
      where: {
        id: fileId,
        status: 'READY',
        OR: [
          { ownerId: user.id },
          { materials: { some: { material: { homeworks: { some: { homework: { recipients: { some: { tutorStudent: { studentId: user.id } } } } } } } } } },
          { submissions: { some: { submission: { recipient: { OR: [{ tutorStudent: { studentId: user.id } }, { homework: { tutorId: user.id } }] } } } } },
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
