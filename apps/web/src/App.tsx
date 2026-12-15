import { LessonRoom } from './homework/LessonRoom'
import { HomeworkContext } from './homework/api'
import { persistentDemoApi } from './homework/storage'
import Connections from './Connections'
import { useEffect, useReducer, useState } from 'react'
import Landing from './Landing'
import Onboarding from './Onboarding'
import { loadData, reducer, saveData } from './store'
import type { DemoProfile } from './store'
import Workspace from './Workspace'
import { readRoute } from './demo'
import type { Route } from './demo'

const workspaceRoutes: Route[] = ['/tutor/home', '/tutor/materials', '/tutor/homework', '/student/home', '/student/homework', '/student/practice']

export default function App() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const sync = () => setHash(location.hash)
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  const lesson = /^#\/lessons\/([a-f0-9-]{36})$/i.exec(hash)
  if (lesson) return <LessonRoom key={lesson[1]} id={lesson[1]} />
  if (hash === '#/connections/homework') return <Connections key={hash} token="" student={false} homework />
  if (hash === '#/connections/lessons') return <Connections key={hash} token="" student={false} schedule />
  if (/^#\/connections(\/(student|tutor))?$/.test(hash) || hash.startsWith('#/invite/')) {
    return <Connections key={hash} token={hash.startsWith('#/invite/') ? hash.slice(9) : ''} student={hash === '#/connections/student'} />
  }
  if (import.meta.env.DEV) return <DemoApp />
  return <Connections key={hash} token="" student={false} />
}

function DemoApp() {
  const [route, setRoute] = useState(() => readRoute(window.location.hash))
  const [demoApi] = useState(() => persistentDemoApi(() => loadData().data))
  const [loaded] = useState(() => loadData())
  const [data, dispatch] = useReducer(reducer, loaded.data)
  const [storageError, setStorageError] = useState(loaded.error)
  const update = (change: Partial<DemoProfile>) => dispatch({ type: 'profile.update', change })
  // shortcut: browser storage is for a single active demo tab; use the backend for concurrent users.
  useEffect(() => {
    if (loaded.writable) setStorageError(saveData(data))
  }, [data, loaded.writable])
  const go = (next: Route) => { window.location.hash = next }
  useEffect(() => {
    const change = () => { setRoute(readRoute(window.location.hash)); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  const screen = route === '/' ? <Landing go={go} />
    : workspaceRoutes.includes(route) ? <HomeworkContext.Provider value={demoApi}><Workspace route={route} go={go} data={data} dispatch={dispatch} /></HomeworkContext.Provider>
    : <Onboarding key={route} route={route} go={go} profile={data.profile} update={update} />
  return <>{screen}{storageError && <div className="storage-warning" role="alert">{storageError}</div>}</>
}
