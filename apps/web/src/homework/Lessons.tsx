import { LessonMaterials } from './LessonMaterials'
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { Button, Dialog } from '../ui'
import { lessonsApi } from './httpApi'
import { localInputToIso } from './logic'
import { errorText, LoadState } from './parts'
import { NewHomeworkDialog } from './TutorHomework'
import type { LessonCard } from './types'

type Props = {
  tutor: boolean
  people: LessonCard['participant'][]
  notify: (message: string) => void
}

function localTime(iso: string) {
  const d = new Date(iso)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

function useSchedule() {
  const [data, setData] = useState<LessonCard[]>()
  const [error, setError] = useState('')
  const seq = useRef(0)
  const reload = useCallback(async () => {
    const current = ++seq.current
    try {
      const rows = await lessonsApi.list()
      if (current === seq.current) { setData(rows); setError('') }
    } catch (e) { if (current === seq.current) setError(errorText(e)) }
  }, [])
  useEffect(() => {
    const refresh = () => { if (!document.hidden) void reload() }
    void reload()
    const timer = window.setInterval(refresh, 15000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      seq.current++
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [reload])
  return { data, error, reload }
}

export function Lessons({ tutor, people, notify }: Props) {
  const { data, error, reload } = useSchedule()
  const [editor, setEditor] = useState<'new' | LessonCard>()
  const [cancel, setCancel] = useState<LessonCard>()
  const [selected, setSelected] = useState<LessonCard>()
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const editing = editor === 'new' ? undefined : editor
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const date = (iso: string) => new Date(iso).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' })
  const close = () => { setEditor(undefined); setCancel(undefined); setProblem('') }

  async function save(form?: FormData) {
    if (busy) return
    setBusy(true); setProblem('')
    try {
      if (cancel) await lessonsApi.cancel(cancel)
      else if (form) {
        const value = String(form.get('startsAt'))
        const startsAt = localInputToIso(value)
        if (!startsAt || localTime(startsAt) !== value) { setProblem('Проверьте местное время.'); return }
        const slot = { startsAt, durationMinutes: Number(form.get('duration')), meetingUrl: String(form.get('url')), boardUrl: String(form.get('board')) }
        if (editing) await lessonsApi.move(editing, slot)
        else await lessonsApi.create({ ...slot, studentId: String(form.get('student')), subject: String(form.get('subject')) })
      }
      close()
      notify(cancel ? 'Занятие отменено' : editing ? 'Расписание изменено' : 'Занятие добавлено')
      await reload()
    } catch (e) { setProblem(errorText(e)); void reload() } finally { setBusy(false) }
  }

  const upcoming = (row: LessonCard) => row.status === 'PLANNED' &&
    Date.parse(row.startsAt) + row.durationMinutes * 60000 > Date.now()
  const upcomingCount = data?.filter(upcoming).length ?? 0
  const rows = data ? [...data.filter(upcoming), ...data.filter(row => !upcoming(row)).reverse()] : []
  return <section className="hw-page">
    <div className="hw-heading"><h1>Занятия</h1>
      {tutor && <Button disabled={!people.length} onClick={() => setEditor('new')}>Добавить занятие</Button>}
    </div>
    <p className="hw-meta">Ваш часовой пояс · {zone}</p>
    {error || !data ? <LoadState error={error} reload={reload} /> : !rows.length ?
      <p className="hw-lead">{tutor && !people.length ? 'Сначала пригласите ученика.' : 'Занятий пока нет.'}</p> :
      <div className="hw-grid">{rows.map((lesson, index) => <Fragment key={lesson.id}>
        {index === upcomingCount && <h2 className="lesson-history">История занятий</h2>}
        <article key={lesson.id} className="card hw-card">
        <h3>{lesson.subject} · {lesson.participant.displayName}</h3>
        <p>{date(lesson.startsAt)} · {lesson.durationMinutes} мин</p>
        {lesson.status === 'CANCELLED' ? <strong>Отменено</strong> : <>
          {lesson.status === 'COMPLETED' ? <strong>Проведено</strong> :
            <span className="hw-meta">{upcoming(lesson) ? 'Запланировано' : 'Ожидает подтверждения'}</span>}
          {lesson.meetingUrl && <a href={lesson.meetingUrl} target="_blank" rel="noopener noreferrer">Открыть звонок ↗</a>}
          {tutor && lesson.status === 'PLANNED' && <div className="connection-row">
            <Button variant="secondary" onClick={() => setEditor(lesson)}>Перенести</Button>
            <Button variant="text" onClick={() => setCancel(lesson)}>Отменить занятие</Button>
          </div>}
          {tutor && <Button onClick={() => setSelected(lesson)}>Выдать ДЗ</Button>}
        </>}
        <a className="lesson-open" href={'#/lessons/' + lesson.id}>Открыть занятие</a>
        <LessonMaterials lesson={lesson} tutor={tutor} refresh={reload} />
        {lesson.homeworks.map((hw, index) => <p key={index}>ДЗ · {hw.title}</p>)}
      </article></Fragment>)}</div>}
    {editor && <Dialog title={editing ? 'Перенести занятие' : 'Новое занятие'} onClose={() => !busy && close()}>
      <form className="dialog-form" onSubmit={event => { event.preventDefault(); void save(new FormData(event.currentTarget)) }}>
        {editing ? <strong>{editing.subject} · {editing.participant.displayName}</strong> : <>
          <label className="field">Ученик<select name="student" required>{people.map(p => <option key={p.id} value={p.id}>{p.displayName}</option>)}</select></label>
          <label className="field">Предмет<input name="subject" required maxLength={100} /></label>
        </>}
        <label className="field">Дата и время · {zone}<input name="startsAt" type="datetime-local" required defaultValue={editing && localTime(editing.startsAt)} /></label>
        <label className="field">Длительность, мин<input name="duration" type="number" min={1} max={1440} required defaultValue={editing?.durationMinutes ?? 60} /></label>
        <label className="field">Ссылка на звонок<input type="url" name="url" placeholder="https://" maxLength={2048} defaultValue={editing?.meetingUrl ?? ''} /></label>
        <label className="field">Ссылка на доску (необязательно)<input type="url" name="board" placeholder="https://" maxLength={2048} defaultValue={editing?.boardUrl ?? ''} /></label>
        {problem && <p role="alert">{problem}</p>}
        <Button type="submit" disabled={busy}>{editing ? 'Сохранить перенос' : 'Сохранить занятие'}</Button>
      </form>
    </Dialog>}
    {cancel && <Dialog title="Отменить занятие?" onClose={() => !busy && close()}>
      <p>{cancel.subject} · {cancel.participant.displayName} · {date(cancel.startsAt)}</p>
      <p>Занятие останется в истории обоих участников.</p>
      {problem && <p role="alert">{problem}</p>}
      <Button disabled={busy} onClick={() => void save()}>Подтвердить отмену</Button>
      <Button variant="text" disabled={busy} onClick={close}>Назад</Button>
    </Dialog>}
    {selected && <NewHomeworkDialog lesson={selected} onClose={() => setSelected(undefined)} onCreated={hw => {
      setSelected(undefined); void reload(); notify('Задание выдано · ' + hw.title)
    }} />}
  </section>
}
