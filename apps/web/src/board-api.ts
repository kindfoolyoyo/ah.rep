
export type BoardSnapshot = { id: string; boardId: string; createdAt: string }
const base = '/api/whiteboard'

export function isSnapshot(value: unknown): value is BoardSnapshot {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return typeof item.id === 'string' && /^[a-f0-9]{32}$/.test(item.id) && typeof item.boardId === 'string' && typeof item.createdAt === 'string' && Number.isFinite(Date.parse(item.createdAt))
}

export async function boardAccess(board: string): Promise<{ enabled: boolean; live: boolean; role: string }> {
  const response = await fetch('/api/board-access/' + encodeURIComponent(board), { cache: 'no-store' })
  if (!response.ok) throw new Error('Нет доступа к доске.')
  return response.json()
}

export function boardURL(board: string): string {
  return base + '/b/?' + new URLSearchParams({ board })
}

export async function boardFetch(board: string, path = ''): Promise<Response> {
  const response = await fetch(base + '/api/boards/' + encodeURIComponent(board) + '/snapshots' + path)
  if (!response.ok) throw new Error('Не удалось загрузить материалы доски.')
  return response
}
