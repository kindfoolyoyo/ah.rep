import { SameOrigin, VerifiedSession } from '../invitations/access'
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import type { Response } from 'express'
import { CurrentUser, RequireSession, assertStudent, assertTutor } from './current-user'
import type { AuthUser } from './current-user'
import { FilesService } from './files.service'
import type { UploadedBlob } from './files.service'
import { LIMITS } from './homework.rules'
import { HomeworkService } from './homework.service'
import { MaterialsService } from './materials.service'

const id = new ParseUUIDPipe({ version: '4' })

/** Загрузка и скачивание файлов материалов и ответов. */
@Controller('files')
@UseGuards(VerifiedSession, SameOrigin)
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Post()
  @UseGuards(RequireSession)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: LIMITS.fileBytes + 1, files: 1, fields: 0, parts: 2 } }))
  upload(@CurrentUser() user: AuthUser, @UploadedFile() file: UploadedBlob | undefined) {
    return this.files.upload(user, file)
  }

  @Get(':id/download')
  async download(@CurrentUser() user: AuthUser, @Param('id', id) fileId: string, @Res() res: Response) {
    const { file, stream } = await this.files.openForDownload(user, fileId)
    res.set({
      'Content-Type': file.mediaType,
      'Content-Length': String(file.sizeBytes),
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.originalName)}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    })
    stream.on('error', () => res.destroy())
    stream.pipe(res)
  }
}

/** Репетитор: библиотека «Материалы к ДЗ». */
@Controller('materials')
@UseGuards(VerifiedSession, SameOrigin)
export class MaterialsController {
  constructor(private readonly materials: MaterialsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('subject') subject?: string) {
    assertTutor(user)
    return this.materials.list(user.id, subject)
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    assertTutor(user)
    return this.materials.create(user.id, body ?? {})
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id', id) materialId: string, @Body() body: Record<string, unknown>) {
    assertTutor(user)
    return this.materials.update(user.id, materialId, body ?? {})
  }

  @Post(':id/copy')
  copy(@CurrentUser() user: AuthUser, @Param('id', id) materialId: string) {
    assertTutor(user)
    return this.materials.copy(user.id, materialId)
  }

  @Delete(':id')
  @HttpCode(204)
  archive(@CurrentUser() user: AuthUser, @Param('id', id) materialId: string) {
    assertTutor(user)
    return this.materials.archive(user.id, materialId)
  }
}

/** Репетитор: рассылка ДЗ и проверка. */
@Controller('tutor')
@UseGuards(VerifiedSession, SameOrigin)
export class TutorHomeworkController {
  constructor(private readonly homework: HomeworkService) {}

  @Get('students')
  students(@CurrentUser() user: AuthUser) {
    assertTutor(user)
    return this.homework.students(user.id)
  }

  @Get('homework')
  list(@CurrentUser() user: AuthUser) {
    assertTutor(user)
    return this.homework.tutorList(user.id)
  }

  @Post('homework')
  create(@CurrentUser() user: AuthUser, @Body() body: Record<string, unknown>) {
    assertTutor(user)
    return this.homework.create(user.id, body ?? {})
  }

  @Get('homework/:id')
  detail(@CurrentUser() user: AuthUser, @Param('id', id) homeworkId: string) {
    assertTutor(user)
    return this.homework.tutorDetail(user.id, homeworkId)
  }

  @Post('submissions/:id/feedback')
  @HttpCode(200)
  review(@CurrentUser() user: AuthUser, @Param('id', id) submissionId: string, @Body() body: Record<string, unknown>) {
    assertTutor(user)
    return this.homework.review(user.id, submissionId, body ?? {})
  }
}

/** Ученик: раздел «ДЗ». :id — это ДЗ конкретного ученика (HomeworkRecipient). */
@Controller('student/homework')
@UseGuards(VerifiedSession, SameOrigin)
export class StudentHomeworkController {
  constructor(private readonly homework: HomeworkService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    assertStudent(user)
    return this.homework.studentList(user.id)
  }

  @Get(':id')
  detail(@CurrentUser() user: AuthUser, @Param('id', id) recipientId: string) {
    assertStudent(user)
    return this.homework.studentDetail(user.id, recipientId)
  }

  @Post(':id/submissions')
  submit(@CurrentUser() user: AuthUser, @Param('id', id) recipientId: string, @Body() body: Record<string, unknown>) {
    assertStudent(user)
    return this.homework.submit(user.id, recipientId, body ?? {})
  }
}
