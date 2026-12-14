import { Module } from '@nestjs/common'
import { DatabaseModule } from './database/database.module'
import { HealthController } from './health/health.controller'
import { HomeworkModule } from './homework/homework.module'

@Module({
  imports: [DatabaseModule, HomeworkModule],
  controllers: [HealthController],
})
export class AppModule {}
