import { useEffect, useState } from 'react'
import Landing from './Landing'
import Onboarding from './Onboarding'
import type { DemoProfile } from './Onboarding'
import Workspace from './Workspace'
import { readRoute } from './demo'
import type { Route } from './demo'

const workspaceRoutes: Route[] = ['/tutor/home', '/tutor/materials', '/tutor/homework', '/student/home', '/student/homework', '/student/practice']

export default function App() {
  const [route, setRoute] = useState(() => readRoute(window.location.hash))
  // shortcut: demo data lives in memory; replace with API queries when the backend is ready.
  const [profile, setProfile] = useState<DemoProfile>({ name: 'Мария', subject: '', format: '', duration: null, student: 'Анна', level: 'B1', week: ['10:00 — 18:00', '10:00 — 18:00', '', '10:00 — 18:00', '10:00 — 18:00'], goal: '', preferences: [] })
  const update = (change: Partial<DemoProfile>) => setProfile(previous => ({ ...previous, ...change }))
  const go = (next: Route) => { window.location.hash = next }
  useEffect(() => {
    const change = () => { setRoute(readRoute(window.location.hash)); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  if (route === '/') return <Landing go={go} />
  if (workspaceRoutes.includes(route)) return <Workspace route={route} go={go} profile={profile} update={update} />
  return <Onboarding key={route} route={route} go={go} profile={profile} update={update} />
}
