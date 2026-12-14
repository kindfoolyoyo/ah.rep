import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

const version = 'scrypt-v1'
const saltBytes = 16
const keyBytes = 64

export function validPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 256 && [...value].length >= 12 && !!value.trim()
}

function derive(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, keyBytes, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (err, key) => err ? reject(err) : resolve(key))
  })
}

export async function hashPassword(password: string) {
  if (!validPassword(password)) throw new RangeError('Invalid password length')
  const salt = randomBytes(saltBytes)
  const key = await derive(password, salt)
  return [version, salt.toString('hex'), key.toString('hex')].join('$')
}

export async function matchesPassword(password: string, stored?: string) {
  if (!validPassword(password)) return false
  // Accounts created by email code alone have no password. Still perform one derivation.
  const parts = /^scrypt-v1\$([a-f0-9]{32})\$([a-f0-9]{128})$/.exec(stored ?? '')
  const salt = parts ? Buffer.from(parts[1], 'hex') : Buffer.alloc(saltBytes)
  const key = await derive(password, salt)
  return !!parts && timingSafeEqual(key, Buffer.from(parts[2], 'hex'))
}
