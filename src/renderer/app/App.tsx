import { useEffect, useRef, useState } from 'react'
import { on, platform } from '../bridge'
import { openLast, runCommand } from './commands'
import { Palette } from './Palette'
import { listen, useApp } from './store'
import '../look/look'
import '../look/look.css'
import { useModels } from '../chat/ModelPicker'
import { Welcome } from './Welcome'
import { Workbench } from './Workbench'

document.documentElement.dataset.platform = platform

export function App() {
  const workspace = useApp((s) => s.workspace)
  const toasts = useApp((s) => s.toasts)
  const [palette, setPalette] = useState(false)
  const { models, current, loaded } = useModels()
  const [welcome, show] = useState(() => !localStorage.getItem('welcomed')) // the first launch, until a model is connected or the user goes on without one
  const setWelcome = (on: false): void => { localStorage.setItem('welcomed', 'yes'); show(on) }
  const started = useRef(false)
  useEffect(() => { if (loaded && !started.current) { started.current = true; if (models.length) setWelcome(false) } }, [loaded, models.length])
  useEffect(listen, [])
  // The app opens in its main window, with the project you had open last.
  const [ready, setReady] = useState(false), asked = useRef(false)
  const waits = !loaded || welcome
  useEffect(() => { if (!waits && !asked.current) { asked.current = true; void openLast().finally(() => setReady(true)) } }, [waits])
  useEffect(() => on('menu', ({ action }) => (action === 'palette' ? setPalette((p) => !p) : runCommand(action))), [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const id = e.key === 'F5' ? 'run' : e.ctrlKey || e.metaKey ? { '\\': 'split', '`': 'terminal' }[e.key] : undefined
      if (id) { e.preventDefault(); if (!e.repeat) runCommand(id) } // then the menu does not do it a second time
    }
    const show = () => setPalette(true)
    window.addEventListener('keydown', key); window.addEventListener('show-palette', show)
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('show-palette', show) }
  }, [])
  return (
    <>
      {!loaded ? null : !workspace && welcome ? <Welcome connected={models.length > 0} model={models.find((m) => m.ref === current)?.name ?? null} next={() => setWelcome(false)} />
        : workspace || ready ? <Workbench key={workspace?.folder ?? ''} /> : <div className="titlebar" />}
      {palette && <Palette close={() => setPalette(false)} />}
      <div className="toasts" aria-live="polite">{toasts.map((t) => <div key={t.id} className={`toast ${t.bad ? 'is-bad' : ''}`}>{t.text}</div>)}</div>
    </>
  )
}
