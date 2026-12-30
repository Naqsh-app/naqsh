// Which theme and wallpaper you chose, kept on this computer.
import { useSyncExternalStore } from 'react'
import { ask } from '../bridge'
import { THEMES, WALLS, type Theme, type Wall } from './themes'

interface Look { theme: string; wall: Wall; picture: string | null }
const listeners = new Set<() => void>()
function load(): Look {
  const old = localStorage.getItem('theme') // versions before 0.4 knew only light and dark
  try { return { theme: old === 'light' ? 'paper' : 'lapis', wall: 'stars', picture: null, ...(JSON.parse(localStorage.getItem('look') ?? '{}') as Partial<Look>) } } catch { return { theme: 'lapis', wall: 'stars', picture: null } }
}
let look = load()
export const themeNow = (): Theme => THEMES.find((t) => t.id === look.theme) ?? THEMES[0]!
function paint(): void {
  const { colours, light } = themeNow(), root = document.documentElement
  root.dataset.theme = light ? 'light' : 'dark'
  for (const [name, value] of Object.entries(colours)) root.style.setProperty(`--${name}`, value)
  void ask('app:theme', { light, bar: colours.bar, ink: colours.soft, bg: colours.bg }).catch(() => {})
}
export function setLook(change: Partial<Look>): void {
  look = { ...look, ...change }
  if (!WALLS.some((w) => w.id === look.wall)) look.wall = 'stars'
  try { localStorage.setItem('look', JSON.stringify(look)) } catch { look.picture = null; localStorage.setItem('look', JSON.stringify(look)) }
  paint(); listeners.forEach((run) => run()); window.dispatchEvent(new Event('theme'))
}
export const useLook = (): Look => useSyncExternalStore((run) => { listeners.add(run); return () => listeners.delete(run) }, () => look)
/** The next theme with the other brightness: what "light or dark" means now. */
export const flip = (): void => setLook({ theme: themeNow().light ? 'lapis' : 'saffron' })
paint()

/** Makes a picture small enough to keep, so it never has to be read from its place again. */
export async function pictureFrom(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file), scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.82)
}
