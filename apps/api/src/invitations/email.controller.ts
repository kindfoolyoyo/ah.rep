import { hashPassword, matchesPassword, validPassword } from '../auth/password'
import { CurrentUser, type AuthUser } from '../homework/current-user'
import { BadRequestException, Body, Controller, Get, Header, UnauthorizedException, HttpException, Post, Req, Res, ServiceUnavailableException, UseGuards } from '@nestjs/common'
import { randomInt } from 'node:crypto'
import type { Request, Response } from 'express'
import { DatabaseService } from '../database/database.service'
import { cookieName, digest, SameOrigin, VerifiedSession, secret, sessionHash } from './access'

const lifetime = 10 * 60_000
const sessionAge = 7 * 86400000
type Challenge = { hash: string; expires: number; attempts: number; verifying?: boolean }
function address(value: unknown) {
  if (typeof value !== 'string' || value.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value.trim())) {
    throw new BadRequestException('Проверьте адрес почты.')
  }
  return value.trim().toLowerCase()
}

// Single-instance email verification for invitations. Restarting invalidates outstanding codes.
@Controller('auth')
@UseGuards(SameOrigin)
export class EmailController {
  constructor(private readonly db: DatabaseService) {}
  private readonly codes = new Map<string, Challenge>()
  private readonly requests = new Map<string, number[]>()

  private activeHashes = 0

  private async compute<T>(work: () => Promise<T>) {
    if (this.activeHashes >= 3) throw new ServiceUnavailableException('Повторите через несколько секунд.')
    this.activeHashes++
    try { return await work() } finally { this.activeHashes-- }
  }

  private limit(key: string, maximum: number) {
    const now = Date.now()
    for (const [k, times] of this.requests) {
      if (times[times.length - 1] <= now - lifetime) this.requests.delete(k)
    }
    const recent = (this.requests.get(key) ?? []).filter(time => time > now - lifetime)
    if (recent.length >= maximum) throw new HttpException('Слишком много запросов. Попробуйте через 10 минут.', 429)
    this.requests.set(key, [...recent, now])
  }

  private setCookie(res: Response, token: string) {
    res.cookie(cookieName, token, {
      httpOnly: true, secure: process.env.NODE_ENV === 'production' || process.env.WEB_ORIGIN?.startsWith('https:'),
      sameSite: 'lax', path: '/api', maxAge: sessionAge,
    })
  }

  @Post('login')
  async login(@Body() body: Record<string, unknown>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const email = address(body?.email)
    this.limit('login-ip:' + req.ip, 30)
    this.limit('login-email:' + email, 8)
    const password = body.password
    const denied = () => new UnauthorizedException('Проверьте почту и пароль или войдите по коду.')
    if (!validPassword(password)) throw denied()
    const user = await this.db.user.findUnique({
      where: { email }, select: { id: true, passwordHash: true, emailVerifiedAt: true },
    })
    const ok = await this.compute(() => matchesPassword(password, user?.passwordHash))
    if (!ok || !user?.emailVerifiedAt) throw denied()
    const token = secret()
    await this.db.$transaction(async tx => {
      // Serialize against a password reset; never issue a session for a stale hash.
      const rows = await tx.$queryRaw<{ passwordHash: string }[]>`SELECT "passwordHash" FROM "User" WHERE id = ${user.id} AND "emailVerifiedAt" IS NOT NULL FOR UPDATE`
      if (rows[0]?.passwordHash !== user.passwordHash) throw denied()
      await tx.session.deleteMany({ where: { userId: user.id, expiresAt: { lte: new Date() } } })
      await tx.session.create({ data: { userId: user.id, tokenHash: digest(token), expiresAt: new Date(Date.now() + sessionAge) } })
    })
    this.setCookie(res, token)
    return { verified: true }
  }

  @Get('me')
  @UseGuards(VerifiedSession)
  @Header('Cache-Control', 'no-store')
  async me(@CurrentUser() user: AuthUser) {
    return this.db.user.findUniqueOrThrow({
      where: { id: user.id }, select: { id: true, displayName: true, email: true, role: true, timezone: true },
    })
  }

  @Post('code')
  async send(@Body('email') raw: unknown, @Req() req: Request) {
    const email = address(raw)
    const now = Date.now()
    for (const [key, challenge] of this.codes) if (challenge.expires <= now) this.codes.delete(key)
    this.limit('ip:' + req.ip, 30)
    this.limit('email:' + email, 3)
    const code = String(randomInt(10000000, 100000000))
    const challenge = { hash: digest(code), expires: now + lifetime, attempts: 5 }
    const local = process.env.NODE_ENV !== 'production' && process.env.LOCAL_MAILPIT === '1'
    if (!local && (!process.env.RESEND_API_KEY || !process.env.MAIL_FROM)) {
      throw new ServiceUnavailableException('Отправка писем не настроена.')
    }
    const subject = 'Код входа в REP'
    const text = `Код входа: ${code}. Он действует 10 минут. Никому его не сообщайте.`
    this.codes.set(email, challenge)
    try {
      const result = await fetch(local ? 'http://127.0.0.1:8025/api/v1/send' : 'https://api.resend.com/emails', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { 'Content-Type': 'application/json', ...local ? {} : { Authorization: 'Bearer ' + process.env.RESEND_API_KEY } },
        body: JSON.stringify(local
          ? { From: { Email: 'rep@example.test' }, To: [{ Email: email }], Subject: subject, Text: text }
          : { from: process.env.MAIL_FROM, to: [email], subject, text }),
      })
      if (!result.ok) throw new Error()
    } catch {
      if (this.codes.get(email) === challenge) this.codes.delete(email)
      throw new ServiceUnavailableException('Письмо не отправлено. Повторите позже.')
    }
    return { sent: true }
  }

  @Post('verify')
  async verify(@Body() body: Record<string, unknown>, @Res({ passthrough: true }) res: Response) {
    const email = address(body?.email)
    const challenge = this.codes.get(email)
    if (!challenge || challenge.expires <= Date.now() || challenge.attempts <= 0 ||
        typeof body.code !== 'string' || digest(body.code) !== challenge.hash) {
      if (challenge) challenge.attempts--
      throw new BadRequestException('Код неверный или устарел. Запросите новый код.')
    }
    const password = body.password
    if (password !== undefined && !validPassword(password)) {
      throw new BadRequestException('Пароль должен содержать от 12 до 256 символов.')
    }
    if (challenge.verifying) throw new HttpException('Подтверждение уже выполняется.', 409)
    const token = secret()
    // Reserve this exact challenge until the transaction commits. A busy hash
    // worker must not consume a valid code or restore an older, replaced code.
    challenge.verifying = true
    try {
      const passwordHash = typeof password === 'string' ? await this.compute(() => hashPassword(password)) : undefined
      if (this.codes.get(email) !== challenge || challenge.expires <= Date.now()) {
        throw new BadRequestException('Запросите новый код.')
      }
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : ''
      const role = body.role === 'TUTOR' ? 'TUTOR' : 'STUDENT'
      await this.db.$transaction(async tx => {
        const user = await tx.user.upsert({
          where: { email },
          create: { email, role, displayName: name || (role === 'TUTOR' ? 'Репетитор' : 'Ученик'), passwordHash: passwordHash ?? '!', emailVerifiedAt: new Date() },
          update: { emailVerifiedAt: new Date(), ...(passwordHash ? { passwordHash } : {}) },
        })
        await tx.session.deleteMany({
          where: { userId: user.id, ...(passwordHash ? {} : { expiresAt: { lte: new Date() } }) },
        })
        await tx.session.create({ data: { userId: user.id, tokenHash: digest(token), expiresAt: new Date(Date.now() + sessionAge) } })
      })
      if (this.codes.get(email) === challenge) this.codes.delete(email)
    } finally {
      challenge.verifying = false
    }
    this.setCookie(res, token)
    return { verified: true }
  }

  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const hash = sessionHash(req)
    if (hash) await this.db.session.deleteMany({ where: { tokenHash: hash } })
    res.clearCookie(cookieName, { path: '/api' })
    return { loggedOut: true }
  }
}
