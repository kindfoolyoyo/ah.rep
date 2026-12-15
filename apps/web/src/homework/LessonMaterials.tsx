import { useState } from 'react'
import { Button, Dialog } from '../ui'
import { useHomeworkApi } from './api'
import { lessonsApi } from './httpApi'
import { FileLinks, LoadState, errorText, useLoad } from './parts'
import type { LessonCard } from './types'

export function LessonMaterials({ lesson, tutor, refresh }: { lesson: LessonCard; tutor: boolean; refresh: () => void }) {
  const [reading, setReading] = useState('')
  const [publishing, setPublishing] = useState(false)
  return <>
    {lesson.materials.map(m => <Button key={m.id} variant="text" onClick={() => setReading(m.id)}>
      Открыть · {m.title}
    </Button>)}
    {tutor && lesson.status !== 'CANCELLED' &&
      <Button variant="secondary" onClick={() => setPublishing(true)}>Добавить материал</Button>}
    {reading && <Reader lessonId={lesson.id} materialId={reading} close={() => setReading('')} />}
    {publishing && <Publish lesson={lesson} close={() => setPublishing(false)} refresh={refresh} />}
  </>
}

function Reader({ lessonId, materialId, close }: { lessonId: string; materialId: string; close: () => void }) {
  const { data, error, reload } = useLoad(() => lessonsApi.read(lessonId, materialId), [lessonId, materialId])
  return <Dialog title={data?.title ?? 'Материал урока'} onClose={close}>
    {!data ? <LoadState error={error} reload={reload} /> : <>
      {data.body && <p className="hw-body">{data.body}</p>}
      <FileLinks files={data.files} />
    </>}
    <Button variant="secondary" onClick={close}>Готово</Button>
  </Dialog>
}

function Publish({ lesson, close, refresh }: { lesson: LessonCard; close: () => void; refresh: () => void }) {
  const api = useHomeworkApi()
  const { data, error, reload } = useLoad(() => api.materials())
  const [id, setId] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const available = data?.filter(item => !lesson.materials.some(m => m.id === item.id))
  const chosen = available?.find(m => m.id === id)
  async function publish() {
    if (!chosen || busy) return
    setBusy(true)
    try { await lessonsApi.publish(lesson.id, chosen.id); refresh(); close() }
    catch (e) { setProblem(errorText(e)); setBusy(false) }
  }
  return <Dialog title="Материал из библиотеки" onClose={() => !busy && close()}>
    <div className="dialog-form">
      <strong>{lesson.participant.displayName} · {lesson.subject} · {new Date(lesson.startsAt).toLocaleString('ru-RU')}</strong>
      {!available ? <LoadState error={error} reload={reload} /> : !available.length ?
        <p>Нет новых материалов для этого урока. Создайте черновик в разделе «Материалы».</p> : <>
          <label className="field">Выберите материал<select disabled={busy} value={id} onChange={e => setId(e.target.value)}>
            <option value="">Выбрать из библиотеки</option>
            {available.map(m => <option key={m.id} value={m.id}>{m.title} · {m.subject}</option>)}
          </select></label>
          {chosen && <>
            <p className="hw-body">{chosen.body}</p>
            <FileLinks files={chosen.files} />
            <p className="muted">Ученик увидит эту версию. Изменения можно будет внести в копию.</p>
          </>}
          {problem && <p role="alert">{problem}</p>}
          <Button disabled={!chosen || busy} onClick={publish}>Опубликовать на уроке</Button>
        </>}
    </div>
  </Dialog>
}
