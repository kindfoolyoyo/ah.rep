import { Controller, Get, Header, NotFoundException, Param, UseGuards } from '@nestjs/common'
import { DatabaseService } from './database/database.service'
import { CurrentUser, type AuthUser } from './homework/current-user'
import { VerifiedSession } from './invitations/access'

@Controller('board-access')
@UseGuards(VerifiedSession)
export class BoardController {
  constructor(private readonly db: DatabaseService) {}

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  async access(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    if (process.env.WHITEBOARD_ENABLED !== '1') return { enabled: false }
    const tutor = user.role === 'TUTOR'
    const lesson = await this.db.lesson.findFirst({
      where: {
        id, status: { not: 'CANCELLED' },
        tutorStudent: { status: 'ACTIVE', ...(tutor ? { tutorId: user.id } : { studentId: user.id }) },
      },
      select: { id: true, status: true },
    })
    if (!lesson) throw new NotFoundException()
    return {
      enabled: true, live: lesson.status === 'PLANNED', board_id: lesson.id, user_id: user.id,
      role: tutor ? 'teacher' : 'student', name: tutor ? 'Репетитор' : 'Ученик',
    }
  }
}
