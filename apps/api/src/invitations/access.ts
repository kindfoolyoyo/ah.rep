import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common'
import { createHash, randomBytes } from 'node:crypto'
import type { Request } from 'express'
import { DatabaseService } from '../database/database.service'
import type { AuthUser } from '../homework/current-user'

export const secret = () => randomBytes(32).toString('base64url')
export const digest = (token: string) => createHash('sha256').update(token).digest('hex')
export const cookieName = 'rep_session'
export function sessionHash(req: Request) {
  const match = req.headers.cookie?.match(/(?:^|;\s*)rep_session=([\w-]{43})(?:;|$)/)
  return match && digest(match[1])
}

@Injectable()
export class SameOrigin implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Request>()
    if (req.method !== 'GET' && (!process.env.WEB_ORIGIN || req.headers.origin !== process.env.WEB_ORIGIN || req.headers['x-rep'] !== '1')) {
      throw new ForbiddenException('Недопустимый источник запроса.')
    }
    return true
  }
}

@Injectable()
export class VerifiedSession implements CanActivate {
  constructor(private readonly db: DatabaseService) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>()
    const hash = sessionHash(req)
    const session = hash && await this.db.session.findUnique({
      where: { tokenHash: hash },
      select: { expiresAt: true, user: { select: { id: true, role: true, emailVerifiedAt: true } } },
    })
    if (!session || session.expiresAt <= new Date()) throw new UnauthorizedException('Войдите в аккаунт.')
    if (!session.user.emailVerifiedAt) throw new ForbiddenException('Подтвердите адрес почты.')
    req.user = session.user
    return true
  }
}
