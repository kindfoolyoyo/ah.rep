import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { checkAnswer } from './demo'
import type { Role, Route } from './demo'
import type { DemoProfile } from './Onboarding'
import { Button, Dialog, Logo, Progress } from './ui'
import { StudentHomework } from './homework/StudentHomework'
import { TutorHomework, TutorMaterials } from './homework/TutorHomework'

const navigation = ['Главная', 'Расписание', 'Ученики', 'Задания', 'Материалы', 'Прогресс']
// Разделы модуля ДЗ открываются отдельными страницами, остальные пункты пока — окна-заглушки.
const pages: Partial<Record<Route, string>> = { '/tutor/homework': 'Задания', '/tutor/materials': 'Материалы', '/student/homework': 'Задания', '/student/practice': 'Задания' }
const exercises = [
  { prompt: 'Yesterday I ___ to the cinema.', answers: ['go', 'went', 'gone'], correct: 'went', explanation: 'Yesterday указывает на прошедшее время. В Past Simple глагол go принимает форму went.' },
  { prompt: 'She ___ her homework last night.', answers: ['do', 'did', 'done'], correct: 'did', explanation: 'Last night — прошедшее время. Вторая форма глагола do — did.' },
  { prompt: 'We ___ football yesterday.', answers: ['play', 'played', 'playing'], correct: 'played', explanation: 'У правильного глагола play в Past Simple появляется окончание -ed.' },
  { prompt: 'They ___ at home last Sunday.', answers: ['are', 'was', 'were'], correct: 'were', explanation: 'Для they в прошедшем времени используется форма were.' },
  { prompt: 'I ___ a new book last week.', answers: ['buy', 'bought', 'buying'], correct: 'bought', explanation: 'Вторая форма неправильного глагола buy — bought.' },
  { prompt: 'He ___ breakfast at eight yesterday.', answers: ['have', 'has', 'had'], correct: 'had', explanation: 'В Past Simple используется форма had независимо от лица.' },
]

function Exercise({ go, onFinish }: { go: (route: Route) => void; onFinish: () => void }) {
  const [index, setIndex] = useState(0)
  const [answer, setAnswer] = useState('')
  const [checked, setChecked] = useState(false)
  const [error, setError] = useState(false)
  const [done, setDone] = useState(false)
  const [correctCount, setCorrectCount] = useState(2)
  const exercise = exercises[index]
  const correct = index === 0 ? checkAnswer(answer).correct : answer === exercise.correct
  const check = () => {
    if (!answer) { setError(true); return }
    setChecked(true)
    if (correct) setCorrectCount(value => value + 1)
  }
  const next = () => {
    if (index === exercises.length - 1) { setDone(true); onFinish(); return }
    setIndex(value => value + 1); setAnswer(''); setChecked(false); setError(false)
  }
  if (done) return <><h1>Домашнее задание выполнено</h1><article className="card completion-card"><h2>Отличная работа!</h2><p>Правильных ответов: {correctCount} из 8.</p><p className="muted">Вы можете вернуться к материалам и повторить Past Simple.</p><Button onClick={() => go('/student/home')}>На главную</Button></article></>
  return <div className="exercise"><h1>Past Simple</h1><p className="exercise-step">Задание {index + 3} из 8</p><article className="exercise-card card"><p className="exercise-instruction">Choose the correct form:</p><h2>{exercise.prompt}</h2><div className="answer-options" role="radiogroup" aria-label="Выберите правильную форму глагола">{exercise.answers.map(value => <label className={`answer-option${checked && value === exercise.correct ? ' answer-option--correct' : ''}${checked && value === answer && !correct ? ' answer-option--wrong' : ''}`} key={value}><input type="radio" name="answer" value={value} checked={answer === value} disabled={checked} onChange={() => { setAnswer(value); setError(false) }} /><span>{value}</span></label>)}</div></article>
    <Button className="exercise-check" onClick={checked ? next : check}>{checked ? index === exercises.length - 1 ? 'Завершить' : 'Следующее задание' : 'Проверить ответ'}</Button>
    <div className={`exercise-feedback${checked ? correct ? ' is-correct' : ' is-wrong' : ''}`} aria-live="polite">{error ? 'Сначала выберите вариант ответа.' : checked ? <><strong>{correct ? 'Верно!' : `Правильный ответ — ${exercise.correct}.`}</strong> {exercise.explanation}</> : 'После проверки здесь появится объяснение ошибки и рекомендация, что повторить.'}</div>
  </div>
}

export default function Workspace({ route, go, profile, update }: { route: Route; go: (route: Route) => void; profile: DemoProfile; update: (change: Partial<DemoProfile>) => void }) {
  const role: Role = route.startsWith('/tutor') ? 'tutor' : 'student'
  const [panel, setPanel] = useState<string | null>(null)
  const [mobileNav, setMobileNav] = useState(false)
  const [notice, setNotice] = useState('')
  const [homeworkDone, setHomeworkDone] = useState(false)
  const [materials, setMaterials] = useState([{ title: 'Past Simple', body: 'Past Simple — простое прошедшее время. Используйте его для завершённых действий в прошлом.\n\nI played yesterday.\nI went to the cinema last week.\n\nСлова-подсказки: yesterday, last week, two days ago.' }])
  const [lessonTime, setLessonTime] = useState('17:00')
  useEffect(() => setNotice(''), [route]) // уведомление относится к странице, на которой появилось
  const home = role === 'tutor' ? '/tutor/home' : '/student/home'
  const selected = pages[route] ?? 'Главная'
  const open = (name: string) => { setPanel(name); setMobileNav(false) }
  const navigate = (name: string) => {
    setMobileNav(false)
    if (name === 'Главная') go(home)
    else if (name === 'Задания') go(role === 'tutor' ? '/tutor/homework' : '/student/homework')
    else if (name === 'Материалы' && role === 'tutor') go('/tutor/materials')
    else open(name)
  }
  const notify = (text: string) => setNotice(text)
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    if (panel === 'Новое занятие') setLessonTime(String(values.get('time')))
    if (panel === 'Добавить ученика') update({ student: String(values.get('name')).trim(), subject: String(values.get('subject')).trim() })
    if (panel === 'Создать материал') setMaterials(previous => [...previous, { title: String(values.get('title')).trim(), body: String(values.get('body')).trim() }])
    if (panel === 'Профиль') update({ name: String(values.get('name')).trim() })
    setPanel(null); setNotice('Изменения сохранены в текущем просмотре.')
  }
  return <div className="workspace">
    <header className="workspace-mobile-header"><Logo onClick={() => go('/')} /><button className="icon-button" aria-label="Открыть навигацию кабинета" aria-expanded={mobileNav} onClick={() => setMobileNav(value => !value)}>{mobileNav ? '×' : '☰'}</button></header>
    <aside className={`sidebar${mobileNav ? ' is-open' : ''}`}><Logo onClick={() => go('/')} /><nav aria-label="Кабинет">{navigation.map(item => <button className={selected === item ? 'is-active' : ''} aria-current={selected === item ? 'page' : undefined} key={item} onClick={() => navigate(item)}>{item}</button>)}</nav><div className="sidebar-bottom"><button onClick={() => open('Настройки')}>Настройки</button><button onClick={() => open('Профиль')}>Профиль</button></div></aside>
    <main className="workspace-content">
      {route === '/student/practice' ? <Exercise go={go} onFinish={() => setHomeworkDone(true)} />
        : route === '/tutor/materials' ? <TutorMaterials notify={notify} />
        : route === '/tutor/homework' ? <TutorHomework notify={notify} />
        : route === '/student/homework' ? <StudentHomework notify={notify} /> : <>
        <h1>{role === 'tutor' ? `Добрый день, ${profile.name || 'Мария'}` : `Привет, ${profile.student || 'Анна'}`}</h1>
        <section className="dashboard-section upcoming-section"><h2>{role === 'tutor' ? 'Сегодня' : 'Ближайшее занятие'}</h2><div className="upcoming-card card">{role === 'tutor' ? <div className="tutor-lesson-details"><strong>{lessonTime}</strong><div><h3>{profile.student || 'Анна'} · {profile.subject || 'Английский'}</h3><p>{profile.duration || 60} минут · {profile.format ? profile.format.toLowerCase() : 'онлайн'}</p></div></div> : <div className="student-lesson-details"><h3>22 октября · {lessonTime}</h3><p>{profile.subject || 'Английский'} · {profile.name || 'Мария'} Иванова</p></div>}<Button onClick={() => open(role === 'tutor' ? 'Занятие' : 'Материалы')}>{role === 'tutor' ? 'Открыть занятие' : 'Открыть материалы'}</Button></div></section>
        {role === 'tutor' ? <>
          <section className="dashboard-section review-section"><h2>Нужно проверить</h2><div className="review-grid"><button className="summary-card card" onClick={() => go('/tutor/homework')}><h3>2 домашних задания</h3><p>{profile.student || 'Анна'}, Максим</p></button><button className="summary-card card" onClick={() => open('Расписание')}><h3>Следующее занятие</h3><p>19:00 · Максим · Математика</p></button></div></section>
          <section className="dashboard-section quick-section"><h2>Быстрые действия</h2><div className="quick-actions"><Button variant="secondary" onClick={() => open('Новое занятие')}>+ Занятие</Button><Button variant="secondary" onClick={() => open('Добавить ученика')}>+ Ученик</Button><Button variant="secondary" onClick={() => open('Создать материал')}>Создать материал</Button></div></section>
        </> : <>
          <section className="dashboard-section homework-section"><h2>Домашнее задание</h2><div className="homework-card card"><h3>Past Simple · 8 заданий</h3><p>{homeworkDone ? 'Выполнено · можно повторить' : 'Сдать до 23 октября'}</p><Button onClick={() => go('/student/practice')}>{homeworkDone ? 'Повторить' : 'Начать'}</Button></div></section>
          <section className="dashboard-section progress-section"><h2>Прогресс</h2><div className="progress-card card"><h3>{profile.subject || 'Английский'} · {profile.level || 'B1'}</h3><Progress value={homeworkDone ? 80 : 65} /></div></section>
        </>}
      </>}
      {notice && <div className="notice" role="status">{notice}<button onClick={() => setNotice('')} aria-label="Скрыть уведомление">×</button></div>}
    </main>
    {panel && <Dialog title={panel} onClose={() => setPanel(null)}>
      {panel === 'Новое занятие' ? <form className="dialog-form" onSubmit={save}><label className="field">Ученик<input value={profile.student} readOnly /></label><label className="field">Дата<input type="date" name="date" defaultValue="2026-10-22" required /></label><label className="field">Время<input type="time" name="time" defaultValue={lessonTime} required /></label><Button type="submit">Создать занятие</Button></form>
        : panel === 'Добавить ученика' ? <form className="dialog-form" onSubmit={save}><label className="field">Имя ученика<input name="name" placeholder="Анна" required maxLength={80} /></label><label className="field">Предмет<input name="subject" defaultValue={profile.subject} required maxLength={100} /></label><Button type="submit">Добавить ученика</Button></form>
        : panel === 'Создать материал' ? <form className="dialog-form" onSubmit={save}><label className="field">Название<input name="title" required maxLength={120} /></label><label className="field">Материал<textarea name="body" required rows={7} maxLength={10000} /></label><Button type="submit">Сохранить материал</Button></form>
        : panel === 'Профиль' ? <form className="dialog-form" onSubmit={save}><label className="field">Имя<input name="name" defaultValue={profile.name} required maxLength={80} /></label><Button type="submit">Сохранить</Button><Button variant="text" onClick={() => go('/role')}>Сменить роль</Button></form>
        : panel === 'Материалы' ? <div className="materials-list">{materials.map((material, i) => <article key={i}><h3>{material.title}</h3><p>{material.body}</p></article>)}{role === 'tutor' && <Button onClick={() => setPanel('Создать материал')}>Создать материал</Button>}</div>
        : panel === 'Расписание' || panel === 'Занятие' ? <><article className="dialog-item"><strong>22 октября · {lessonTime}</strong><p>{profile.student} · {profile.subject} · {profile.duration || 60} минут</p></article><article className="dialog-item"><strong>22 октября · 19:00</strong><p>Максим · Математика · 60 минут</p></article><div className="dialog-actions"><Button onClick={() => setPanel('Материалы')}>Открыть материалы</Button>{role === 'tutor' && <Button variant="secondary" onClick={() => setPanel('Новое занятие')}>Назначить занятие</Button>}</div></>
        : panel === 'Ученики' ? <><article className="dialog-item"><strong>{profile.student}</strong><p>{profile.subject} · {profile.level}</p></article><article className="dialog-item"><strong>Максим</strong><p>Математика</p></article>{role === 'tutor' && <Button onClick={() => setPanel('Добавить ученика')}>Добавить ученика</Button>}</>
        : panel === 'Прогресс' ? <><h3>{profile.subject} · {profile.level}</h3><Progress value={homeworkDone ? 80 : 65} /><p className="muted">Повторить: irregular verbs</p><Button variant="secondary" onClick={() => setPanel('Материалы')}>Открыть материалы</Button></>
        : <><p className="muted">Измените базовые параметры вашего рабочего пространства.</p><div className="dialog-actions"><Button variant="secondary" onClick={() => go('/tutor/schedule')}>Длительность и расписание</Button><Button variant="secondary" onClick={() => go('/role')}>Выбрать роль</Button></div></>}
    </Dialog>}
  </div>
}
