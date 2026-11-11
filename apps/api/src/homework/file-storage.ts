import { Injectable } from '@nestjs/common'
import { createReadStream } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import type { Readable } from 'node:stream'

/**
 * Хранилище байтов файлов. Модуль ДЗ работает только через этот интерфейс,
 * поэтому переход на закрытое S3-хранилище (§7) — это новая реализация без изменений сервисов.
 */
export abstract class FileStorage {
  abstract put(key: string, data: Buffer): Promise<void>
  abstract read(key: string): Readable
  abstract remove(key: string): Promise<void>
}

/** Локальный диск — для разработки и первого демо. Папка задаётся FILES_DIR. */
@Injectable()
export class LocalFileStorage extends FileStorage {
  private readonly root = resolve(process.env.FILES_DIR ?? 'var/files')

  private path(key: string): string {
    // ключи генерирует сервер (uuid), но всё равно не даём выйти за пределы папки
    if (!/^[a-z0-9/-]+$/.test(key)) throw new Error('Invalid storage key')
    return join(this.root, key)
  }

  async put(key: string, data: Buffer): Promise<void> {
    const path = this.path(key)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, data, { flag: 'wx' }) // wx: существующий ключ не перезаписывается
  }

  read(key: string): Readable {
    return createReadStream(this.path(key))
  }

  async remove(key: string): Promise<void> {
    await rm(this.path(key), { force: true })
  }
}
