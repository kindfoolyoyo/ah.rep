import { useEffect, useRef, useState } from 'react'
import type { Role } from './demo'
import type { Lesson } from './store'
import { boardFetch, boardSession, boardURL, isSnapshot } from './board-api'
import type { BoardSnapshot } from './board-api'
import { Button, Dialog } from './ui'

export function LessonBoard({ lesson, role, name, onClose, onMaterials }: { lesson: Lesson; role: Role; name: string; onClose: () => void; onMaterials: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const pending = useRef('')
  const [token, setToken] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [ready, setReady] = useState(false)
  const [unsaved, setUnsaved] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    setError('')
    boardSession(lesson.id, role, name).then(value => { if (active) setToken(value) }).catch(() => { if (active) setError('Не удалось подключиться к доске. Запустите pnpm board в отдельном терминале.') })
    return () => { active = false }
  }, [lesson.id, role, name, retry])
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow) return
      if (event.data?.type === 'rep.board.state' && typeof event.data.ready === 'boolean' && typeof event.data.unsaved === 'boolean') {
        setReady(event.data.ready); setUnsaved(event.data.unsaved); return
      }
      if (!pending.current || event.data?.requestId !== pending.current) return
      if (event.data.type === 'rep.board.saved' && isSnapshot(event.data.snapshot) && event.data.snapshot.boardId === lesson.id) {
        setSaved(true); setError('')
      } else if (event.data.type === 'rep.board.error') {
        setError(typeof event.data.error === 'string' ? event.data.error.slice(0, 300) : 'Не удалось сохранить доску.')
      } else return
      pending.current = ''; setSaving(false)
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [lesson.id])
  useEffect(() => {
    if (!saving) return
    const timer = window.setTimeout(() => { pending.current = ''; setSaving(false); setError('Не получено подтверждение сохранения. Проверьте соединение и попробуйте ещё раз.') }, 45000)
    return () => window.clearTimeout(timer)
  }, [saving])
  const save = () => {
    if (saving || !frame.current?.contentWindow) return
    pending.current = crypto.randomUUID()
    setSaving(true); setSaved(false); setError('')
    frame.current.contentWindow.postMessage({ type: 'rep.board.save', requestId: pending.current }, window.location.origin)
  }
  const close = () => {
    if (saving || unsaved) { setError('Дождитесь сохранения изменений. Если соединение пропало, оставьте доску открытой до переподключения.'); return }
    onClose()
  }
  return <Dialog title="Доска занятия" className="board-dialog" onClose={close}>
    {token ? <iframe ref={frame} className="lesson-board" title="Совместная доска занятия" src={boardURL(lesson.id, token)} referrerPolicy="no-referrer" /> : <p role="status">Подключение к доске…</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {saved && <p role="status">Копия доски сохранена в материалах этого занятия.</p>}
    <div className="dialog-actions">{role === 'tutor' && <Button onClick={save} disabled={!ready || saving}>{saving ? 'Сохраняем…' : 'Сохранить в материалы'}</Button>}{saved && <Button variant="secondary" onClick={onMaterials} disabled={saving || unsaved}>Открыть материалы</Button>}{!token && error && <Button variant="secondary" onClick={() => setRetry(value => value + 1)}>Повторить подключение</Button>}<Button variant="secondary" onClick={close} disabled={saving || unsaved}>Закрыть</Button></div>
  </Dialog>
}

function SnapshotCard({ snapshot, token }: { snapshot: BoardSnapshot; token: string }) {
  const [url, setURL] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    let objectURL = ''
    boardFetch(snapshot.boardId, token, `/${snapshot.id}/image`).then(response => response.blob()).then(blob => {
      if (active) { objectURL = URL.createObjectURL(blob); setURL(objectURL) }
    }).catch(() => { if (active) setError('Не удалось открыть снимок доски.') })
    return () => { active = false; if (objectURL) URL.revokeObjectURL(objectURL) }
  }, [snapshot.boardId, snapshot.id, token])
  const downloadJSON = async () => {
    try {
      const blob = await (await boardFetch(snapshot.boardId, token, `/${snapshot.id}`)).blob()
      const href = URL.createObjectURL(blob)
      const link = document.createElement('a'); link.href = href; link.download = `board-${snapshot.id}.json`; link.click()
      window.setTimeout(() => URL.revokeObjectURL(href), 1000)
    } catch { setError('Не удалось скачать исходник доски.') }
  }
  return <article className="board-material"><h3>Доска · {new Date(snapshot.createdAt).toLocaleString('ru-RU')}</h3>{url ? <><a href={url} target="_blank" rel="noreferrer"><img src={url} alt="Сохранённая доска занятия" /></a><div className="dialog-actions"><a className="button button--secondary" href={url} download={`board-${snapshot.id}.png`}>Скачать PNG</a><Button variant="text" onClick={downloadJSON}>Скачать исходник</Button></div></> : <p>Загружаем изображение…</p>}{error && <p className="form-error" role="alert">{error}</p>}</article>
}

export function BoardMaterials({ lessons, role, name }: { lessons: Lesson[]; role: Role; name: string }) {
  const [items, setItems] = useState<{ lesson: Lesson; token: string; snapshots: BoardSnapshot[] }[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    setLoading(true); setError('')
    Promise.all(lessons.map(async lesson => {
      const token = await boardSession(lesson.id, role, name)
      const snapshots: unknown = await (await boardFetch(lesson.id, token)).json()
      if (!Array.isArray(snapshots) || !snapshots.every(item => isSnapshot(item) && item.boardId === lesson.id)) throw new Error('Некорректный список досок.')
      return { lesson, token, snapshots: snapshots as BoardSnapshot[] }
    })).then(result => { if (active) setItems(result) }).catch(() => { if (active) setError('Материалы доски недоступны. Проверьте, что pnpm board запущен.') }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [lessons, role, name, retry])
  return <section className="board-materials"><h3>Доски занятий</h3>{loading ? <p role="status">Загружаем…</p> : error ? <><p className="form-error" role="alert">{error}</p><Button variant="text" onClick={() => setRetry(value => value + 1)}>Повторить</Button></> : items.some(item => item.snapshots.length) ? items.filter(item => item.snapshots.length).map(item => <section key={item.lesson.id}><p>Занятие {item.lesson.date} · {item.lesson.time}</p>{item.snapshots.map(snapshot => <SnapshotCard key={snapshot.id} snapshot={snapshot} token={item.token} />)}</section>) : <p className="muted">Сохранённых досок пока нет.</p>}</section>
}
