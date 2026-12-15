import { useCallback, useEffect, useRef, useState } from 'react'
import { useHomeworkApi } from './api'
import { ACCEPT, fileProblem, formatSize, statusLabels } from './logic'
import { ApiError } from './types'
import type { FieldError, HomeworkStatus, StoredFile } from './types'

const icons = {
  plus: 'M12 5v14M5 12h14',
  back: 'M15 6l-6 6 6 6',
  send: 'M5 12h13M13 6l6 6-6 6',
  file: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5',
  upload: 'M12 16V4M7 9l5-5 5 5M5 20h14',
  download: 'M12 4v12M7 11l5 5 5-5M5 20h14',
}

/** Линейные иконки в стиле панели доски. */
export function Icon({ name }: { name: keyof typeof icons }) {
  return <svg className="hw-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]} /></svg>
}

export function BackButton({ onClick, label }: { onClick: () => void; label: string }) {
  return <button className="hw-back" onClick={onClick} aria-label={label} title={label}><Icon name="back" /></button>
}

export function StatusBadge({ status }: { status: HomeworkStatus }) {
  return <span className={`hw-status hw-status--${status}`}>{statusLabels[status]}</span>
}

export function FileLinks({ files, onRemove }: { files: StoredFile[]; onRemove?: (id: string) => void }) {
  const api = useHomeworkApi()
  if (files.length === 0) return null
  return <ul className="hw-files">{files.map(file => <li key={file.id}>
    <a href={api.downloadUrl(file)} download={file.name}><Icon name="download" />{file.name}</a><span className="muted">{formatSize(file.sizeBytes)}</span>
    {onRemove && <button type="button" className="hw-remove" aria-label={`Убрать ${file.name} из копии`} onClick={() => onRemove(file.id)}>×</button>}
  </li>)}</ul>
}

/** Выбор файлов с проверкой формата и размера ещё до загрузки. */
export function FilePicker({ files, onChange, label = 'Файлы', max = 10 }: { files: File[]; onChange: (files: File[]) => void; label?: string; max?: number }) {
  const input = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState('')
  useEffect(() => { setProblem('') }, [max, files.length])
  const add = (list: FileList | null) => {
    const picked = [...(list ?? [])]
    const bad = picked.map(fileProblem).find(Boolean)
    setProblem(bad ?? (files.length + picked.length > max ? `Можно добавить ещё ${max - files.length} из выбранных файлов. Сократите выбор.` : ''))
    if (!bad && files.length + picked.length <= max) onChange([...files, ...picked])
    if (input.current) input.current.value = ''
  }
  return <div className="field hw-picker">
    <span>{label}</span>
    <label className="hw-dropzone">
      <input ref={input} type="file" disabled={files.length >= max} multiple accept={ACCEPT} onChange={event => add(event.target.files)} />
      <span className="hw-dropzone-icon"><Icon name="upload" /></span>
      <span><strong>{files.length >= max ? 'Достигнут лимит файлов' : 'Выберите файлы'}</strong><span className="muted">PDF, Word, PowerPoint, JPG, PNG · до 20 МБ</span></span>
    </label>
    {files.length > 0 && <ul className="hw-files">{files.map((file, i) => <li key={`${file.name}-${i}`}>
      <Icon name="file" />{file.name}<span className="muted">{formatSize(file.size)}</span>
      <button type="button" className="hw-remove" aria-label={`Убрать ${file.name}`} onClick={() => onChange(files.filter((_, j) => j !== i))}>×</button>
    </li>)}</ul>}
    {problem && <p className="form-error" role="alert">{problem}</p>}
  </div>
}

// A retry after a partial failure should not upload the same File twice.
const uploaded = new WeakMap<File, string>()

export async function uploadAll(files: File[], api: ReturnType<typeof useHomeworkApi>): Promise<string[]> {
  const ids: string[] = []
  for (const file of files) {
    const id = uploaded.get(file) ?? (await api.upload(file)).id
    uploaded.set(file, id)
    ids.push(id)
  }
  return ids
}

export function errorText(error: unknown): string {
  if (error instanceof ApiError) return error.message
  return 'Не получилось выполнить действие. Попробуйте ещё раз.'
}

export function fieldErrors(error: unknown): Record<string, string> {
  const result: Record<string, string> = {}
  if (error instanceof ApiError) for (const { field, message } of error.errors as FieldError[]) result[field] ??= message
  return result
}

/** Загрузка данных экрана с повтором по кнопке. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const generation = useRef(0)
  const reload = useCallback(() => {
    const request = ++generation.current
    setError('')
    load().then(
      result => { if (request === generation.current) setData(result) },
      failure => { if (request === generation.current) setError(errorText(failure)) },
    )
  }, deps)
  useEffect(reload, [reload])
  return { data, error, reload, setData }
}

export function LoadState({ error, reload }: { error: string; reload: () => void }) {
  return error
    ? <p className="form-error" role="alert">{error} <button className="hw-link" onClick={reload}>Повторить</button></p>
    : <p className="muted hw-loading">Загрузка…</p>
}

/** Предупредить при уходе со страницы, если введённый ответ ещё не отправлен (§9). */
export function useUnsavedWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
}
