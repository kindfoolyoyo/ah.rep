import { LessonsController } from './lessons.controller'
import { Module } from '@nestjs/common'
import { DatabaseModule } from '../database/database.module'
import { FileStorage, LocalFileStorage } from './file-storage'
import { FileScanner } from './file-scanner'
import { FilesService } from './files.service'
import { FilesController, MaterialsController, StudentHomeworkController, TutorHomeworkController } from './homework.controller'
import { HomeworkService } from './homework.service'
import { MaterialsService } from './materials.service'

/**
 * Модуль ДЗ: материалы репетитора → рассылка ДЗ выбранным ученикам → сдача попыток → комментарий.
 * Подключение: добавить HomeworkModule в imports AppModule. Подробности — README.md рядом.
 */
@Module({
  imports: [DatabaseModule],
  controllers: [LessonsController, FilesController, MaterialsController, TutorHomeworkController, StudentHomeworkController],
  providers: [FileScanner, FilesService, MaterialsService, HomeworkService, { provide: FileStorage, useClass: LocalFileStorage }],
})
export class HomeworkModule {}
