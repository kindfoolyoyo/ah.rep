import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api'
import { ACCEPT, fileProblem, formatSize, statusLabels } from './logic'
import { ApiError } from './types'
import type { FieldError, HomeworkStatus, StoredFile } from './types'

export function StatusBadge({ status }: { status: HomeworkStatus }) {
  return <span className={`hw-status hw-status--${status}`}>{statusLabels[status]}</span>
}

export function FileLinks({ files }: { files: StoredFile[] }) {
  if (files.length === 0) return null
  return <ul className="hw-files">{files.map(file => <li key={file.id}>
    <a href={api.downloadUrl(file)} download={file.name}>{file.name}</a><span className="muted"> · {formatSize(file.sizeBytes)}</span>
  </li>)}</ul>
}

/** Выбор файлов с проверкой формата и размера ещё до загрузки. */
export function FilePicker({ files, onChange, label = 'Файлы', max = 10 }: { files: File[]; onChange: (files: File[]) => void; label?: string; max?: number }) {
  const input = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState('')
  const add = (list: FileList | null) => {
    const picked = [...(list ?? [])]
    const bad = picked.map(fileProblem).find(Boolean)
    setProblem(bad ?? (files.length + picked.length > max ? `Можно приложить до ${max} файлов.` : ''))
    if (!bad) onChange([...files, ...picked].slice(0, max))
    if (input.current) input.current.value = ''
  }
  return <div className="field hw-picker">
    <span>{label}</span>
    <label className="hw-dropzone">
      <input ref={input} type="file" multiple accept={ACCEPT} onChange={event => add(event.target.files)} />
      <span>Выберите файлы</span><span className="muted">PDF, Word, PowerPoint, JPG, PNG · до 20 МБ</span>
    </label>
    {files.length > 0 && <ul className="hw-files">{files.map((file, i) => <li key={`${file.name}-${i}`}>
      {file.name}<span className="muted"> · {formatSize(file.size)}</span>
      <button type="button" className="hw-remove" aria-label={`Убрать ${file.name}`} onClick={() => onChange(files.filter((_, j) => j !== i))}>×</button>
    </li>)}</ul>}
    {problem && <p className="form-error" role="alert">{problem}</p>}
  </div>
}

export async function uploadAll(files: File[]): Promise<string[]> {
  const ids: string[] = []
  for (const file of files) ids.push((await api.upload(file)).id)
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
  const reload = useCallback(() => {
    setError('')
    load().then(setData, failure => setError(errorText(failure)))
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
