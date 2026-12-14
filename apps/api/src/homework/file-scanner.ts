import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common'
import { createConnection } from 'node:net'

/** ClamD INSTREAM. Only a complete, explicit clean verdict permits publication. */
@Injectable()
export class FileScanner {
  async scan(data: Buffer): Promise<void> {
    const verdict = await new Promise<string>((resolve, reject) => {
      const socket = createConnection({ host: '127.0.0.1', port: Number(process.env.CLAMD_PORT ?? 3310) })
      const timer = setTimeout(() => socket.destroy(new Error('Scan timeout')), 30_000)
      let reply = ''
      socket.on('error', reject)
      socket.on('close', () => {
        clearTimeout(timer)
        if (!reply.endsWith('\0')) reject(new Error('Incomplete scan'))
      })
      socket.on('data', chunk => {
        reply += chunk.toString('ascii')
        if (reply.length > 1024) return socket.destroy(new Error('Invalid verdict'))
        if (reply.includes('\0')) {
          socket.destroy()
          resolve(reply)
        }
      })
      socket.once('connect', () => {
        const length = Buffer.alloc(4)
        length.writeUInt32BE(data.length)
        socket.write('zINSTREAM\0')
        socket.write(length)
        socket.write(data)
        socket.write(Buffer.alloc(4))
      })
    }).catch(() => '')
    if (verdict.endsWith(' FOUND\0')) throw new BadRequestException('Файл отклонён антивирусом.')
    if (verdict !== 'stream: OK\0') throw new ServiceUnavailableException('Не удалось проверить файл. Повторите загрузку или отправьте текст.')
  }
}
