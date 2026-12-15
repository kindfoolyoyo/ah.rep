import { useState } from 'react'
import type { FormEvent } from 'react'
import { Button, Dialog } from '../ui'
import { useHomeworkApi } from './api'
import { formatDate, localInputToIso, requestId } from './logic'
import { BackButton, FileLinks, FilePicker, Icon, LoadState, StatusBadge, errorText, fieldErrors, uploadAll, useLoad } from './parts'
import type { Attempt, LessonCard, Material, TutorHomeworkDetail } from './types'

// ───────────── «Материалы к ДЗ» ─────────────

export function TutorMaterials({ notify }: { notify: (text: string) => void }) {
  const api = useHomeworkApi()
  const { data: materials, error, reload } = useLoad(() => api.materials())
  const [adding, setAdding] = useState(false)
  const [sending, setSending] = useState<Material | null>(null)
  const archive = async (material: Material) => {
    try { await api.archiveMaterial(material.id); reload(); notify(`«${material.title}» убран из библиотеки. В выданных ДЗ он остался.`) }
    catch (failure) { notify(errorText(failure)) }
  }
  return <section className="hw-page">
    <div className="hw-heading"><h1>Материалы к ДЗ</h1><Button onClick={() => setAdding(true)}><Icon name="plus" />Материал</Button></div>
    <p className="muted hw-lead">Загрузите презентации, PDF или Word-файлы один раз, а потом отправляйте их ученикам в домашних заданиях.</p>
    {!materials ? <LoadState error={error} reload={reload} />
      : materials.length === 0 ? <div className="card hw-empty"><p>Библиотека пока пустая.</p><Button onClick={() => setAdding(true)}>Загрузить первый материал</Button></div>
      : <div className="hw-grid">{materials.map(material => <article className="card hw-card" key={material.id}>
        <p className="hw-meta">{material.subject}{material.locked && <span className="hw-tag" title="Материал уже выдан в ДЗ и не редактируется, чтобы у учеников ничего не поменялось">выдан в ДЗ</span>}</p>
        <h3>{material.title}</h3>
        {material.body && <p className="hw-body hw-clamp">{material.body}</p>}
        <FileLinks files={material.files} />
        <div className="hw-actions"><Button onClick={() => setSending(material)}><Icon name="send" />Отправить</Button><Button variant="secondary" onClick={() => archive(material)}>Убрать</Button></div>
      </article>)}</div>}
    {adding && <NewMaterialDialog onClose={() => setAdding(false)} onCreated={material => { setAdding(false); reload(); notify(`Материал «${material.title}» добавлен.`) }} />}
    {sending && <NewHomeworkDialog preselected={sending} onClose={() => setSending(null)} onCreated={hw => { setSending(null); reload(); notify(`ДЗ «${hw.title}» отправлено: ${hw.recipients.map(r => r.student.name).join(', ')}.`) }} />}
  </section>
}

function NewMaterialDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (material: Material) => void }) {
  const api = useHomeworkApi()
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [problem, setProblem] = useState('')
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true); setProblem(''); setErrors({})
    try {
      const fileIds = await uploadAll(files, api)
      onCreated(await api.createMaterial({ title: String(form.get('title')), subject: String(form.get('subject')), body: String(form.get('body')), fileIds }))
    } catch (failure) { setErrors(fieldErrors(failure)); setProblem(errorText(failure)) } finally { setBusy(false) }
  }
  return <Dialog title="Новый материал" onClose={onClose}>
    <form className="dialog-form" onSubmit={submit}>
      <label className="field">Название<input name="title" required maxLength={120} placeholder="Past Simple — теория" /></label>
      {errors.title && <p className="form-error">{errors.title}</p>}
      <label className="field">Предмет<input name="subject" required maxLength={100} placeholder="Английский" /></label>
      <label className="field">Описание (необязательно)<textarea name="body" rows={3} maxLength={10000} /></label>
      <FilePicker files={files} onChange={setFiles} />
      {problem && <p className="form-error" role="alert">{problem}</p>}
      <Button type="submit" disabled={busy}>{busy ? 'Загружаем…' : 'Добавить в библиотеку'}</Button>
    </form>
  </Dialog>
}

// ───────────── Рассылка ДЗ ─────────────

export function NewHomeworkDialog({ lesson, preselected, onClose, onCreated }: { lesson?: LessonCard; preselected?: Material; onClose: () => void; onCreated: (homework: TutorHomeworkDetail) => void }) {
  const api = useHomeworkApi()
  const options = useLoad(() => Promise.all([api.materials(), lesson ? Promise.resolve([]) : api.students()]))
  const [clientRequestId] = useState(requestId) // один на открытие формы: повторное нажатие не создаст дубль
  const [materialIds, setMaterialIds] = useState<string[]>(preselected ? [preselected.id] : [])
  const [studentIds, setStudentIds] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [problem, setProblem] = useState('')
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter(item => item !== id) : [...list, id])
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true); setErrors({}); setProblem('')
    try {
      onCreated(await api.createHomework({
        title: String(form.get('title')), subject: String(form.get('subject')), instructions: String(form.get('instructions')),
        dueAt: localInputToIso(String(form.get('dueAt'))), materialIds, studentIds, lessonId: lesson?.id, clientRequestId,
      }))
    } catch (failure) { setErrors(fieldErrors(failure)); setProblem(errorText(failure)) } finally { setBusy(false) }
  }
  if (!options.data) return <Dialog title="Новое ДЗ" onClose={onClose}><LoadState error={options.error} reload={options.reload} /></Dialog>
  const [materials, students] = options.data
  return <Dialog title="Новое ДЗ" onClose={onClose} className="hw-dialog">
    <form className="dialog-form" onSubmit={submit}>
      <label className="field">Название<input name="title" required maxLength={120} defaultValue={preselected?.title ?? ''} placeholder="Past Simple: упражнения 1–5" /></label>
      <label className="field">Предмет<input name="subject" required maxLength={100} readOnly={!!lesson} defaultValue={lesson?.subject ?? preselected?.subject ?? ''} placeholder="Английский" /></label>
      <label className="field">Что сделать<textarea name="instructions" rows={4} maxLength={10000} placeholder="Сделайте упражнения 1–5. Ответ пришлите файлом Word или фото тетради." /></label>
      {errors.instructions && <p className="form-error">{errors.instructions}</p>}
      <label className="field">Сдать до (необязательно)<input name="dueAt" type="datetime-local" /></label>
      <small className="muted">Часовой пояс: {Intl.DateTimeFormat().resolvedOptions().timeZone}</small>
      {errors.dueAt && <p className="form-error">{errors.dueAt}</p>}

      <fieldset className="hw-choices"><legend>Материалы из библиотеки</legend>
        {materials.length === 0 ? <p className="muted">Библиотека пустая — можно отправить только текст задания.</p>
          : materials.map(material => <label className="hw-check" key={material.id}>
            <input type="checkbox" checked={materialIds.includes(material.id)} onChange={() => setMaterialIds(list => toggle(list, material.id))} />
            <span>{material.title}<span className="muted"> · {material.subject}{material.files.length > 0 && ` · файлов: ${material.files.length}`}</span></span>
          </label>)}
      </fieldset>

      {lesson ? <p>Получатель: <strong>{lesson.participant.displayName}</strong> · занятие {formatDate(lesson.startsAt)}</p> :
      <fieldset className="hw-choices"><legend>Кому отправить</legend>
        {students.length === 0 ? <p className="muted">Пока нет активных учеников — сначала пригласите ученика.</p> : <>
          <label className="hw-check hw-check--all"><input type="checkbox" checked={studentIds.length === students.length} onChange={() => setStudentIds(studentIds.length === students.length ? [] : students.map(s => s.id))} /><span>Всем активным ученикам</span></label>
          {students.map(student => <label className="hw-check" key={student.id}>
            <input type="checkbox" checked={studentIds.includes(student.id)} onChange={() => setStudentIds(list => toggle(list, student.id))} /><span>{student.name}</span>
          </label>)}
        </>}
        {errors.studentIds && <p className="form-error">{errors.studentIds}</p>}
      </fieldset>}

      {problem && <p className="form-error" role="alert">{problem}</p>}
      <Button type="submit" disabled={busy || (!lesson && studentIds.length === 0)}><Icon name="send" />{busy ? 'Отправляем…' : lesson ? 'Выдать ДЗ' : studentIds.length ? `Отправить (${studentIds.length})` : 'Выберите учеников'}</Button>
    </form>
  </Dialog>
}

// ───────────── Выданные ДЗ и проверка ─────────────

export function TutorHomework({ notify }: { notify: (text: string) => void }) {
  const api = useHomeworkApi()
  const list = useLoad(() => api.tutorHomework())
  const [creating, setCreating] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  if (openId) return <TutorHomeworkView id={openId} back={() => { setOpenId(null); list.reload() }} notify={notify} />
  return <section className="hw-page">
    <div className="hw-heading"><h1>Задания</h1><Button onClick={() => setCreating(true)}><Icon name="plus" />Новое ДЗ</Button></div>
    {!list.data ? <LoadState error={list.error} reload={list.reload} />
      : list.data.length === 0 ? <div className="card hw-empty"><p>Вы ещё не выдавали ДЗ.</p><Button onClick={() => setCreating(true)}>Создать первое ДЗ</Button></div>
      : <div className="hw-list">{list.data.map(hw => <button className="card hw-row" key={hw.id} onClick={() => setOpenId(hw.id)}>
        <div><h3>{hw.title}</h3><p className="muted">{hw.subject}{hw.lesson && ` · занятие ${formatDate(hw.lesson.startsAt)}`}{hw.dueAt && ` · сдать до ${formatDate(hw.dueAt)}`} · {hw.students.join(', ')}</p></div>
        <div className="hw-counts">
          {hw.counts.submitted > 0 && <span className="hw-status hw-status--submitted">Проверить: {hw.counts.submitted}</span>}
          {hw.counts.reviewed > 0 && <span className="hw-status hw-status--reviewed">Проверено: {hw.counts.reviewed}</span>}
          {hw.counts.assigned + hw.counts.overdue > 0 && <span className={`hw-status hw-status--${hw.counts.overdue ? 'overdue' : 'assigned'}`}>Не сдали: {hw.counts.assigned + hw.counts.overdue}</span>}
        </div>
      </button>)}</div>}
    {creating && <NewHomeworkDialog onClose={() => setCreating(false)} onCreated={hw => { setCreating(false); list.reload(); notify(`ДЗ «${hw.title}» отправлено: ${hw.recipients.map(r => r.student.name).join(', ')}.`) }} />}
  </section>
}

function TutorHomeworkView({ id, back, notify }: { id: string; back: () => void; notify: (text: string) => void }) {
  const api = useHomeworkApi()
  const { data: hw, error, reload } = useLoad(() => api.tutorHomeworkDetail(id), [id])
  return <section className="hw-page">
    <div className="hw-heading">
      <BackButton onClick={back} label="Все задания" />
      {hw && <Button variant="text" onClick={reload}>Обновить ответы</Button>}
    </div>
    {hw && error && <p role="alert">{error}</p>}
    {!hw ? <LoadState error={error} reload={reload} /> : <>
      <h1>{hw.title}</h1>
      {hw.lesson && <p>Занятие {formatDate(hw.lesson.startsAt)}</p>}
      <p className="muted hw-lead">{hw.subject} · выдано {formatDate(hw.createdAt, false)}{hw.dueAt && ` · сдать до ${formatDate(hw.dueAt)}`}</p>
      {hw.instructions && <p className="hw-body card hw-block">{hw.instructions}</p>}
      {hw.materials.length > 0 && <div className="hw-block"><h2>Материалы</h2>{hw.materials.map(m => <div key={m.id} className="hw-material"><strong>{m.title}</strong>{m.body && <p className="hw-body muted">{m.body}</p>}<FileLinks files={m.files} /></div>)}</div>}
      <h2 className="hw-section-title">Ученики</h2>
      {hw.recipients.map(r => <article className="card hw-recipient" key={r.id}>
        <div className="hw-recipient-head"><h3>{r.student.name}</h3><StatusBadge status={r.status} /></div>
        {r.attempts.length === 0 && <p className="muted">Ответа пока нет.</p>}
        {r.attempts.map((attempt, index) => <details className="hw-history" key={attempt.id} open={index === 0}>
          <summary>Попытка {attempt.attemptNumber} · {attempt.reviewedAt ? 'Проверено' : 'На проверке'}</summary>
          <AttemptReview attempt={attempt} onSaved={() => {
            reload()
            notify(`Проверка сохранена · ${r.student.name} · попытка ${attempt.attemptNumber}`)
          }} />
        </details>)}
      </article>)}
    </>}
  </section>
}

export function AttemptView({ attempt, compact = false }: { attempt: Attempt; compact?: boolean }) {
  return <div className="hw-attempt">
    <p className="hw-meta">{!compact && `Попытка ${attempt.attemptNumber} · `}{formatDate(attempt.submittedAt)}</p>
    {attempt.body && <p className="hw-body">{attempt.body}</p>}
    <FileLinks files={attempt.files} />
    {attempt.reviewedAt && <div className="hw-feedback"><p className="hw-meta">Комментарий репетитора{attempt.grade && <> · оценка <strong>{attempt.grade}</strong></>}</p>{attempt.feedback && <p className="hw-body">{attempt.feedback}</p>}</div>}
  </div>
}

function AttemptReview({ attempt, onSaved }: { attempt: Attempt; onSaved: () => void }) {
  const api = useHomeworkApi()
  const [editing, setEditing] = useState(!attempt.reviewedAt)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true); setProblem('')
    try { await api.review(attempt.id, { feedback: String(form.get('feedback')), grade: String(form.get('grade')) }); setEditing(false); onSaved() }
    catch (failure) { setProblem(errorText(failure)) } finally { setBusy(false) }
  }
  if (!editing) return <><AttemptView compact attempt={attempt} /><Button variant="text" onClick={() => setEditing(true)}>Изменить комментарий</Button></>
  return <>
    <AttemptView compact attempt={{ ...attempt, reviewedAt: null }} />
    <form className="hw-review" onSubmit={save}>
      <label className="field">Комментарий ученику<textarea disabled={busy} name="feedback" rows={3} maxLength={10000} defaultValue={attempt.feedback ?? ''} placeholder="Что получилось, что исправить" /></label>
      <label className="field hw-grade">Оценка<input disabled={busy} name="grade" maxLength={10} defaultValue={attempt.grade ?? ''} placeholder="5" /></label>
      {problem && <p className="form-error" role="alert">{problem}</p>}
      <Button type="submit" disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить проверку'}</Button>
    </form>
  </>
}
