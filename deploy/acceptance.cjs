const { chromium } = require('playwright-core')
const { readFileSync } = require('node:fs')
const assert = require('node:assert/strict')

const origin = 'https://localhost:8443'
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
const click = (scope, name) => scope.getByRole('button', { name, exact: true }).click()
const visible = (scope, text) => scope.getByText(text, { exact: true }).waitFor()
const endpoint = path => origin + '/api/' + path
const modal = page => page.getByRole('dialog')
let stage = 'initialization'

async function get(page, path) {
  const r = await page.request.get(endpoint(path))
  assert.equal(r.status(), 200)
  return r.json()
}

async function signIn(browser, account, mobile = false) {
  const page = await browser.newPage({
    ignoreHTTPSErrors: true, timezoneId: mobile ? undefined : 'Europe/Moscow',
    ...(mobile ? { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } : {}),
  })
  page.setDefaultTimeout(12000)
  await page.goto(origin)
  await click(page, 'Войти по паролю')
  await page.getByLabel('Электронная почта').fill(account.email)
  await page.getByLabel('Пароль', { exact: true }).fill(account.password)
  await click(page, 'Войти')
  await page.getByRole('navigation', { name: 'Разделы кабинета' }).waitFor()
  return page
}

async function connect(tutor, student, name) {
  await click(tutor, 'Создать ссылку')
  const link = await tutor.getByLabel('Ссылка для ученика').inputValue()
  assert.equal(new URL(link).origin, origin)
  await student.goto(link)
  await click(student, 'Принять приглашение')
  await student.getByRole('heading', { name: 'Мои репетиторы' }).waitFor()
  await visible(student, name)
  await click(tutor, 'Обновить')
  await visible(tutor, 'Лена')
}

async function verifyHistory(student, other, count) {
  const tasks = await get(student, 'student/homework')
  assert.equal(tasks.length, count)
  for (const item of tasks) {
    const path = 'student/homework/' + item.id
    const work = await get(student, path)
    assert.equal(work.attempts.length, 2)
    const [second, first] = work.attempts
    assert.ok(first.feedback === 'Уточни пример' && second.feedback === 'Верно')
    const room = 'lessons/' + work.lesson.id
    const lesson = await get(student, room)
    assert.equal(lesson.status, 'COMPLETED')
    assert.equal(lesson.materials.length, 1)
    const file = 'files/' + first.files[0].id + '/download'
    assert.ok((await (await student.request.get(endpoint(file))).body()).equals(png))
    for (const resource of [room, room + '/materials/' + lesson.materials[0].id, file]) {
      assert.equal((await other.request.get(endpoint(resource))).status(), 404)
    }
    assert.equal((await other.request.get(endpoint(path))).status(), 403)
  }
  assert.equal((await get(other, 'tutor/homework')).length, 0)
}

async function cycle(tutor, student, other, n, session) {
  const subject = 'Тема ' + n
  const material = 'Памятка ' + n
  const title = 'Практика ' + n
  const day = n === 1 ? '03' : '10'
  const card = page => page.locator('.hw-card').filter({ hasText: subject })
  const form = modal(tutor)
  stage = 'library ' + n
  await click(tutor, 'Материалы')
  await click(tutor, 'Материал')
  await form.getByLabel('Название').fill(material)
  await form.getByLabel('Предмет').fill(subject)
  await form.getByLabel('Описание').fill('Материал занятия ' + n)
  await click(form, 'Добавить в библиотеку')
  await tutor.getByRole('heading', { name: material, exact: true }).waitFor()
  assert.equal(await tutor.getByRole('button', { name: 'Создать с ИИ' }).count(), 0)
  stage = 'reschedule ' + n
  await click(tutor, 'Занятия')
  await click(tutor, 'Добавить занятие')
  await form.getByLabel('Предмет').fill(subject)
  await form.getByLabel('Дата и время').fill('2031-02-' + day + 'T15:00')
  await form.getByLabel('Ссылка на звонок').fill('https://meet.google.com/lesson')
  await click(form, 'Сохранить занятие')
  await click(card(tutor), 'Перенести')
  await form.getByLabel('Дата и время').fill('2031-02-' + day + 'T16:00')
  await click(form, 'Сохранить перенос')
  await card(tutor).getByText(/16:00 · 60 мин/).waitFor()
  stage = 'publish ' + n
  await click(card(tutor), 'Добавить материал')
  await form.getByLabel('Выберите материал').selectOption({ label: material + ' · ' + subject })
  await click(form, 'Опубликовать на уроке')
  await card(tutor).getByRole('button', { name: 'Открыть · ' + material }).waitFor()
  await click(card(tutor), 'Выдать ДЗ')
  await form.getByLabel('Название').fill(title)
  await form.getByLabel('Что сделать').fill('Решите пример')
  await form.getByLabel('Сдать до').fill('2031-02-' + day + 'T17:30')
  await form.getByRole('checkbox', { name: new RegExp(material) }).check()
  await click(form, 'Выдать ДЗ')
  await visible(card(tutor), 'ДЗ · ' + title)
  await click(student, 'Занятия')
  await card(student).getByText(/18:00 · 60 мин/).waitFor()
  stage = 'lesson ' + n
  for (const page of [tutor, student]) {
    await card(page).getByRole('link', { name: 'Открыть занятие' }).click()
    await page.getByRole('heading', { name: subject, exact: true }).waitFor()
    await page.getByRole('link', { name: /Открыть звонок/ }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Доска REP' }).count(), 0)
    await click(page, 'Открыть · ' + material)
    await visible(modal(page), 'Материал занятия ' + n)
    await click(page, 'Готово')
  }
  assert.equal(tutor.url(), student.url())
  await click(tutor, 'Завершить занятие')
  await click(tutor, 'Отметить проведённым')
  await visible(tutor, 'Проведено')
  await student.reload()
  await visible(student, 'Проведено')
  for (const page of [tutor, student]) {
    await page.getByRole('link', { name: /К расписанию/ }).click()
    await click(page, 'Домашние задания')
  }
  const task = student.locator('.hw-row').filter({ hasText: title })
  await task.getByText(/18:00.*19:30/).waitFor()
  if (n === 1) {
    stage = 'timezone switch'
    await session.send('Emulation.setTimezoneOverride', { timezoneId: 'Europe/Moscow' })
    await student.reload()
    await click(student, 'Домашние задания')
    await task.getByText(/16:00.*17:30/).waitFor()
    await session.send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Yekaterinburg' })

  }
  await task.click()
  for (const attempt of [1, 2]) {
    stage = 'submission ' + n + '/' + attempt
    const answer = 'Решение ' + attempt
    await student.getByLabel(/Ответ текстом/).fill(answer)
    if (attempt === 1) {
      await student.locator('.hw-submit input[type=file]').setInputFiles({ name: 'solution.png', mimeType: 'image/png', buffer: png })
    }
    if (attempt === 1 && n === 1) {
      // The server commits the submission but the client loses the acknowledgement.
      let committed
      await student.route('**/api/student/homework/*/submissions', async route => {
        const response = await route.fetch()
        committed = response.status()
        await route.abort()
      }, { times: 1 })
      await click(student, 'Отправить ответ')
      await student.getByText(/Нет связи с сервером/).waitFor()
      assert.equal(committed, 201)
    }
    await click(student, 'Отправить ответ')
    await visible(student.locator('.hw-attempt'), answer)
    assert.equal(await student.locator('.hw-attempt').count(), attempt)
    stage = 'review ' + n + '/' + attempt
    if (attempt === 1) await tutor.getByRole('heading', { name: title, exact: true }).click()
    else await click(tutor, 'Обновить ответы')
    const row = tutor.locator('details.hw-history').filter({ hasText: 'Попытка ' + attempt + ' ·' })
    if (!(await row.evaluate(el => el.open))) await row.locator('summary').click()
    const feedback = attempt === 1 ? 'Уточни пример' : 'Верно'
    await row.getByLabel('Комментарий ученику').fill(feedback)
    await click(row, 'Сохранить проверку')
    await visible(row, feedback)
    await click(student, 'Обновить ответы')
    await visible(student, feedback)
  }
  stage = 'permissions ' + n
  await verifyHistory(student, other, n)
  console.log('PASS lesson cycle', n)
}

async function run() {
  const { accounts } = JSON.parse(readFileSync(process.env.RESTORE_FIXTURE))
  const desktop = await chromium.launch({ channel: 'chrome' })
  try {
    const mobile = await chromium.launch({ channel: 'chrome' })
    try {
      const tutor = await signIn(desktop, accounts[0])
      const student = await signIn(mobile, accounts[1], true)
      const other = await signIn(desktop, accounts[2])
      if (process.argv.includes('--after-restart')) {
        stage = 'after restart'
        await verifyHistory(student, other, 2)
        assert.equal((await get(tutor, 'tutor/homework')).length, 2)
        console.log('PASS persisted history after API restart')
        return
      }
      stage = 'two invitations'
      await connect(tutor, student, 'Ирина')
      await connect(other, student, 'Антон')
      await visible(student, 'Ирина')
      const session = await student.context().newCDPSession(student)
      await session.send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Yekaterinburg' })
      for (const n of [1, 2]) await cycle(tutor, student, other, n, session)
    } finally { await mobile.close() }
  } finally { await desktop.close() }
}

run().catch(error => {
  // Avoid printing credentials, invitation URLs or any submitted content in CI.
  console.error('Acceptance failed', stage, error.name, error.stack?.split('\n').find(line => line.includes('acceptance.cjs:')))
  process.exitCode = 1
})
