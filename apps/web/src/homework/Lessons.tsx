import { useState } from 'react'
import { Button, Dialog } from '../ui'
import { lessonsApi } from './httpApi'
import { formatDate, localInputToIso } from './logic'
import { errorText, LoadState, useLoad } from './parts'
import { NewHomeworkDialog } from './TutorHomework'
import type { LessonCard } from './types'

type Props = {
  tutor: boolean
  people: LessonCard['participant'][]
  notify: (message: string) => void
}

export function Lessons({ tutor, people, notify }: Props) {
  const { data, error, reload } = useLoad(lessonsApi.list)
  const [adding, setAdding] = useState(false)
  const [selected, setSelected] = useState<LessonCard>()
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)

  async function create(form: FormData) {
    const startsAt = localInputToIso(String(form.get('startsAt')))
    if (!startsAt) { setProblem('Проверьте дату и время.'); return }
    setBusy(true); setProblem('')
    try {
      await lessonsApi.create({ studentId: String(form.get('student')), subject: String(form.get('subject')), startsAt })
      setAdding(false); reload()
    } catch (e) { setProblem(errorText(e)) } finally { setBusy(false) }
  }

  return <section className="hw-page">
    <div className="hw-heading"><h1>Занятия</h1>
      {tutor && <Button disabled={!people.length} onClick={() => { setProblem(''); setAdding(true) }}>Добавить занятие</Button>}
    </div>
    {error || !data ? <LoadState error={error} reload={reload} /> : !data.length ?
      <p className="hw-lead">{tutor && !people.length ? 'Сначала пригласите ученика.' : 'Занятий пока нет.'}</p> :
      <div className="hw-grid">{data.map(lesson => <article key={lesson.id} className="card hw-card">
        <h3>{lesson.subject} · {lesson.participant.displayName}</h3>
        <p className="hw-meta">{formatDate(lesson.startsAt)}</p>
        {lesson.homeworks.map((hw, index) => <p key={index}>ДЗ · {hw.title}</p>)}
        {tutor && <Button onClick={() => setSelected(lesson)}>Выдать ДЗ</Button>}
      </article>)}</div>}
    {adding && <Dialog title="Новое занятие" onClose={() => setAdding(false)}>
      <form className="dialog-form" onSubmit={event => { event.preventDefault(); void create(new FormData(event.currentTarget)) }}>
        <label className="field">Ученик<select name="student" required>{people.map(p => <option key={p.id} value={p.id}>{p.displayName}</option>)}</select></label>
        <label className="field">Предмет<input name="subject" required maxLength={100} /></label>
        <label className="field">Дата и время<input name="startsAt" type="datetime-local" required /></label>
        {problem && <p role="alert">{problem}</p>}
        <Button type="submit" disabled={busy}>Сохранить занятие</Button>
      </form>
    </Dialog>}
    {selected && <NewHomeworkDialog lesson={selected} onClose={() => setSelected(undefined)} onCreated={hw => {
      setSelected(undefined); reload(); notify('Задание выдано · ' + hw.title)
    }} />}
  </section>
}
