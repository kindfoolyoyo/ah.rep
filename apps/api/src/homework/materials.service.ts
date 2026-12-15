import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { DatabaseService } from '../database/database.service'
import { FilesService } from './files.service'
import { parseMaterial } from './homework.rules'

export const fileView = { select: { file: { select: { id: true, originalName: true, mediaType: true, sizeBytes: true } } }, orderBy: { position: 'asc' as const } }

type MaterialRow = {
  id: string; title: string; subject: string; body: string | null; publishedAt: Date | null; createdAt: Date
  files: { file: { id: string; originalName: string; mediaType: string; sizeBytes: number } }[]
}

export function materialView(m: MaterialRow) {
  return {
    id: m.id, title: m.title, subject: m.subject, body: m.body,
    locked: m.publishedAt !== null, createdAt: m.createdAt,
    files: m.files.map(({ file }) => ({ id: file.id, name: file.originalName, mediaType: file.mediaType, sizeBytes: file.sizeBytes })),
  }
}

/** Библиотека репетитора: раздел «Материалы к ДЗ». */
@Injectable()
export class MaterialsService {
  constructor(private readonly db: DatabaseService, private readonly files: FilesService) {}

  async list(tutorId: string, subject?: string) {
    const rows = await this.db.material.findMany({
      where: { ownerTutorId: tutorId, archivedAt: null, ...(subject ? { subject } : {}) },
      include: { files: fileView },
      orderBy: { createdAt: 'desc' },
      take: 200,
    })
    return rows.map(materialView)
  }

  async create(tutorId: string, raw: Record<string, unknown>) {
    const parsed = parseMaterial(raw)
    if ('errors' in parsed) throw new BadRequestException({ errors: parsed.errors })
    const { fileIds, ...data } = parsed.value
    await this.files.assertAttachable(tutorId, fileIds)
    const row = await this.db.material.create({
      data: { ...data, ownerTutorId: tutorId, files: { create: fileIds.map((fileId, position) => ({ fileId, position })) } },
      include: { files: fileView },
    })
    return materialView(row)
  }

  /** Материал, уже выданный в ДЗ, не меняется — иначе изменятся старые задания у учеников (§5). */
  async update(tutorId: string, id: string, raw: Record<string, unknown>) {
    const existing = await this.own(tutorId, id)
    if (existing.publishedAt) throw new ConflictException('Материал уже опубликован. Сделайте копию и редактируйте её.')
    const parsed = parseMaterial(raw)
    if ('errors' in parsed) throw new BadRequestException({ errors: parsed.errors })
    const { fileIds, ...data } = parsed.value
    await this.files.assertAttachable(tutorId, fileIds)
    const row = await this.db.$transaction(async tx => {
      const fresh = await tx.material.updateMany({ where: { id, publishedAt: null }, data })
      if (fresh.count === 0) throw new ConflictException('Материал уже опубликован. Сделайте копию и редактируйте её.')
      if (existing.title !== data.title || existing.subject !== data.subject || existing.body !== data.body) {
        await tx.aiRequest.updateMany({ where: { tutorId, materialId: id, edited: false }, data: { edited: true } })
      }
      await tx.materialFile.deleteMany({ where: { materialId: id } })
      await tx.materialFile.createMany({ data: fileIds.map((fileId, position) => ({ materialId: id, fileId, position })) })
      return tx.material.findUniqueOrThrow({ where: { id }, include: { files: fileView } })
    })
    return materialView(row)
  }

  async copy(tutorId: string, id: string) {
    const source = await this.own(tutorId, id)
    const files = await this.db.materialFile.findMany({ where: { materialId: id }, orderBy: { position: 'asc' } })
    const row = await this.db.material.create({
      data: {
        ownerTutorId: tutorId, title: `${source.title} (копия)`.slice(0, 120), subject: source.subject, body: source.body,
        files: { create: files.map(({ fileId, position }) => ({ fileId, position })) },
      },
      include: { files: fileView },
    })
    return materialView(row)
  }

  /** «Удаление» прячет материал из библиотеки; в уже выданных ДЗ он остаётся. */
  async archive(tutorId: string, id: string) {
    await this.own(tutorId, id)
    await this.db.material.update({ where: { id }, data: { archivedAt: new Date() } })
  }

  private async own(tutorId: string, id: string) {
    const material = await this.db.material.findFirst({ where: { id, ownerTutorId: tutorId, archivedAt: null } })
    if (!material) throw new NotFoundException()
    return material
  }
}
