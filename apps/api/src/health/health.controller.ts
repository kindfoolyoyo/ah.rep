import { Controller, Get, Header, ServiceUnavailableException } from '@nestjs/common'
import { DatabaseService } from '../database/database.service'

@Controller('health')
export class HealthController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async check() {
    try {
      await this.db.$queryRaw`SELECT 1`
      return { status: 'ok', database: 'up' }
    } catch {
      throw new ServiceUnavailableException({ status: 'error', database: 'down' })
    }
  }
}
