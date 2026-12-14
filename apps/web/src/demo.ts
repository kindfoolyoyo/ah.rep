export type Role = 'tutor' | 'student'

export const routes = [
  '/', '/role', '/tutor/about', '/tutor/schedule', '/tutor/student',
  '/tutor/home', '/tutor/materials', '/tutor/homework', '/student/invite', '/student/goal', '/student/preferences',
  '/student/home', '/student/homework', '/student/practice',
] as const
export type Route = typeof routes[number]

export function readRoute(hash: string): Route {
  const path = hash.replace(/^#/, '') || '/'
  return routes.includes(path as Route) ? path as Route : '/'
}

export function togglePreference(values: string[], value: string): string[] {
  return values.includes(value) ? values.filter(item => item !== value) : [...values, value]
}

export function checkAnswer(answer: string): { correct: boolean; message: string } {
  return answer === 'went'
    ? { correct: true, message: 'Верно! Yesterday указывает на прошедшее время. В Past Simple глагол go принимает форму went.' }
    : { correct: false, message: 'Правильный ответ — went. Yesterday указывает на прошедшее время: повторите вторую форму неправильного глагола go → went.' }
}

export const preferences = [
  'Практические задания', 'Карточки', 'Визуальные материалы', 'Повторение', 'Короткие объяснения',
]
export const goals = ['Подтянуть школьную программу', 'Подготовиться к экзамену', 'Повысить уровень', 'Другое']

// shortcut: the PDF starts at question 3 with two completed questions; replace with full assignments for the pilot.
export const exercises = [
  { prompt: 'Yesterday I ___ to the cinema.', answers: ['go', 'went', 'gone'], correct: 'went', explanation: 'Yesterday указывает на прошедшее время. В Past Simple глагол go принимает форму went.' },
  { prompt: 'She ___ her homework last night.', answers: ['do', 'did', 'done'], correct: 'did', explanation: 'Last night — прошедшее время. Вторая форма глагола do — did.' },
  { prompt: 'We ___ football yesterday.', answers: ['play', 'played', 'playing'], correct: 'played', explanation: 'У правильного глагола play в Past Simple появляется окончание -ed.' },
  { prompt: 'They ___ at home last Sunday.', answers: ['are', 'was', 'were'], correct: 'were', explanation: 'Для they в прошедшем времени используется форма were.' },
  { prompt: 'I ___ a new book last week.', answers: ['buy', 'bought', 'buying'], correct: 'bought', explanation: 'Вторая форма неправильного глагола buy — bought.' },
  { prompt: 'He ___ breakfast at eight yesterday.', answers: ['have', 'has', 'had'], correct: 'had', explanation: 'В Past Simple используется форма had независимо от лица.' },
]
