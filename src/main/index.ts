// NAQSH's main process: one window, no web server. The window can only reach what bus.ts offers.
import { join, normalize, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, protocol, session, shell } from 'electron'
import { startAi } from './ai'
import { startBuildLog } from './build-log'
import { answer, handle, setPage, tell } from './bus'
import { startCheck } from './code/check'
import { startTerminals } from './code/terminal'
import { startGuides } from './guides'
import { bookFile, startLibrary } from './library'
import { moveSettings } from './move-in'
import { startPapers } from './papers'
import { startRecall } from './recall'
import { startShelf } from './shelf'
import { startVoice } from './voice'
import { startWeb } from './web'
import { startWorkspace } from './workspace'

const DEV = (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) || undefined // an installed app shows its own page and no other
const ownPage = (url: string): boolean => `${url}/`.startsWith(DEV ? `${new URL(DEV).origin}/` : 'app://naqsh/')
if (process.env.NAQSH_USER_DATA) app.setPath('userData', process.env.NAQSH_USER_DATA) // tests use their own
else try { moveSettings(join(app.getPath('appData'), 'VSPrompt'), app.getPath('userData')) } catch (error) { console.error('old settings could not be moved:', error) }
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: 'naqsh-book', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
])

const POLICY = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'", "font-src 'self' data: blob:",
  "img-src 'self' data: blob: https://covers.openlibrary.org", "connect-src 'self' naqsh-book: blob:", "worker-src 'self' blob:",
  "media-src blob:", "frame-src blob:", "base-uri 'none'", "form-action 'none'",
].join('; ')

function serveFiles(): void {
  const root = join(import.meta.dirname, '../renderer')
  protocol.handle('app', async (request) => {
    const path = normalize(decodeURIComponent(new URL(request.url).pathname)).replace(/^[\\/]+/, '') || 'index.html'
    const file = join(root, path)
    if (!file.startsWith(root + sep)) return new Response('not found', { status: 404 })
    const reply = await net.fetch(pathToFileURL(file).href).catch(() => new Response('not found', { status: 404 }))
    const headers = new Headers(reply.headers)
    headers.set('Content-Security-Policy', POLICY)
    return new Response(reply.body, { status: reply.status, headers })
  })
  protocol.handle('naqsh-book', async (request) => {
    const file = bookFile(new URL(request.url).pathname.slice(1))
    if (!file) return new Response('not found', { status: 404 })
    const reply = await net.fetch(pathToFileURL(file).href, { headers: request.headers })
    const headers = new Headers(reply.headers)
    headers.set('Access-Control-Allow-Origin', '*')
    return new Response(reply.body, { status: reply.status, headers })
  })
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1500, height: 950, minWidth: 860, minHeight: 560, show: false, backgroundColor: '#10192b', title: 'NAQSH',
    titleBarStyle: 'hidden', titleBarOverlay: process.platform === 'darwin' ? true : { color: '#0c1424', symbolColor: '#a9b5d0', height: 37 },
    webPreferences: { preload: join(import.meta.dirname, '../preload/index.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
  })
  setPage(window.webContents)
  window.once('ready-to-show', () => window.show())
  window.on('closed', () => setPage(null))
  // The window shows our own page and nothing else. Links go to your browser.
  window.webContents.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: 'deny' } })
  window.webContents.on('will-navigate', (event, url) => { if (!DEV || !url.startsWith(DEV)) { event.preventDefault(); openOutside(url) } })
  // When the page itself dies (out of memory, a broken graphics driver), start it again instead of showing an empty window.
  let last = 0
  window.webContents.on('render-process-gone', (_, { reason }) => {
    console.error('the window stopped:', reason)
    if (reason === 'clean-exit' || Date.now() - last < 10_000) return // twice in a row: it would only go on like this
    last = Date.now()
    window.webContents.reload()
  })
  // Some broken books keep the page busy for ever. Then you can start it again, without losing the app.
  let asking = false
  window.on('unresponsive', () => {
    if (asking) return
    asking = true
    void dialog.showMessageBox(window, { type: 'warning', message: 'NAQSH does not answer.', detail: 'A book may be too much for it. You can wait, or start the window again. What you wrote in the last seconds may be lost.', buttons: ['Wait', 'Start again'], defaultId: 0, cancelId: 0 })
      .then(({ response }) => { asking = false; if (response === 1) { last = 0; window.webContents.forcefullyCrashRenderer() } })
  })
  void window.loadURL(DEV ?? 'app://naqsh/index.html')
}
function openOutside(url: string): void {
  if (/^https:\/\//.test(url)) void shell.openExternal(url)
}

function buildMenu(): void {
  const act = (label: string, action: string, accelerator?: string) => ({ label, accelerator, click: () => tell('menu', { action }) })
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
    { label: 'File', submenu: [act('New project', 'new-project', 'CmdOrCtrl+Shift+N'), act('Open project...', 'open-project', 'CmdOrCtrl+O'), act('Add books...', 'add-books'),
      act('New note', 'new-note', 'CmdOrCtrl+N'), act('Save', 'save', 'CmdOrCtrl+S'), act('Close tab', 'close-tab', 'CmdOrCtrl+W'), { type: 'separator' }, { role: 'quit' }] },
    { role: 'editMenu' },
    { label: 'Go', submenu: [act('Go to anything...', 'palette', 'CmdOrCtrl+P'), act('Find in page', 'find', 'CmdOrCtrl+F'), act('Search all books and notes', 'search', 'CmdOrCtrl+Shift+F'),
      act('Graph', 'graph', 'CmdOrCtrl+G'), act('Chat', 'chat', 'CmdOrCtrl+L'), act('Dictate', 'dictate', 'CmdOrCtrl+D'), act('Settings', 'settings', 'CmdOrCtrl+,')] },
    { label: 'Run', submenu: [act('Run this file', 'run', 'F5'), act('New terminal', 'new-terminal', 'CmdOrCtrl+Shift+`')] },
    { label: 'View', submenu: [act('Left panel', 'toggle-left', 'CmdOrCtrl+B'), act('Chat panel', 'toggle-right', 'CmdOrCtrl+J'), act('Terminal', 'terminal', 'CmdOrCtrl+`'), { role: 'togglefullscreen' }, { role: 'toggleDevTools' }] },
  ]))
}

if (!process.env.NAQSH_USER_DATA && !app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { const [window] = BrowserWindow.getAllWindows(); window?.restore(); window?.focus() })
  // We check no spelling. Without this, each session asks Google for a dictionary when the app starts.
  app.on('session-created', (made) => { made.setSpellCheckerLanguages([]); made.setSpellCheckerEnabled(false) })
  void app.whenReady().then(() => {
    serveFiles()
    // Only the microphone, and writing to the clipboard when you press Copy, only for our own page and never for a book inside it.
    session.defaultSession.setPermissionRequestHandler((_, permission, allow, details) => allow(details.isMainFrame && ownPage(details.requestingUrl)
      && (permission === 'clipboard-sanitized-write' || (permission === 'media' && !('mediaTypes' in details && details.mediaTypes?.includes('video'))))))
    session.defaultSession.setPermissionCheckHandler((_, permission, origin, details) => details.isMainFrame && ownPage(origin)
      && (permission === 'clipboard-sanitized-write' || (permission === 'media' && details.mediaType !== 'video')))
    session.defaultSession.on('will-download', (event) => event.preventDefault()) // the page never saves files by itself; main does
    startWorkspace(); startLibrary(); startBuildLog(); startAi(); startVoice(); startGuides(); startShelf(); startPapers(); startWeb(); startRecall(); startCheck(); startTerminals()
    answer('app:external', ({ url }) => openOutside(url))
    answer('app:version', () => app.getVersion())
    answer('app:theme', ({ light, bar, ink, bg }) => {
      if (![bar, ink, bg].every((c) => /^#[0-9a-f]{6}$/i.test(c))) return
      const [window] = BrowserWindow.getAllWindows()
      if (process.platform !== 'darwin') window?.setTitleBarOverlay({ color: bar, symbolColor: ink, height: 37 })
      window?.setBackgroundColor(bg)
      nativeTheme.themeSource = light ? 'light' : 'dark'
    })
    ipcMain.handle('ask', (event, name: string, input: unknown) =>
      event.senderFrame === event.sender.mainFrame && ownPage(event.senderFrame.url) ? handle(name, input) : { error: 'not allowed' })
    buildMenu()
    createWindow()
    app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow() })
  })
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
}
