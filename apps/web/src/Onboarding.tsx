import { useState } from 'react'
import type { FormEvent } from 'react'
import { goals, preferences, togglePreference } from './demo'
import type { Route } from './demo'
import { Button, Logo } from './ui'

export type DemoProfile = { name: string; subject: string; format: string; duration: number | null; student: string; level: string; week: string[]; goal: string; preferences: string[] }

const titles: Record<string, [string, string, string]> = {
  '/role': ['Как вы будете использовать REP?', 'Выберите роль — интерфейс и сценарии будут разными.', '1/1'],
  '/tutor/about': ['Расскажите немного о себе', 'Это поможет настроить рабочее пространство.', '1/3'],
  '/tutor/schedule': ['Настройте базовые параметры', 'Можно изменить позже в настройках.', '2/3'],
  '/tutor/student': ['Добавьте первого ученика', 'После этого можно сразу назначить занятие и отправить приглашение.', '3/3'],
  '/student/invite': ['Вас приглашает преподаватель', '', '1/3'],
  '/student/goal': ['Какая у вас цель?', 'Можно выбрать один вариант.', '2/3'],
  '/student/preferences': ['Что помогает вам учиться?', 'Выберите несколько — это можно поменять позже.', '3/3'],
}

export default function Onboarding({ route, go, profile, update }: { route: Route; go: (route: Route) => void; profile: DemoProfile; update: (change: Partial<DemoProfile>) => void }) {
  const [error, setError] = useState('')
  const [title, subtitle, step] = titles[route]
  const submit = (event: FormEvent, next: Route) => { event.preventDefault(); go(next) }
  return <div className="onboarding">
    <header className="onboarding-header"><Logo onClick={() => go('/')} /><span>{step}</span></header>
    <main><div className="onboarding-intro"><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>
      {route === '/role' && <div className="role-grid wizard-content">
        <article className="role-card card"><h2>Я репетитор</h2><p>Веду учеников, занятия, материалы и домашние<br className="role-description-break" /> задания.</p><div className="role-tags"><span>Расписание</span><span>Ученики</span><span>ДЗ</span></div><Button onClick={() => go('/tutor/about')}>Продолжить</Button></article>
        <article className="role-card card"><h2>Я ученик</h2><p>Учусь, выполняю задания и вижу свой прогресс.</p><div className="role-tags"><span>Занятия</span><span>Материалы</span><span>Прогресс</span></div><Button onClick={() => go('/student/invite')}>Продолжить</Button></article>
      </div>}

      {route === '/tutor/about' && <form className="wizard-content about-form" onSubmit={event => submit(event, '/tutor/schedule')}>
        <label className="field">Имя<input value={profile.name} onChange={event => update({ name: event.target.value })} placeholder="Мария" maxLength={80} required /></label>
        <label className="field">Что вы преподаёте?<input value={profile.subject} onChange={event => update({ subject: event.target.value })} placeholder="Например, английский" maxLength={100} /></label>
        <fieldset className="format-field"><legend>Формат занятий</legend><div className="chips">{['Онлайн', 'Офлайн', 'Оба'].map(format => <button type="button" className="chip" aria-pressed={profile.format === format} key={format} onClick={() => update({ format })}>{format}</button>)}</div></fieldset>
        <div className="wizard-actions"><Button type="submit">Продолжить</Button><Button variant="secondary" onClick={() => go('/tutor/schedule')}>Пропустить</Button></div>
      </form>}

      {route === '/tutor/schedule' && <form className="wizard-content schedule-form" onSubmit={event => submit(event, '/tutor/student')}>
        <fieldset className="duration-field"><legend>Обычная длительность занятия</legend><div className="chips">{[45, 60, 90].map(duration => <button type="button" className="chip" key={duration} aria-pressed={profile.duration === duration} onClick={() => update({ duration })}>{duration} мин</button>)}</div></fieldset>
        <fieldset className="availability-field"><legend>Когда обычно работаете?</legend><div className="availability-rows">{['ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ'].map((day, i) => <label key={day}><span>{day}</span><input aria-label={`Рабочее время: ${day}`} placeholder="Не выбрано" value={profile.week[i]} onChange={event => update({ week: profile.week.map((value, index) => index === i ? event.target.value : value) })} /></label>)}</div></fieldset>
        <div className="wizard-actions"><Button type="submit">Продолжить</Button><Button variant="secondary" onClick={() => go('/tutor/student')}>Настроить позже</Button></div>
      </form>}

      {route === '/tutor/student' && <form className="wizard-content add-student-form" onSubmit={event => submit(event, '/tutor/home')}>
        <label className="field">Имя ученика<input value={profile.student} onChange={event => update({ student: event.target.value })} placeholder="Анна" required maxLength={80} /></label>
        <label className="field">Предмет<input value={profile.subject} onChange={event => update({ subject: event.target.value })} placeholder="Английский" maxLength={100} required /></label>
        <label className="field">Уровень (необязательно)<input value={profile.level} onChange={event => update({ level: event.target.value })} placeholder="B1" maxLength={30} /></label>
        <div className="wizard-actions"><Button type="submit">Добавить ученика</Button><Button variant="secondary" onClick={() => go('/tutor/home')}>Сделаю позже</Button></div>
      </form>}

      {route === '/student/invite' && <article className="invite-card card"><h2>{profile.name || 'Мария'} Иванова</h2><p>{profile.subject || 'Английский'} язык</p><p className="invite-date">Следующее занятие: 22 октября · 17:00</p><Button onClick={() => go('/student/goal')}>Присоединиться</Button></article>}

      {route === '/student/goal' && <form className="wizard-content goal-form" onSubmit={event => { event.preventDefault(); if (!profile.goal) { setError('Выберите вашу цель.'); return } go('/student/preferences') }}>
        <div className="goal-options" role="radiogroup" aria-label="Ваша цель">{goals.map(goal => <label className="goal-option card" key={goal}><input type="radio" name="goal" value={goal} checked={profile.goal === goal} onChange={() => { update({ goal }); setError('') }} /><span>{goal}</span></label>)}</div>
        {error && <p className="form-error" role="alert">{error}</p>}<div className="wizard-actions"><Button type="submit">Продолжить</Button></div>
      </form>}

      {route === '/student/preferences' && <div className="wizard-content preferences-form"><div className="preference-grid">{preferences.map(item => <button className="chip" key={item} aria-pressed={profile.preferences.includes(item)} onClick={() => update({ preferences: togglePreference(profile.preferences, item) })}>{item}</button>)}</div><div className="wizard-actions"><Button onClick={() => go('/student/home')}>Перейти в REP</Button><Button variant="secondary" onClick={() => go('/student/home')}>Пропустить</Button></div></div>}
    </main>
  </div>
}
