const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { chromium } = require('playwright-core')

async function verify() {
  const { cookie, lesson, detail, download, hash } = JSON.parse(readFileSync(process.env.RESTORE_FIXTURE, 'utf8'))
  const origin = 'https://localhost:8443'
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const page = await browser.newPage({ ignoreHTTPSErrors: true })
    const api = async path => {
      const response = await page.request.get(origin + '/api/' + path)
      assert.equal(response.status(), 200)
      return response
    }
    await page.goto(origin + '/#/tutor/home')
    await page.getByRole('heading', { name: 'Вход в REP' }).waitFor({ timeout: 10000 })
    assert.equal((await page.request.get(origin + '/api/' + detail)).status(), 401)
    await page.context().addCookies([{
      name: 'rep_session', value: cookie.split('=')[1], domain: 'localhost', path: '/api', secure: true, httpOnly: true,
    }])
    const room = await (await api('lessons/' + lesson)).json()
    assert.ok(room.id === lesson && room.homeworks.length > 0)
    const work = await (await api(detail)).json()
    assert.ok(work.lesson.id === lesson && work.attempts.length === 2)
    const [second, first] = work.attempts
    assert.ok(first.body === 'Решение' && first.feedback === 'Покажи ход решения')
    assert.ok(second.feedback === 'Теперь верно' && second.grade === '5')
    assert.ok(download === 'files/' + second.files[0].id + '/download')
    assert.ok(createHash('sha256').update(await (await api(download)).body()).digest('hex') === hash)
    await page.goto(origin + '/#/lessons/' + lesson)
    await page.getByRole('heading', { name: 'Алгебра', exact: true }).waitFor({ timeout: 10000 })
    assert.equal(await page.getByRole('button', { name: 'Доска REP' }).count(), 0)
    console.log('HTTPS restore verified: lesson, two reviews, attachment digest and private routes')
  } finally { await browser.close() }
}
verify().catch(e => {
  console.error('Restore verification failed', e.name, e.stack?.split('\n').find(line => line.includes('verify.cjs:')))
  process.exitCode = 1
})
