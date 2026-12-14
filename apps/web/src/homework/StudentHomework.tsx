import { useState } from 'react'
import type { FormEvent } from 'react'
import { Button } from '../ui'
import { useHomeworkApi } from './api'
import { createSubmitter } from './submission'
import { formatDate, groupBySubject } from './logic'
import { BackButton, FileLinks, FilePicker, Icon, LoadState, StatusBadge, errorText, uploadAll, useLoad, useUnsavedWarning } from './parts'
import { AttemptView } from './TutorHomework'
import type { StudentHomeworkDetail } from './types'

/** Раздел «ДЗ» ученика: предмет → репетитор → задания. */
export function StudentHomework({ notify }: { notify: (text: string) => void }) {
  const api = useHomeworkApi()
  const list = useLoad(() => api.studentHomework())
  const [openId, setOpenId] = useState<string | null>(null)
  if (openId) return <StudentHomeworkView id={openId} back={() => { setOpenId(null); list.reload() }} notify={notify} />
  return <section className="hw-page">
    <h1>Домашние задания</h1>
    <p className="hw-lead">Часовой пояс: {Intl.DateTimeFormat().resolvedOptions().timeZone}</p>
    {!list.data ? <LoadState error={list.error} reload={list.reload} />
      : list.data.length === 0 ? <div className="card hw-empty"><p>Заданий пока нет. Когда репетитор отправит ДЗ, оно появится здесь.</p></div>
      : groupBySubject(list.data).map(group => <div className="hw-subject" key={group.subject}>
        <h2>{group.subject}</h2>
        {group.tutors.map(({ tutor, items }) => <div key={tutor.id} className="hw-tutor-group">
          <p className="hw-meta">Репетитор: {tutor.name}</p>
          <div className="hw-list">{items.map(item => <button className="card hw-row" key={item.id} onClick={() => setOpenId(item.id)}>
            <div><h3>{item.title}</h3><p className="muted">{item.lesson && `Занятие ${formatDate(item.lesson.startsAt)} · `}{item.dueAt ? `Сдать до ${formatDate(item.dueAt)}` : `Выдано ${formatDate(item.assignedAt, false)}`}{item.attempts > 0 && ` · попыток: ${item.attempts}`}</p></div>
            <StatusBadge status={item.status} />
          </button>)}</div>
        </div>)}
      </div>)}
  </section>
}

function StudentHomeworkView({ id, back, notify }: { id: string; back: () => void; notify: (text: string) => void }) {
  const api = useHomeworkApi()
  const { data: hw, error, reload } = useLoad(() => api.studentHomeworkDetail(id), [id])
  return <section className="hw-page">
    <div className="hw-heading">
      <BackButton onClick={back} label="Все задания" />
      {hw && <Button variant="text" onClick={reload}>Обновить ответы</Button>}
    </div>
    {hw && error && <p role="alert">{error}</p>}
    {!hw ? <LoadState error={error} reload={reload} /> : <>
      <div className="hw-heading"><h1>{hw.title}</h1><StatusBadge status={hw.status} /></div>
      {hw.lesson && <p>Занятие {formatDate(hw.lesson.startsAt)}</p>}
      <p className="muted hw-lead">{hw.subject} · {hw.tutor.name}{hw.dueAt && ` · сдать до ${formatDate(hw.dueAt)}`}</p>
      {hw.instructions && <p className="hw-body card hw-block">{hw.instructions}</p>}
      {hw.materials.length > 0 && <div className="hw-block"><h2>Материалы</h2>{hw.materials.map(m => <div key={m.id} className="hw-material">
        <strong>{m.title}</strong>{m.body && <p className="hw-body muted">{m.body}</p>}<FileLinks files={m.files} />
      </div>)}</div>}
      <SubmitForm hw={hw} onSent={() => { reload(); notify('Ответ отправлен репетитору.') }} />
      {hw.attempts.length > 0 && <div className="hw-block"><h2>Мои ответы</h2>{hw.attempts.map(a => <div className="card hw-recipient" key={a.id}><AttemptView attempt={a} /></div>)}</div>}
    </>}
  </section>
}

function SubmitForm({ hw, onSent }: { hw: StudentHomeworkDetail; onSent: () => void }) {
  const api = useHomeworkApi()
  const [body, setBody] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [send] = useState(() => createSubmitter(api))
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const dirty = body.trim() !== '' || files.length > 0
  useUnsavedWarning(dirty)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    if (!dirty) { setProblem('Напишите ответ или приложите файл.'); return }
    setBusy(true); setProblem('')
    try {
      const fileIds = await uploadAll(files, api)
      await send(hw.id, body, fileIds)
      setBody(''); setFiles([])
      onSent()
    } catch (failure) { setProblem(errorText(failure)) } finally { setBusy(false) }
  }
  const again = hw.attempts.length > 0
  return <form className="card hw-submit" onSubmit={submit}>
    <h2>{again ? 'Отправить новую попытку' : 'Сдать задание'}</h2>
    {hw.status === 'submitted' && <p className="muted">Предыдущий ответ ещё на проверке. Новая попытка его не заменит — репетитор увидит обе.</p>}
    <label className="field">Ответ текстом (необязательно)<textarea disabled={busy} rows={4} maxLength={10000} value={body} onChange={event => setBody(event.target.value)} placeholder="Можно написать ответ здесь или приложить файл" /></label>
    <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}><FilePicker files={files} onChange={setFiles} label="Файлы с решением" /></fieldset>
    {problem && <p className="form-error" role="alert">{problem}</p>}
    {problem && files.length > 0 && body.trim() && <Button type="button" disabled={busy} variant="secondary" onClick={() => { setFiles([]); setProblem('') }}>Убрать вложения и оставить текст</Button>}
    <Button type="submit" disabled={busy}><Icon name="send" />{busy ? 'Отправляем…' : 'Отправить ответ'}</Button>
  </form>
}
