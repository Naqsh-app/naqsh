// Models, connections and chats.
import { app } from 'electron'
import { startAuto } from './auto'
import { chatsBusy, startChats, stopChats } from './chats'
import { startConnections } from './connect'

export { call } from './library'
export function startAi(): void {
  startAuto()
  startConnections()
  startChats()
  let waited = false
  app.on('before-quit', (event) => {
    if (waited || !chatsBusy()) return
    waited = true
    event.preventDefault()
    void Promise.race([stopChats(), new Promise((later) => setTimeout(later, 5000))]).finally(() => app.quit())
  })
}
