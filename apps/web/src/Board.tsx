import { useEffect, useRef, useState } from 'react'
import type { Role } from './demo'
import type { Lesson } from './store'
import { boardFetch, boardAccess, boardURL, isSnapshot } from './board-api'
import type { BoardSnapshot } from './board-api'
import { Button, Dialog } from './ui'

export function LessonBoard({ lesson, role, onClose, onMaterials }: { lesson: Pick<Lesson, 'id'>; role: Role; name?: string; onClose: () => void; onMaterials: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const pending = useRef('')
  const [allowed, setAllowed] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [ready, setReady] = useState(false)
  const [unsaved, setUnsaved] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    setError('')
    boardAccess(lesson.id).then(value => {
      if (!value.live) throw new Error()
      if (active) setAllowed(true)
    }).catch(() => { if (active) setError('Доска недоступна. Можно продолжить занятие по ссылке на звонок.') })
    return () => { active = false }
  }, [lesson.id, retry])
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
    {allowed ? <iframe ref={frame} className="lesson-board" title="Совместная доска занятия" src={boardURL(lesson.id)} referrerPolicy="no-referrer" /> : <p role="status">Подключение к доске…</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {saved && <p role="status">Копия доски сохранена в материалах этого занятия.</p>}
    <div className="dialog-actions">{role === 'tutor' && <Button onClick={save} disabled={!ready || saving}>{saving ? 'Сохраняем…' : 'Сохранить в материалы'}</Button>}{saved && <Button variant="secondary" onClick={onMaterials} disabled={saving || unsaved}>Открыть материалы</Button>}{!allowed && error && <Button variant="secondary" onClick={() => setRetry(value => value + 1)}>Повторить подключение</Button>}<Button variant="secondary" onClick={close} disabled={saving || unsaved}>Закрыть</Button></div>
  </Dialog>
}

function SnapshotCard({ snapshot }: { snapshot: BoardSnapshot }) {
  const [url, setURL] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    let objectURL = ''
    boardFetch(snapshot.boardId, `/${snapshot.id}/image`).then(response => response.blob()).then(blob => {
      if (active) { objectURL = URL.createObjectURL(blob); setURL(objectURL) }
    }).catch(() => { if (active) setError('Не удалось открыть снимок доски.') })
    return () => { active = false; if (objectURL) URL.revokeObjectURL(objectURL) }
  }, [snapshot.boardId, snapshot.id])
  const downloadJSON = async () => {
    try {
      const blob = await (await boardFetch(snapshot.boardId, `/${snapshot.id}`)).blob()
      const href = URL.createObjectURL(blob)
      const link = document.createElement('a'); link.href = href; link.download = `board-${snapshot.id}.json`; link.click()
      window.setTimeout(() => URL.revokeObjectURL(href), 1000)
    } catch { setError('Не удалось скачать исходник доски.') }
  }
  return <article className="board-material"><h3>Доска · {new Date(snapshot.createdAt).toLocaleString('ru-RU')}</h3>{url ? <><a href={url} target="_blank" rel="noreferrer"><img src={url} alt="Сохранённая доска занятия" /></a><div className="dialog-actions"><a className="button button--secondary" href={url} download={`board-${snapshot.id}.png`}>Скачать PNG</a><Button variant="text" onClick={downloadJSON}>Скачать исходник</Button></div></> : <p>Загружаем изображение…</p>}{error && <p className="form-error" role="alert">{error}</p>}</article>
}

export function BoardMaterials({ lessons }: { lessons: Lesson[]; role: Role; name: string }) {
  const [items, setItems] = useState<{ lesson: Lesson; snapshots: BoardSnapshot[] }[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    setLoading(true); setError('')
    Promise.all(lessons.map(async lesson => {
      const snapshots: unknown = await (await boardFetch(lesson.id)).json()
      if (!Array.isArray(snapshots) || !snapshots.every(item => isSnapshot(item) && item.boardId === lesson.id)) throw new Error('Некорректный список досок.')
      return { lesson, snapshots: snapshots as BoardSnapshot[] }
    })).then(result => { if (active) setItems(result) }).catch(() => { if (active) setError('Материалы доски недоступны. Повторите позже.') }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [lessons, retry])
  return <section className="board-materials"><h3>Доски занятий</h3>{loading ? <p role="status">Загружаем…</p> : error ? <><p className="form-error" role="alert">{error}</p><Button variant="text" onClick={() => setRetry(value => value + 1)}>Повторить</Button></> : items.some(item => item.snapshots.length) ? items.filter(item => item.snapshots.length).map(item => <section key={item.lesson.id}><p>Занятие {item.lesson.date} · {item.lesson.time}</p>{item.snapshots.map(snapshot => <SnapshotCard key={snapshot.id} snapshot={snapshot} />)}</section>) : <p className="muted">Сохранённых досок пока нет.</p>}</section>
}

export function RoomBoard({ id, planned }: { id: string; planned: boolean }) {
  const [access, setAccess] = useState<Awaited<ReturnType<typeof boardAccess>>>()
  const [panel, setPanel] = useState<'live' | 'history'>()
  const [snapshots, setSnapshots] = useState<BoardSnapshot[]>()
  const [error, setError] = useState(false)
  useEffect(() => {
    let active = true
    boardAccess(id).then(value => { if (active) setAccess(value) }).catch(() => { if (active) setAccess(undefined) })
    return () => { active = false }
  }, [id, planned])
  useEffect(() => {
    if (panel !== 'history') return
    let active = true
    setSnapshots(undefined)
    setError(false)
    boardFetch(id).then(r => r.json()).then(rows => {
      if (!Array.isArray(rows) || !rows.every(row => isSnapshot(row) && row.boardId === id)) throw new Error()
      if (active) setSnapshots(rows)
    }).catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [id, panel])
  if (!access?.enabled) return null
  const live = planned && access.live
  return <>
    <div className="study-nav">
      {live && <Button onClick={() => setPanel('live')}>Доска REP</Button>}
      <Button variant="secondary" onClick={() => setPanel('history')}>Снимки доски</Button>
    </div>
    {live && panel === 'live' && <LessonBoard lesson={{ id }} role={access.role === 'teacher' ? 'tutor' : 'student'}
      onClose={() => setPanel(undefined)} onMaterials={() => setPanel('history')} />}
    {panel === 'history' && <Dialog title="Снимки доски" onClose={() => setPanel(undefined)}>
      <div className="board-materials">
        {error ? <p role="alert">Снимки временно недоступны.</p> : !snapshots ? <p>Загружаем…</p> :
          snapshots.length ? snapshots.map(snapshot => <SnapshotCard key={snapshot.id} snapshot={snapshot} />) : <p>Снимков пока нет.</p>}
      </div>
      <Button onClick={() => setPanel(undefined)}>Вернуться к уроку</Button>
    </Dialog>}
  </>
}
