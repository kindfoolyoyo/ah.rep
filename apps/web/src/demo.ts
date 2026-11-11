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
