import { useEffect, useRef, useState } from 'react'
import { Button, Dialog, Logo, Progress } from './ui'
import type { Role, Route } from './demo'

const navigation = [
  ['Главная', 'top'], ['Возможности', 'features'], ['Для репетиторов', 'tutors'],
  ['Для учеников', 'students'], ['Как это работает', 'how'], ['FAQ', 'faq'],
] as const
const features = [
  ['Вести занятия', 'Расписание, ученики и занятия — в одном рабочем пространстве.', 'Занятия', 'Планирование и история'],
  ['Работать с материалами', 'Храните PDF, заметки, карточки и материалы рядом с учеником.', 'Материалы', 'Все темы в одном месте'],
  ['Давать и проверять ДЗ', 'Задания, результаты и ошибки — без бесконечных переписок.', 'Домашка', 'Задания и ошибки'],
  ['Следить за прогрессом', 'Видно слабые темы и динамику, чтобы понимать, что делать дальше.', 'Прогресс', 'Слабые темы и динамика'],
]
const tutorBenefits = ['Добавляйте учеников', 'Планируйте занятия', 'Храните материалы', 'Назначайте ДЗ', 'Отслеживайте прогресс', 'Используйте AI в подготовке']
const studentBenefits = ['Ближайшие занятия', 'Материалы по темам', 'Домашние задания', 'Проверка ошибок', 'Повторение слабых тем', 'Прогресс обучения']
const steps = {
  tutor: ['Регистрация', 'Добавить ученика', 'Создать занятие', 'Дать ДЗ', 'Посмотреть прогресс'],
  student: ['Присоединиться', 'Открыть занятие', 'Посмотреть материалы', 'Выполнить ДЗ', 'Увидеть прогресс'],
}

function MobileMenu({ onClose, onSection, login }: { onClose: () => void; onSection: (id: string) => void; login: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const menu = ref.current!
    const previous = document.body.style.overflow
    menu.showModal()
    document.body.style.overflow = 'hidden'
    return () => { menu.close(); document.body.style.overflow = previous }
  }, [])
  return <dialog ref={ref} className="mobile-menu" aria-label="Главное меню" onClose={event => { if (!event.currentTarget.open) onClose() }}>
    <div className="mobile-menu-panel">
      <Logo onClick={() => { onClose(); onSection('top') }} />
      <nav aria-label="Навигация по сайту">{navigation.map(([label, id]) => <button key={id} onClick={() => { onClose(); onSection(id) }}>{label}</button>)}</nav>
      <div className="mobile-menu-account"><button onClick={() => { onClose(); login() }}>Войти</button><Button onClick={() => location.hash = '/connections'}>Регистрация</Button></div>
      <button className="mobile-menu-bottom" onClick={onClose}>Закрыть меню</button>
    </div>
    <button className="icon-button mobile-menu-close" onClick={onClose} aria-label="Закрыть меню">×</button>
  </dialog>
}

export default function Landing({ go }: { go: (route: Route) => void }) {
  const [menu, setMenu] = useState(false)
  const [dialog, setDialog] = useState<string | null>(null)
  const start = (role: Role) => go(role === 'tutor' ? '/tutor/about' : '/student/invite')
  const section = (id: string) => {
    if (id === 'faq' || (id === 'how' && window.innerWidth <= 760)) { setDialog(id); return }
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })
  }
  return <div className="landing" id="top">
    <header className="landing-header">
      <Logo onClick={() => section('top')} />
      <nav className="desktop-navigation" aria-label="Навигация по сайту">{navigation.filter(([, id]) => id !== 'how').map(([label, id]) => <button key={id} onClick={() => section(id)}>{label}</button>)}</nav>
      <div className="landing-account"><Button variant="secondary" onClick={() => setDialog('login')}>Войти</Button><Button onClick={() => location.hash = '/connections'}>Регистрация</Button></div>
      <button className="icon-button hamburger" aria-label="Открыть меню" onClick={() => setMenu(true)}>☰</button>
    </header>

    <main className="landing-content">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <h1 id="hero-title"><span className="desktop-copy">Учиться и преподавать<br />в одном месте</span><span className="mobile-copy">Учиться и<br />преподавать<br />в одном месте</span></h1>
          <p className="hero-description"><span className="desktop-copy">REP объединяет расписание, материалы, домашние задания и прогресс — без хаоса в чатах, таблицах и разных сервисах.</span><span className="mobile-copy">Расписание, материалы, ДЗ и прогресс — без хаоса в разных сервисах.</span></p>
          <div className="hero-actions"><Button onClick={() => start('tutor')}>Я репетитор</Button><Button variant="secondary" onClick={() => start('student')}>Я ученик</Button></div>
          <button className="hero-more" onClick={() => section('features')}>Узнать больше ↓</button>
        </div>
        <div className="hero-preview card desktop-copy">
          <h2>Сегодня</h2>
          <button className="preview-lesson card" onClick={() => go('/tutor/home')}><strong>17:00 · Анна · Английский</strong><span>Открыть занятие →</span></button>
          <div className="hero-preview-stats"><div className="card"><strong>2 ДЗ</strong><span>на проверке</span></div><div className="card"><strong>Прогресс</strong><span>+12% за месяц</span></div></div>
        </div>
        <div className="hero-mobile-preview card mobile-copy"><h2>Сегодня</h2><button onClick={() => go('/student/home')}>17:00 · Английский</button><p>Мария Иванова</p><Progress value={68} /><span>Прогресс за месяц</span></div>
      </section>

      <section className="features-section" id="features" aria-labelledby="features-title"><h2 id="features-title"><span className="desktop-copy">Что можно делать в REP</span><span className="mobile-copy">Возможности</span></h2><div className="feature-grid">{features.map(([title, description, mobileTitle, mobileDescription]) => <article className="feature-card card" key={title}><h3><span className="desktop-copy">{title}</span><span className="mobile-copy">{mobileTitle}</span></h3><p><span className="desktop-copy">{description}</span><span className="mobile-copy">{mobileDescription}</span></p></article>)}</div></section>

      <section className="audience-card card" id="tutors" aria-labelledby="tutors-title">
        <div className="audience-copy"><h2 id="tutors-title">Для репетиторов</h2><p className="desktop-copy">Меньше рутины вокруг занятий — больше времени на преподавание.</p><p className="mobile-copy">Ученики, расписание, материалы и ДЗ.</p><ul className="benefit-list">{tutorBenefits.map(item => <li key={item}>{item}</li>)}</ul><Button className="desktop-copy" onClick={() => start('tutor')}>Начать как репетитор</Button><Button className="mobile-copy" variant="secondary" onClick={() => setDialog('tutors')}>Подробнее</Button></div>
        <div className="audience-preview card desktop-copy"><h3>Карточка ученика</h3><p>Анна · Английский · B1</p><div className="preview-divider" /><div className="student-preview-details"><div><span>Следующее занятие</span><p>Сегодня · 17:00</p></div><div><span>Домашнее задание</span><p>2 / 8 выполнено</p></div></div><span className="preview-progress-label">Прогресс</span><Progress value={53} /></div>
      </section>

      <section className="audience-card card" id="students" aria-labelledby="students-title">
        <div className="audience-copy"><h2 id="students-title">Для учеников</h2><p className="desktop-copy">Все занятия, материалы и задания под рукой — и всегда понятно, что повторить.</p><p className="mobile-copy">Занятия, материалы, ошибки и прогресс.</p><ul className="benefit-list">{studentBenefits.map(item => <li key={item}>{item}</li>)}</ul><Button className="desktop-copy" onClick={() => start('student')}>Начать как ученик</Button><Button className="mobile-copy" variant="secondary" onClick={() => setDialog('students')}>Подробнее</Button></div>
        <div className="audience-preview homework-preview card desktop-copy"><h3>Домашнее задание</h3><p>Past Simple · 8 заданий</p><Button onClick={() => go('/student/homework')}>Начать</Button><span className="preview-progress-label">Прогресс</span><Progress value={47} /><p className="repeat-topic">Повторить: irregular verbs</p></div>
      </section>

      <section className="how-section desktop-copy" id="how" aria-labelledby="how-title"><h2 id="how-title">Как это работает</h2>{(['tutor', 'student'] as const).map(role => <div className="how-group" key={role}><h3>{role === 'tutor' ? 'Репетитор' : 'Ученик'}</h3><ol className="steps">{steps[role].map((step, i) => <li className="card" key={step}><span>{i + 1}</span>{step}</li>)}</ol></div>)}</section>
    </main>

    <footer className="landing-footer"><Logo onClick={() => section('top')} /><nav aria-label="Навигация внизу страницы"><button className="desktop-copy" onClick={() => section('top')}>О проекте</button><button className="desktop-copy" onClick={() => section('tutors')}>Для репетиторов</button><button className="desktop-copy" onClick={() => section('students')}>Для учеников</button><button onClick={() => setDialog('faq')}>FAQ</button></nav><div><button onClick={() => setDialog('login')}>Войти</button><button onClick={() => location.hash = '/connections'}>Регистрация</button></div></footer>

    {menu && <MobileMenu onClose={() => setMenu(false)} onSection={section} login={() => setDialog('login')} />}
    {dialog && <Dialog title={dialog === 'login' ? 'Войти в REP' : dialog === 'faq' ? 'Частые вопросы' : dialog === 'how' ? 'Как это работает' : dialog === 'tutors' ? 'Для репетиторов' : 'Для учеников'} onClose={() => setDialog(null)}>
      {dialog === 'login' ? <><Button onClick={() => { location.hash = '/connections' }}>Войти по почте</Button><p className="muted">Или посмотрите демоверсию без входа.</p><div className="dialog-actions"><Button onClick={() => go('/tutor/home')}>Я репетитор</Button><Button variant="secondary" onClick={() => go('/student/home')}>Я ученик</Button></div></> : dialog === 'faq' ? <div className="faq"><details open><summary>Как присоединиться к преподавателю?</summary><p>Откройте приглашение преподавателя и нажмите «Присоединиться».</p></details><details><summary>Где искать материалы и задания?</summary><p>Они находятся в вашем кабинете, в разделах «Материалы» и «Задания».</p></details><details><summary>Как начать пользоваться REP?</summary><p>Выберите свою роль и пройдите несколько коротких шагов.</p></details></div> : dialog === 'how' ? <>{(['tutor', 'student'] as const).map(role => <div key={role}><h3>{role === 'tutor' ? 'Репетитор' : 'Ученик'}</h3><ol className="dialog-list">{steps[role].map(item => <li key={item}>{item}</li>)}</ol></div>)}</> : <><ul className="dialog-list">{(dialog === 'tutors' ? tutorBenefits : studentBenefits).map(item => <li key={item}>{item}</li>)}</ul><Button onClick={() => start(dialog === 'tutors' ? 'tutor' : 'student')}>Начать</Button></>}
    </Dialog>}
  </div>
}
