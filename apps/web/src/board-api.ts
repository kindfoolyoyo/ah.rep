import type { Role } from './demo.ts'

export type BoardSnapshot = { id: string; boardId: string; createdAt: string }
const base = '/whiteboard'

export function isSnapshot(value: unknown): value is BoardSnapshot {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return typeof item.id === 'string' && /^[a-f0-9]{32}$/.test(item.id) && typeof item.boardId === 'string' && typeof item.createdAt === 'string' && Number.isFinite(Date.parse(item.createdAt))
}

export async function boardSession(board: string, role: Role, name: string): Promise<string> {
  const response = await fetch(`${base}/api/demo/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ board, role, name }) })
  if (!response.ok) throw new Error('Доска недоступна. Запустите её командой pnpm board в отдельном терминале.')
  const result = await response.json()
  if (typeof result.token !== 'string' || !result.token) throw new Error('Не удалось получить доступ к доске.')
  return result.token
}

export function boardURL(board: string, token: string): string {
  return `${base}/b/?${new URLSearchParams({ board, token })}`
}

export async function boardFetch(board: string, token: string, path = ''): Promise<Response> {
  const response = await fetch(`${base}/api/boards/${encodeURIComponent(board)}/snapshots${path}`, { headers: { Authorization: `Bearer ${token}` } })
  if (!response.ok) throw new Error('Не удалось загрузить материалы доски. Проверьте, что сервер доски запущен.')
  return response
}
