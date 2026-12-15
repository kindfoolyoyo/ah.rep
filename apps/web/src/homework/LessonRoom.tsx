import { RoomBoard } from '../Board'
import { useEffect, useState } from 'react'
import { Button, Dialog } from '../ui'
import { LessonMaterials } from './LessonMaterials'
import { lessonsApi } from './httpApi'
import { errorText, LoadState, useLoad } from './parts'

const status = { PLANNED: 'Запланировано', COMPLETED: 'Проведено', CANCELLED: 'Отменено' }
const local = (iso: string) => new Date(iso).toLocaleString('ru-RU', { dateStyle: 'long', timeStyle: 'short' })

export function LessonRoom({ id }: { id: string }) {
  const { data: lesson, error, reload } = useLoad(() => lessonsApi.detail(id), [id])
  const [confirmVersion, setConfirmVersion] = useState<number>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')

  useEffect(() => {
    window.scrollTo(0, 0)
    const timer = window.setInterval(() => { if (!document.hidden) reload() }, 15000)
    window.addEventListener('focus', reload)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', reload) }
  }, [reload])

  async function complete() {
    if (!lesson || busy || confirmVersion === undefined) return
    setBusy(true)
    try {
      await lessonsApi.complete({ ...lesson, version: confirmVersion })
      setProblem('')
    } catch (e) { setProblem(errorText(e)) }
    finally { setConfirmVersion(undefined); setBusy(false); reload() }
  }

  return <main className="connections study lesson-room">
    <header>
      <a href="#/connections/lessons">← К расписанию</a>
      <span className="hw-meta">{Intl.DateTimeFormat().resolvedOptions().timeZone}</span>
    </header>
    {error || !lesson ? <LoadState error={error} reload={reload} /> : <>
      <section className="card lesson-overview">
        <div className="connection-row">
          <h1>{lesson.subject}</h1>
          <strong className="lesson-state">{status[lesson.status]}</strong>
        </div>
        <p>{local(lesson.startsAt)} · {lesson.durationMinutes} мин</p>
        <div className="lesson-people">
          <div><small>Репетитор</small><p>{lesson.tutor.displayName}</p></div>
          <div><small>Ученик</small><p>{lesson.student.displayName}</p></div>
        </div>
        {lesson.status === 'PLANNED' && <div className="study-nav">
          {lesson.meetingUrl && <a className="lesson-open" href={lesson.meetingUrl} target="_blank" rel="noopener noreferrer">Открыть звонок ↗</a>}
          {lesson.boardUrl && <a className="lesson-open board-link" href={lesson.boardUrl} target="_blank" rel="noopener noreferrer">Открыть доску ↗</a>}
          {!lesson.meetingUrl && !lesson.boardUrl && <p className="muted">Ссылки на занятие пока не добавлены.</p>}
        </div>}
        {lesson.status !== 'CANCELLED' && <RoomBoard key={id} id={id} planned={lesson.status === 'PLANNED'} />}
        {lesson.completedAt && <p className="muted">Завершено {local(lesson.completedAt)}</p>}
      </section>
      <section className="card">
        <h2>Материалы урока</h2>
        {!lesson.materials.length && <p className="muted">Опубликованных материалов пока нет.</p>}
        <LessonMaterials lesson={lesson} tutor={false} refresh={reload} />
        {lesson.homeworks.length > 0 && <h2>Домашние задания</h2>}
        {lesson.homeworks.map((hw, index) => <p key={index}>{hw.title}</p>)}
      </section>
      {problem && <p role="alert">{problem}</p>}
      {lesson.canComplete && <Button onClick={() => setConfirmVersion(lesson.version)}>Завершить занятие</Button>}
      {lesson.canComplete && confirmVersion !== undefined && <Dialog title="Занятие проведено?" onClose={() => !busy && setConfirmVersion(undefined)}>
        <div className="dialog-form">
          <p>Урок с учеником {lesson.student.displayName} останется в истории. Перенести или отменить его уже не получится.</p>
          <Button disabled={busy} onClick={complete}>Отметить проведённым</Button>
          <Button variant="text" disabled={busy} onClick={() => setConfirmVersion(undefined)}>Назад</Button>
        </div>
      </Dialog>}
    </>}
  </main>
}
