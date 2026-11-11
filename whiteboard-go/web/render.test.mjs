import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { renderElements } from './render.mjs'

test('live pointer coordinates match the completed stroke at every displayed canvas size', async () => {
  const html = readFileSync(new URL('./board.html', import.meta.url), 'utf8')
  const source = html.match(/function toPixel\(p\)\s*\{[\s\S]*?\n  \}/)?.[0]
  assert.ok(source)
  const point = { x: .5, y: .4 }
  for (const width of [235, 800, 1200, 1600]) {
    const canvas = { width: 1200, height: 800 }
    const live = runInNewContext(`(${source})`, { canvas, rect: () => ({ width, height: width * 2 / 3 }), dpr: 1200 / width })(point)
    let rendered
    const ctx = { save() {}, restore() {}, clearRect() {}, beginPath() {}, lineTo() {}, stroke() {}, fillRect() {}, moveTo(x, y) { rendered = [x, y] } }
    await renderElements({ ...canvas, getContext: () => ctx }, [{ type: 'stroke', tool: 'pen', color: '#111827', width: 5, points: [point] }])
    assert.deepEqual([live.x, live.y], rendered, `stroke jumps after pointerup at display width ${width}`)
  }
})

test('images finish loading before ordered strokes and erasers are rendered', async () => {
  const calls = []
  const ctx = {
    save() {}, restore() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, fillRect() {},
    drawImage(image) { calls.push(image) }, fillText(text) { calls.push(text) },
    stroke() { calls.push(this.globalCompositeOperation) },
  }
  const canvas = { width: 1200, height: 800, getContext: () => ctx }
  const elements = [{ type: 'image', id: 'photo', src: 'photo', x: 0, y: 0, w: .5, h: .5 }, { type: 'text', text: 'Первая\nВторая', x: .1, y: .1, font_size: 20 }, { type: 'stroke', tool: 'pen', color: '#000000', width: 5, points: [{ x: .1, y: .1 }] }, { type: 'stroke', tool: 'eraser', width: 10, points: [{ x: .2, y: .2 }] }]
  await renderElements(canvas, elements, async src => { await Promise.resolve(); return src })
  assert.deepEqual(calls, ['photo', 'Первая', 'Вторая', 'source-over', 'destination-out'])
  await assert.rejects(renderElements(canvas, elements, async () => { throw new Error('broken image') }), /broken image/)
})
