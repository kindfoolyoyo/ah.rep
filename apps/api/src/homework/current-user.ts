import { ForbiddenException, UnauthorizedException, createParamDecorator } from '@nestjs/common'
import type { CanActivate, ExecutionContext } from '@nestjs/common'

/**
 * Пользователь текущей сессии. Его кладёт в request.user guard модуля Auth (сессия в HttpOnly cookie, §6).
 * Пока Auth нет, модуль ДЗ ничего не знает о том, как именно проверяется сессия.
 */
export type AuthUser = { id: string; role: 'TUTOR' | 'STUDENT' }

function requireUser(context: ExecutionContext): AuthUser {
  const user = context.switchToHttp().getRequest<{ user?: AuthUser }>().user
  if (!user) throw new UnauthorizedException()
  return user
}

export const CurrentUser = createParamDecorator((_: unknown, context: ExecutionContext) => requireUser(context))

// Run before Multer allocates a buffer for the multipart body.
export class RequireSession implements CanActivate {
  canActivate(context: ExecutionContext) {
    requireUser(context)
    return true
  }
}

export function assertTutor(user: AuthUser): void {
  if (user.role !== 'TUTOR') throw new ForbiddenException('Доступно только репетитору.')
}

export function assertStudent(user: AuthUser): void {
  if (user.role !== 'STUDENT') throw new ForbiddenException('Доступно только ученику.')
}
