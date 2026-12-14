import { BadRequestException, Body, Controller, HttpException, Post, Req, Res, ServiceUnavailableException, UseGuards } from '@nestjs/common'
import { randomInt } from 'node:crypto'
import type { Request, Response } from 'express'
import { DatabaseService } from '../database/database.service'
import { cookieName, digest, SameOrigin, secret, sessionHash } from './access'

const lifetime = 10 * 60_000
const sessionAge = 7 * 86400000
type Challenge = { hash: string; expires: number; attempts: number }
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

  private limit(key: string, maximum: number) {
    const now = Date.now()
    const recent = (this.requests.get(key) ?? []).filter(time => time > now - lifetime)
    if (recent.length >= maximum) throw new HttpException('Слишком много запросов. Попробуйте через 10 минут.', 429)
    this.requests.set(key, [...recent, now])
  }

  @Post('code')
  async send(@Body('email') raw: unknown, @Req() req: Request) {
    const email = address(raw)
    const now = Date.now()
    for (const [key, times] of this.requests) if (times[times.length - 1] <= now - lifetime) this.requests.delete(key)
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
          ? { From: { Address: 'rep@example.test' }, To: [{ Address: email }], Subject: subject, Text: text }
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
    this.codes.delete(email)
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : ''
    const role = body.role === 'TUTOR' ? 'TUTOR' : 'STUDENT'
    const token = secret()
    await this.db.$transaction(async tx => {
      const user = await tx.user.upsert({
        where: { email },
        create: { email, role, displayName: name || (role === 'TUTOR' ? 'Репетитор' : 'Ученик'), passwordHash: '!', emailVerifiedAt: new Date() },
        update: { emailVerifiedAt: new Date() },
      })
      await tx.session.deleteMany({ where: { userId: user.id, expiresAt: { lte: new Date() } } })
      await tx.session.create({ data: { userId: user.id, tokenHash: digest(token), expiresAt: new Date(Date.now() + sessionAge) } })
    })
    res.cookie(cookieName, token, {
      httpOnly: true, secure: process.env.NODE_ENV === 'production' || process.env.WEB_ORIGIN?.startsWith('https:'),
      sameSite: 'lax', path: '/api', maxAge: sessionAge,
    })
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
