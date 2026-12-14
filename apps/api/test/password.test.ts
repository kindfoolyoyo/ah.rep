import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hashPassword, matchesPassword, validPassword } from '../src/auth/password.ts'

test('password verification uses independent salts and rejects absent credentials', async () => {
  const pw = 'Розовый хамелеон 123'
  const hash = await hashPassword(pw)
  assert.notEqual(hash, await hashPassword(pw))
  assert.equal(await matchesPassword(pw, hash), true)
  assert.equal(await matchesPassword(pw + ' ', hash), false)
  assert.equal(await matchesPassword(pw, '!'), false)
  assert.equal(await matchesPassword(pw, undefined), false)
})

test('password length is bounded and counts Unicode characters', () => {
  for (const bad of [null, 12, ' ', ' '.repeat(16), '🦎'.repeat(6), 'a'.repeat(257)]) {
    assert.equal(validPassword(bad), false)
  }
  assert.equal(validPassword('a'.repeat(12)), true)
})
