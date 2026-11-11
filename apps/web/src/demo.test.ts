import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkAnswer, readRoute, routes, togglePreference } from './demo.ts'

test('all reference screens have stable URLs; unknown routes return to the landing', () => {
  for (const route of routes) assert.equal(readRoute(`#${route}`), route)
  assert.equal(readRoute(''), '/')
  assert.equal(readRoute('#/missing'), '/')
})

test('multiple preferences can be selected and deselected without changing the previous state', () => {
  const previous = ['Карточки']
  const selected = togglePreference(previous, 'Повторение')
  assert.deepEqual(selected, ['Карточки', 'Повторение'])
  assert.deepEqual(togglePreference(selected, 'Карточки'), ['Повторение'])
  assert.deepEqual(previous, ['Карточки'])
})

test('homework distinguishes the correct past tense from both distractors', () => {
  assert.equal(checkAnswer('went').correct, true)
  assert.equal(checkAnswer('go').correct, false)
  assert.equal(checkAnswer('gone').correct, false)
})
