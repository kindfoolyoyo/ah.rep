import { requestId } from './logic.ts'
import type { HomeworkApi } from './types.ts'

type Pending = { key: string; fileIds: string[] }
const fallback = new WeakMap<object, Map<string, Pending>>()

async function fingerprint(bytes: BufferSource) {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

// Keep only opaque IDs and draft fingerprints. A new component in this tab can
// retry a request even when its response was lost after the server committed.
export function createSubmitter(api: Pick<HomeworkApi, 'submit'>) {
  const memory = fallback.get(api) ?? new Map<string, Pending>()
  fallback.set(api, memory)
  return async (recipientId: string, body: string, files: string[] | File[], upload?: () => Promise<string[]>) => {
    const attachments = []
    for (const file of files) {
      attachments.push(typeof file === 'string' ? file : [file.name, await fingerprint(await file.arrayBuffer())])
    }
    const hash = await fingerprint(new TextEncoder().encode(JSON.stringify([recipientId, body, attachments])))
    const slot = 'rep.pending.v1.' + hash
    let current = memory.get(slot)
    try {
      const raw = sessionStorage.getItem(slot)
      if (raw && !current) {
        const saved = JSON.parse(raw)
        if (typeof saved?.key === 'string' && Array.isArray(saved.fileIds) &&
            saved.fileIds.every((id: unknown) => typeof id === 'string')) current = saved
      }
    } catch { /* The in-memory map also works with browser storage disabled. */ }
    if (!current) {
      const fileIds = upload ? await upload() : files.map(file => {
        if (typeof file !== 'string') throw new Error('Не удалось загрузить вложение.')
        return file
      })
      current = { key: requestId(), fileIds }
      memory.set(slot, current)
      try { sessionStorage.setItem(slot, JSON.stringify(current)) } catch { /* Memory only. */ }
    }
    const attempt = await api.submit(recipientId, { body, fileIds: current.fileIds, clientRequestId: current.key })
    memory.delete(slot)
    try { sessionStorage.removeItem(slot) } catch { /* Memory only. */ }
    return attempt
  }
}
