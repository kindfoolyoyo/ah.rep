import { requestId } from './logic.ts'
import type { HomeworkApi } from './types.ts'

// Keep the key across transport errors, but only for the exact submitted draft.
export function createSubmitter(api: Pick<HomeworkApi, 'submit'>) {
  let pending: { payload: string; key: string } | undefined
  return async (recipientId: string, body: string, fileIds: string[]) => {
    const payload = JSON.stringify([recipientId, body, fileIds])
    if (pending?.payload !== payload) pending = { payload, key: requestId() }
    const current = pending
    const attempt = await api.submit(recipientId, { body, fileIds, clientRequestId: current.key })
    if (pending === current) pending = undefined
    return attempt
  }
}
