import { Lessons } from './homework/Lessons'
import { TutorHomework, TutorMaterials } from './homework/TutorHomework'
import { StudentHomework } from './homework/StudentHomework'
import { useEffect, useState } from 'react'
import { Button, Logo } from './ui'
import './connections.css'

type Person = { id: string; displayName: string }
type Link = { id: string; expiresAt: string }
type Dashboard = { me: Person & { role: 'STUDENT' | 'TUTOR' }; people: Person[]; invites: Link[] }
type Preview = { tutor: Person; expiresAt: string }
const date = (value: string) => new Date(value).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' })

class SignInRequired extends Error {}
async function api<T>(path: string, body?: object): Promise<T> {
  const response = await fetch('/api/' + path, body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-REP': '1' }, body: JSON.stringify(body),
  } : { cache: 'no-store' }).catch(() => { throw new Error('Нет связи с сервером. Проверьте подключение.') })
  if (response.status === 401 && path !== 'auth/login') throw new SignInRequired()
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) throw new Error(data?.message || 'Сервис временно недоступен. Повторите позже.')
  return data
}

export default function Connections({ token, student, schedule, homework }: { token: string; student: boolean; schedule?: boolean; homework?: boolean }) {
  const initialTab = schedule ? 'Занятия' : homework ? 'Домашние задания' : 'Контакты'
  const [tab, setTab] = useState(initialTab)
  const [account, setAccount] = useState<Dashboard | null>()
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [role, setRole] = useState(token || student ? 'STUDENT' : 'TUTOR')
  const [sent, setSent] = useState(false)
  const [byPassword, setByPassword] = useState(false)
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [preview, setPreview] = useState<Preview>()
  const [issued, setIssued] = useState<{ id: string; url: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function run(action: () => Promise<void>) {
    setBusy(true); setError(''); setNotice('')
    try { await action() }
    catch (e) {
      if (e instanceof SignInRequired) {
        setTab(initialTab); setAccount(null); setPreview(undefined); setIssued(undefined); setSent(false); setCode('')
      } else setError(e instanceof Error ? e.message : 'Повторите попытку.')
    } finally { setBusy(false) }
  }
  async function refresh() {
    const data = await api<Dashboard>('relationships')
    setAccount(data)
    setIssued(current => data.invites.some(link => link.id === current?.id) ? current : undefined)
    if (token && data.me.role === 'STUDENT') setPreview(await api<Preview>('invites/preview', { token }))
  }
  useEffect(() => {
    void run(refresh)
  }, [token])
  const tutor = account?.me.role === 'TUTOR'
  const finish = () => window.location.replace('#/connections')
  return <main className={account && !token && tab !== 'Контакты' ? 'connections study' : 'connections'}>
    <header><Logo onClick={() => { location.hash = '/' }} />
      {account && <Button variant="text" disabled={busy} onClick={() => run(async () => {
        await api('auth/logout', {}); setTab(initialTab); setAccount(null); setPreview(undefined); setIssued(undefined)
        setSent(false); setCode(''); setPassword(''); setByPassword(false); setEmail(''); setName('')
      })}>Выйти</Button>}
    </header>
    {account === undefined && !error && <p>Открываем кабинет…</p>}
    {account === null && <form className="card" onSubmit={event => {
      event.preventDefault()
      void run(async () => {
        if (byPassword) {
          await api('auth/login', { email, password })
          setPassword(''); setByPassword(false); await refresh()
          return
        }
        if (!sent) { await api('auth/code', { email }); setSent(true); return }
        await api('auth/verify', { email, code, name, role, password: password || undefined })
        setPassword('')
        setCode(''); setSent(false); await refresh()
      })
    }}>
      <h1>{token ? 'Приглашение к занятиям' : 'Вход в REP'}</h1>
      {sent ? <>
        <p>Введите код из письма на {email}. Код действует 10 минут.</p>
        <label className="field">Код из письма<input autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{8}" required value={code} onChange={e => setCode(e.target.value)} /></label>
        <label className="field">Новый пароль (необязательно)
          <input type="password" autoComplete="new-password" minLength={12} maxLength={256} placeholder="От 12 символов" value={password} onChange={e => setPassword(e.target.value)} />
        </label>
        <p>Если задать пароль, все прежние сеансы завершатся. Оставьте поле пустым для входа по коду без смены пароля.</p>
        <Button type="submit" disabled={busy}>Подтвердить почту</Button>
        <Button variant="text" disabled={busy} onClick={() => { setSent(false); setCode(''); setPassword(''); setError('') }}>Изменить почту или запросить новый код</Button>
      </> : <>
        <p>{token ? 'Войдите как ученик. После входа вы сможете принять приглашение.' : 'Если вы здесь впервые, после подтверждения почты мы создадим кабинет.'}</p>
        <label className="field">Электронная почта<input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
        {byPassword ? <>
          <label className="field">Пароль<input type="password" autoComplete="current-password" required maxLength={256} value={password} onChange={e => setPassword(e.target.value)} /></label>
          <Button type="submit" disabled={busy}>Войти</Button>
          <Button variant="text" disabled={busy} onClick={() => { setPassword(''); setByPassword(false); setError('') }}>Забыли пароль? Войти по коду</Button>
        </> : <>
          <label className="field">Имя для нового аккаунта<input autoComplete="name" maxLength={80} value={name} onChange={e => setName(e.target.value)} /></label>
          {!token && <label className="field">Роль для нового аккаунта<select value={role} onChange={e => setRole(e.target.value)}><option value="TUTOR">Репетитор</option><option value="STUDENT">Ученик</option></select></label>}
          <Button type="submit" disabled={busy}>Получить код</Button>
          <Button variant="text" disabled={busy} onClick={() => { setByPassword(true); setError('') }}>Войти по паролю</Button>
        </>}
      </>}
    </form>}
    {account && <>
      <p className="muted">{account.me.displayName} · {tutor ? 'Репетитор' : 'Ученик'}</p>
      {!token && <nav aria-label="Разделы кабинета" className="study-nav">
        {[...(tutor ? ['Контакты', 'Занятия', 'Материалы', 'Домашние задания'] : ['Контакты', 'Занятия', 'Домашние задания']), 'Уведомления'].map(label =>
          <Button key={label} aria-pressed={tab === label} variant={tab === label ? 'primary' : 'secondary'}
            onClick={() => { setTab(label); setNotice(''); setError('') }}>{label}</Button>)}
      </nav>}
      {!token && tab === 'Уведомления' && <Inbox open={setTab} />}
      {!token && tab === 'Занятия' && <Lessons tutor={tutor} people={account.people} notify={setNotice} />}
      {!token && tab === 'Материалы' && tutor && <TutorMaterials ai notify={setNotice} />}
      {!token && tab === 'Домашние задания' && (tutor ? <TutorHomework notify={setNotice} /> : <StudentHomework notify={setNotice} />)}
      {token && <section className="card">
        <h1>Приглашение к занятиям</h1>
        {tutor ? <p>Выйдите из кабинета репетитора и войдите как ученик по этой ссылке.</p> : preview && <>
          <p>Репетитор <strong>{preview.tutor.displayName}</strong> увидит ваше имя в списке учеников. Ссылка действует до {date(preview.expiresAt)}.</p>
          <Button disabled={busy} onClick={() => run(async () => {
            await api('invites/accept', { token, consent: true }); finish()
          })}>Принять приглашение</Button>
        </>}
        <Button variant="text" disabled={busy} onClick={finish}>Вернуться в кабинет</Button>
      </section>}
      {!token && tab === 'Контакты' && tutor && <section className="card">
        <h1>Пригласить ученика</h1>
        <p>Одна ссылка для одного ученика. Она действует 7 дней. Скопируйте её до закрытия страницы.</p>
        <Button disabled={busy} onClick={() => run(async () => {
          const invite = await api<Link & { token: string }>('invites', {})
          setIssued({ id: invite.id, url: location.origin + location.pathname + '#/invite/' + invite.token })
          setAccount({ ...account, invites: [{ id: invite.id, expiresAt: invite.expiresAt }, ...account.invites] })
        })}>Создать ссылку</Button>
        {issued && <>
          <label className="field">Ссылка для ученика<input readOnly value={issued.url} onFocus={e => e.target.select()} /></label>
          <Button variant="secondary" onClick={() => run(async () => {
            try { await navigator.clipboard.writeText(issued.url); setNotice('Ссылка скопирована') }
            catch { setError('Выделите ссылку и скопируйте вручную.') }
          })}>Скопировать ссылку</Button>
        </>}
        {account.invites.map(link => <div className="connection-row" key={link.id}>
          <span>{link.id === issued?.id ? 'Новая ссылка' : 'Ссылка ' + link.id.slice(0, 6)} · до {date(link.expiresAt)}</span>
          <Button variant="text" disabled={busy} onClick={() => run(async () => {
            await api('invites/' + link.id + '/revoke', {})
            if (link.id === issued?.id) setIssued(undefined)
            await refresh(); setNotice('Ссылка отозвана')
          })}>Отозвать</Button>
        </div>)}
      </section>}
      {!token && tab === 'Контакты' && <section className="card">
        <div className="connection-row"><h2>{tutor ? 'Мои ученики' : 'Мои репетиторы'}</h2><Button disabled={busy} variant="text" onClick={() => run(refresh)}>Обновить</Button></div>
        {account.people.length === 0 && <p className="muted">{tutor ? 'Здесь появятся ученики, принявшие приглашение.' : 'Откройте ссылку от репетитора, чтобы подключиться.'}</p>}
        {account.people.map(person => <div className="connection-row" key={person.id}><strong>{person.displayName}</strong></div>)}
      </section>}
    </>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {account === undefined && error && <Button onClick={() => run(refresh)}>Повторить</Button>}
    {notice && <p role="status">{notice}</p>}
  </main>
}

type InboxItem = { id: string; createdAt: string; title: string; section: 'lessons' | 'homework' }

function Inbox({ open }: { open: (tab: string) => void }) {
  const [items, setItems] = useState<InboxItem[]>()
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    let current = true
    let timer: number
    async function load() {
      try {
        const rows = await api<InboxItem[]>('notifications')
        if (current) { setItems(rows); setError('') }
      } catch {
        if (current) { setItems(undefined); setError('Не удалось загрузить уведомления.') }
      } finally {
        if (current) timer = window.setTimeout(load, 30000)
      }
    }
    void load()
    return () => { current = false; clearTimeout(timer) }
  }, [refresh])

  return <section className="card">
    <div className="connection-row">
      <h1>Уведомления</h1>
      <Button variant="text" onClick={() => setRefresh(n => n + 1)}>Обновить</Button>
    </div>
    {error ? <p role="alert">{error}</p> : !items ? <p>Загружаем…</p> : !items.length ?
      <p className="muted">Здесь появятся новости о занятиях и домашних заданиях.</p> :
      items.map(item => {
        const label = item.section === 'lessons' ? 'Занятия' : 'Домашние задания'
        return <article className="connection-row" key={item.id}>
          <div><strong>{item.title}</strong><p className="muted"><time dateTime={item.createdAt}>{date(item.createdAt)}</time></p></div>
          <Button variant="secondary" onClick={() => open(label)}>Открыть · {label}</Button>
        </article>
      })}
  </section>
}
