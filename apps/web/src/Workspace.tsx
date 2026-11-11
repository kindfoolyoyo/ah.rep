import { useEffect, useState } from 'react'
import type { Dispatch, FormEvent } from 'react'
import { checkAnswer, exercises } from './demo'
import type { Role, Route } from './demo'
import type { Action, AppData, Homework, Lesson } from './store'
import { Button, Dialog, Logo, Progress } from './ui'
import { BoardMaterials, LessonBoard } from './Board'
import { StudentHomework } from './homework/StudentHomework'
import { TutorHomework, TutorMaterials } from './homework/TutorHomework'
import { api as homeworkApi } from './homework/api'
import { useLoad } from './homework/parts'

const pages: Partial<Record<Route, string>> = { '/tutor/homework': 'Задания', '/tutor/materials': 'Материалы', '/student/homework': 'Задания', '/student/practice': 'Задания' }
const navigation = ['Главная', 'Расписание', 'Ученики', 'Задания', 'Материалы', 'Прогресс']
function formatDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
}

function TutorHomeworkSummary({ go }: { go: (route: Route) => void }) {
  const { data, error } = useLoad(() => homeworkApi.tutorHomework())
  const count = data?.reduce((sum, item) => sum + item.counts.submitted, 0)
  return <button className="summary-card card" onClick={() => go('/tutor/homework')}><h3>{count === undefined ? 'Домашние задания' : `ДЗ на проверке: ${count}`}</h3><p>{error || (data ? count ? 'Открыть ответы учеников' : 'Нет непроверенных работ' : 'Загружаем…')}</p></button>
}

function StudentHomeworkSummary({ go }: { go: (route: Route) => void }) {
  const { data, error } = useLoad(() => homeworkApi.studentHomework())
  const pending = data?.filter(item => item.status === 'assigned' || item.status === 'overdue').length
  return <div className="homework-card card"><h3>Домашние задания</h3><p>{error || (pending === undefined ? 'Загружаем…' : pending ? `Нужно выполнить: ${pending}` : 'Новых заданий нет')}</p><Button onClick={() => go('/student/homework')}>Открыть</Button></div>
}

function Exercise({ go, homework, onChange }: { go: (route: Route) => void; homework: Homework; onChange: (change: Partial<Homework>) => void }) {
  const { exerciseIndex: index, answer, checked, done, correctCount } = homework
  const [error, setError] = useState(false)
  const exercise = exercises[index]
  const correct = index === 0 ? checkAnswer(answer).correct : answer === exercise.correct
  const check = () => {
    if (!answer) { setError(true); return }
    if (checked) return
    onChange({ checked: true, correctCount: correctCount + (correct ? 1 : 0) })
  }
  const next = () => {
    if (index === exercises.length - 1) { onChange({ done: true }); return }
    onChange({ exerciseIndex: index + 1, answer: '', checked: false }); setError(false)
  }
  if (done) return <><h1>Домашнее задание выполнено</h1><article className="card completion-card"><h2>Отличная работа!</h2><p>Правильных ответов: {correctCount} из 8.</p><p className="muted">Вы можете вернуться к материалам и повторить Past Simple.</p><Button onClick={() => go('/student/home')}>На главную</Button></article></>
  return <div className="exercise"><h1>Past Simple</h1><p className="exercise-step">Задание {index + 3} из 8</p><article className="exercise-card card"><p className="exercise-instruction">Choose the correct form:</p><h2>{exercise.prompt}</h2><div className="answer-options" role="radiogroup" aria-label="Выберите правильную форму глагола">{exercise.answers.map(value => <label className={`answer-option${checked && value === exercise.correct ? ' answer-option--correct' : ''}${checked && value === answer && !correct ? ' answer-option--wrong' : ''}`} key={value}><input type="radio" name="answer" value={value} checked={answer === value} disabled={checked} onChange={() => { onChange({ answer: value }); setError(false) }} /><span>{value}</span></label>)}</div></article>
    <Button className="exercise-check" onClick={checked ? next : check}>{checked ? index === exercises.length - 1 ? 'Завершить' : 'Следующее задание' : 'Проверить ответ'}</Button>
    <div className={`exercise-feedback${checked ? correct ? ' is-correct' : ' is-wrong' : ''}`} aria-live="polite">{error ? 'Сначала выберите вариант ответа.' : checked ? <><strong>{correct ? 'Верно!' : `Правильный ответ — ${exercise.correct}.`}</strong> {exercise.explanation}</> : 'После проверки здесь появится объяснение ошибки и рекомендация, что повторить.'}</div>
  </div>
}

export default function Workspace({ route, go, data, dispatch }: { route: Route; go: (route: Route) => void; data: AppData; dispatch: Dispatch<Action> }) {
  const role: Role = route.startsWith('/tutor') ? 'tutor' : 'student'
  const [boardLesson, setBoardLesson] = useState<Lesson | null>(null)
  const [panel, setPanel] = useState<string | null>(null)
  const [mobileNav, setMobileNav] = useState(false)
  const [notice, setNotice] = useState('')
  const [formError, setFormError] = useState('')
  const { profile, students, materials } = data
  const homework = data.homework.find(item => item.id === 'homework-anna')!
  const student = students.find(item => item.id === 'anna')!
  const lessons = role === 'tutor' ? data.lessons : data.lessons.filter(item => item.studentId === student.id)
  const lesson = lessons[0]
  const lessonStudent = students.find(item => item.id === lesson?.studentId)
  const nextLesson = lessons[1]
  const nextStudent = students.find(item => item.id === nextLesson?.studentId)
  const changeHomework = (change: Partial<Homework>) => dispatch({ type: 'homework.update', id: homework.id, change })
  const home = role === 'tutor' ? '/tutor/home' : '/student/home'
  useEffect(() => { setNotice(''); setPanel(null) }, [route])
  const selected = pages[route] ?? 'Главная'
  const open = (name: string) => { setFormError(''); setPanel(name); setMobileNav(false) }
  const navigate = (name: string) => {
    setMobileNav(false)
    if (name === 'Главная') go(home)
    else if (name === 'Задания') go(role === 'tutor' ? '/tutor/homework' : '/student/homework')
    else if (name === 'Материалы' && role === 'tutor') go('/tutor/materials')
    else open(name)
  }
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const text = (name: string) => String(values.get(name) ?? '').trim()
    if ((panel === 'Добавить ученика' && (!text('name') || !text('subject'))) || (panel === 'Создать материал' && (!text('title') || !text('body'))) || (panel === 'Профиль' && !text('name'))) { setFormError('Заполните обязательные поля: одних пробелов недостаточно.'); return }
    if (panel === 'Новое занятие') {
      if (!text('date') || !text('time') || !students.some(item => item.id === text('studentId'))) { setFormError('Выберите ученика, дату и время.'); return }
      dispatch({ type: 'lesson.add', lesson: { id: crypto.randomUUID(), studentId: text('studentId'), date: text('date'), time: text('time'), duration: profile.duration || 60, format: profile.format || 'Онлайн' } })
    }
    if (panel === 'Добавить ученика') dispatch({ type: 'student.add', student: { id: crypto.randomUUID(), name: text('name'), subject: text('subject'), level: '' } })
    if (panel === 'Создать материал') dispatch({ type: 'material.add', material: { id: crypto.randomUUID(), title: text('title'), body: text('body') } })
    if (panel === 'Профиль') dispatch({ type: 'profile.update', change: { name: text('name') } })
    if (panel === 'Задания') changeHomework({ feedback: text('feedback') })
    setPanel(null); setNotice('Изменения применены.')
  }
  return <div className="workspace">
    <header className="workspace-mobile-header"><Logo onClick={() => go('/')} /><button className="icon-button" aria-label="Открыть навигацию кабинета" aria-expanded={mobileNav} onClick={() => setMobileNav(value => !value)}>{mobileNav ? '×' : '☰'}</button></header>
    <aside className={`sidebar${mobileNav ? ' is-open' : ''}`}><Logo onClick={() => go('/')} /><nav aria-label="Кабинет">{navigation.map(item => <button className={selected === item ? 'is-active' : ''} aria-current={selected === item ? 'page' : undefined} key={item} onClick={() => navigate(item)}>{item}</button>)}</nav><div className="sidebar-bottom"><button onClick={() => open('Настройки')}>Настройки</button><button onClick={() => open('Профиль')}>Профиль</button></div></aside>
    <main className="workspace-content">
      {route === '/student/practice' ? <Exercise go={go} homework={homework} onChange={changeHomework} />
        : route === '/tutor/materials' ? <><TutorMaterials notify={setNotice} /><BoardMaterials lessons={lessons} role={role} name={profile.name} /></>
        : route === '/tutor/homework' ? <TutorHomework notify={setNotice} />
        : route === '/student/homework' ? <StudentHomework notify={setNotice} /> : <>
        <h1>{role === 'tutor' ? `Добрый день, ${profile.name || 'Мария'}` : `Привет, ${profile.student || 'Анна'}`}</h1>
        <section className="dashboard-section upcoming-section"><h2>Ближайшее занятие</h2><div className="upcoming-card card">{lesson ? <>{role === 'tutor' ? <div className="tutor-lesson-details"><strong>{lesson.time}</strong><div><h3>{lessonStudent?.name} · {lessonStudent?.subject}</h3><p>{formatDate(lesson.date)} · {lesson.duration} минут · {lesson.format.toLowerCase()}</p></div></div> : <div className="student-lesson-details"><h3>{formatDate(lesson.date)} · {lesson.time}</h3><p>{student.subject} · {profile.name || 'Мария'} Иванова</p></div>}<Button onClick={() => setBoardLesson(lesson)}>Открыть занятие</Button></> : <p className="muted">Пока нет назначенных занятий.</p>}</div></section>
        {role === 'tutor' ? <>
          <section className="dashboard-section review-section"><h2>Нужно проверить</h2><div className="review-grid"><TutorHomeworkSummary go={go} /><button className="summary-card card" onClick={() => open('Расписание')}><h3>Следующее занятие</h3><p>{nextLesson ? `${formatDate(nextLesson.date)} · ${nextLesson.time} · ${nextStudent?.name} · ${nextStudent?.subject}` : 'Других занятий пока нет'}</p></button></div></section>
          <section className="dashboard-section quick-section"><h2>Быстрые действия</h2><div className="quick-actions"><Button variant="secondary" onClick={() => open('Новое занятие')}>+ Занятие</Button><Button variant="secondary" onClick={() => open('Добавить ученика')}>+ Ученик</Button><Button variant="secondary" onClick={() => open('Создать материал')}>Создать материал</Button></div></section>
        </> : <>
          <section className="dashboard-section homework-section"><h2>Домашнее задание</h2><StudentHomeworkSummary go={go} /></section>
          <section className="dashboard-section progress-section"><h2>Прогресс</h2><div className="progress-card card"><h3>{student.subject} · {student.level}</h3><Progress value={Math.round(homework.correctCount / 8 * 100)} /><Button variant="text" onClick={() => go('/student/practice')}>Тренировка Past Simple</Button></div></section>
        </>}
      </>}
      {notice && <div className="notice" role="status">{notice}<button onClick={() => setNotice('')} aria-label="Скрыть уведомление">×</button></div>}
    </main>
    {boardLesson && <LessonBoard lesson={boardLesson} role={role} name={role === 'tutor' ? profile.name : student.name} onClose={() => setBoardLesson(null)} onMaterials={() => { setBoardLesson(null); open('Материалы') }} />}
    {panel && <Dialog title={panel} onClose={() => setPanel(null)}>
      {formError && <p className="form-error" role="alert">{formError}</p>}
      {panel === 'Новое занятие' ? <form className="dialog-form" onSubmit={save}><label className="field">Ученик<select name="studentId" defaultValue={student.id} required>{students.map(item => <option value={item.id} key={item.id}>{item.name} · {item.subject}</option>)}</select></label><label className="field">Дата<input type="date" name="date" defaultValue={lesson?.date || '2026-10-22'} required /></label><label className="field">Время<input type="time" name="time" defaultValue={lesson?.time || '17:00'} required /></label><Button type="submit">Создать занятие</Button></form>
        : panel === 'Добавить ученика' ? <form className="dialog-form" onSubmit={save}><label className="field">Имя ученика<input name="name" placeholder="Анна" required maxLength={80} /></label><label className="field">Предмет<input name="subject" defaultValue={profile.subject} required maxLength={100} /></label><Button type="submit">Добавить ученика</Button></form>
        : panel === 'Создать материал' ? <form className="dialog-form" onSubmit={save}><label className="field">Название<input name="title" required maxLength={120} /></label><label className="field">Материал<textarea name="body" required rows={7} maxLength={10000} /></label><Button type="submit">Сохранить материал</Button></form>
        : panel === 'Профиль' ? <form className="dialog-form" onSubmit={save}><label className="field">Имя<input name="name" defaultValue={profile.name} required maxLength={80} /></label><Button type="submit">Сохранить</Button><Button variant="text" onClick={() => go('/role')}>Сменить роль</Button></form>
        : panel === 'Материалы' ? <div className="materials-list"><BoardMaterials lessons={lessons} role={role} name={role === 'tutor' ? profile.name : student.name} />{materials.map(material => <article key={material.id}><h3>{material.title}</h3><p>{material.body}</p></article>)}{role === 'tutor' && <Button onClick={() => open('Создать материал')}>Создать материал</Button>}</div>
        : panel === 'Расписание' || panel === 'Занятие' ? <>{lessons.map(item => { const pupil = students.find(student => student.id === item.studentId); return <article className="dialog-item" key={item.id}><strong>{formatDate(item.date)} · {item.time}</strong><p>{pupil?.name} · {pupil?.subject} · {item.duration} минут</p><Button variant="secondary" onClick={() => { setPanel(null); setBoardLesson(item) }}>Открыть занятие</Button></article> })}{!lessons.length && <p className="muted">Пока нет назначенных занятий.</p>}<div className="dialog-actions"><Button onClick={() => open('Материалы')}>Открыть материалы</Button>{role === 'tutor' && <Button variant="secondary" onClick={() => open('Новое занятие')}>Назначить занятие</Button>}</div></>
        : panel === 'Ученики' ? <>{students.map(item => <article className="dialog-item" key={item.id}><strong>{item.name}</strong><p>{item.subject}{item.level && ` · ${item.level}`}</p></article>)}{role === 'tutor' && <Button onClick={() => open('Добавить ученика')}>Добавить ученика</Button>}</>
        : panel === 'Задания' ? <><article className="dialog-item"><strong>{homework.title}</strong><p>{student.name} · Сдать до {formatDate(homework.dueDate)}</p><p>{homework.done ? `Выполнено · правильных ответов: ${homework.correctCount} из 8` : 'Ещё не завершено'}</p></article>{role === 'student' ? <>{homework.feedback && <article className="dialog-item"><strong>Комментарий преподавателя</strong><p>{homework.feedback}</p></article>}<Button onClick={() => { setPanel(null); go('/student/practice') }}>{homework.done ? 'Посмотреть результат' : 'Продолжить'}</Button></> : <form className="dialog-form" onSubmit={save}><label className="field">Комментарий ученику<textarea name="feedback" defaultValue={homework.feedback} rows={4} placeholder="Напишите обратную связь" maxLength={10000} /></label><Button type="submit">Сохранить комментарий</Button></form>}</>
        : panel === 'Прогресс' ? <><h3>{student.subject} · {student.level}</h3><Progress value={Math.round(homework.correctCount / 8 * 100)} /><p className="muted">Повторить: irregular verbs</p><Button variant="secondary" onClick={() => open('Материалы')}>Открыть материалы</Button></>
        : <><p className="muted">Измените базовые параметры вашего рабочего пространства.</p><div className="dialog-actions"><Button variant="secondary" onClick={() => go('/tutor/schedule')}>Длительность и расписание</Button><Button variant="secondary" onClick={() => go('/role')}>Выбрать роль</Button></div></>}
    </Dialog>}
  </div>
}
