import { createDemoApi } from './demoApi.ts'
import { httpApi } from './httpApi.ts'
import type { HomeworkApi } from './types.ts'

// shortcut: пока бэкенд не запущен, кабинеты работают на демо-данных в памяти.
// Когда API заработает под /api, поменяйте на false — экраны менять не нужно.
const USE_DEMO = true

export const api: HomeworkApi = USE_DEMO ? createDemoApi() : httpApi
