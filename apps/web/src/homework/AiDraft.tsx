import { useEffect, useState } from 'react'
import { Button, Dialog } from '../ui'
import { request } from './httpApi'
import { errorText } from './parts'
import { requestId } from './logic'

type Draft = { id: string; topic: string; subject: string; result: string | null; state: string }
type Status = { enabled: boolean; draft: Draft | null }

export function AiDraft({ saved }: { saved: () => void }) {
  const [status, setStatus] = useState<Status>()
  const [open, setOpen] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [key, setKey] = useState(requestId)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const draft = status?.draft
  const ready = draft?.state === 'READY'
  const pending = draft?.state === 'QUEUED' || draft?.state === 'RUNNING'

  useEffect(() => {
    let current = true
    let timer: ReturnType<typeof setTimeout>
    async function read() {
      try {
        const data = await request<Status>('/ai-drafts')
        if (!current) return
        setStatus(data)
        setError('')
        if (data.draft && ['QUEUED', 'RUNNING'].includes(data.draft.state)) timer = setTimeout(read, 2000)
      } catch (e) {
        if (current) setError(errorText(e))
      }
    }
    void read()
    return () => { current = false; clearTimeout(timer) }
  }, [refresh])

  async function submit(action: 'save' | 'discard' | 'generate', form?: HTMLFormElement) {
    setBusy(true)
    setError('')
    try {
      const fields = form ? Object.fromEntries(new FormData(form)) : {}
      const creating = action === 'generate'
      await request(creating ? '/ai-drafts' : '/ai-drafts/' + draft?.id + '/' + action, {
        method: 'POST', body: JSON.stringify(creating ? { ...fields, clientRequestId: key } : fields),
      })
      setKey(requestId())
      setStatus(undefined)
      if (!creating) setOpen(false)
      if (action === 'save') saved()
      setRefresh(n => n + 1)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  if (!open && status && !status.enabled && !ready && !pending) return null
  return <>
    <Button variant="secondary" onClick={() => { setOpen(true); setRefresh(n => n + 1) }}>
      {ready ? 'Открыть ИИ-черновик' : pending ? 'ИИ готовит текст…' : 'Создать с ИИ'}
    </Button>
    {open && <Dialog title="ИИ-черновик" onClose={() => setOpen(false)}>
      {error && <p role="alert" className="form-error">{error}</p>}
      {error && <Button variant="text" onClick={() => setRefresh(n => n + 1)}>Проверить статус</Button>}
      {!status && !error && <p>Проверяем статус…</p>}
      {pending && <p role="status">Готовим текст. Можно закрыть окно и вернуться позже.</p>}
      {ready && <form className="dialog-form" onSubmit={e => { e.preventDefault(); void submit('save', e.currentTarget) }}>
        <p>Проверьте факты и отредактируйте текст. Ученик увидит его только после публикации.</p>
        <label className="field">Название<input name="title" defaultValue={draft.topic} maxLength={120} required /></label>
        <label className="field">Предмет<input name="subject" defaultValue={draft.subject} maxLength={100} required /></label>
        <label className="field">Текст материала<textarea name="body" defaultValue={draft.result ?? ''} rows={8} maxLength={10000} required /></label>
        <Button type="submit" disabled={busy}>Сохранить в библиотеку</Button>
        <Button type="button" variant="text" disabled={busy} onClick={() => void submit('discard')}>Отклонить черновик</Button>
      </form>}
      {status && !pending && !ready && (status.enabled ?
        <form className="dialog-form" onSubmit={e => { e.preventDefault(); void submit('generate', e.currentTarget) }}>
          {draft && <p role="alert">{draft.state === 'UNKNOWN' ? 'Ответ не подтверждён. Новый запрос потратит ещё одну генерацию.' : 'Не удалось подготовить текст.'} Можно создать материал вручную.</p>}
          <p>В Yandex AI Studio уйдут только четыре поля ниже. Не указывайте имена, контакты и ответы учеников.</p>
          <label className="field">Предмет<input name="subject" maxLength={100} required /></label>
          <label className="field">Тема<input name="topic" maxLength={120} required /></label>
          <label className="field">Уровень<input name="level" placeholder="Например, 7 класс или A2" maxLength={50} required /></label>
          <label className="field">Тип текста<select name="kind"><option>Задание</option><option>Объяснение</option></select></label>
          <Button type="submit" disabled={busy}>Подготовить текст</Button>
        </form> : <p>ИИ отключён. Создайте материал вручную.</p>)}
    </Dialog>}
  </>
}
