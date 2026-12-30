// The only door between the window and the computer.
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Bridge } from '@shared/api'

const bridge: Bridge = {
  ask: async (name: string, input?: unknown) => {
    const reply = await ipcRenderer.invoke('ask', name, input)
    if (reply.error !== undefined) throw new Error(reply.error)
    return reply.value
  },
  on: (name, listener) => {
    const handler = (_: unknown, event: unknown) => listener(event as never)
    ipcRenderer.on(`event:${name}`, handler)
    return () => ipcRenderer.removeListener(`event:${name}`, handler)
  },
  pathOf: (file) => webUtils.getPathForFile(file),
  platform: process.platform as Bridge['platform'],
}
contextBridge.exposeInMainWorld('naqsh', bridge)
