import { persistentDemoApi } from './storage.ts'
import { loadData } from '../store.ts'
import { httpApi } from './httpApi.ts'
import type { HomeworkApi } from './types.ts'

// shortcut: пока бэкенд не запущен, ДЗ и файлы сохраняются в IndexedDB этого браузера.
// Когда API заработает под /api, поменяйте на false — экраны менять не нужно.
const USE_DEMO = true

export const api: HomeworkApi = USE_DEMO ? persistentDemoApi(() => loadData().data) : httpApi
