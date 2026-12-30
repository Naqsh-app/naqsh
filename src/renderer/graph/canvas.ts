// Draws the graph on a canvas and moves things around. React only tells it what to show and hears what you point at.
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type ForceManyBody, type Simulation } from 'd3-force'
import { select } from 'd3-selection'
import { zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3-zoom'
import type { Graph } from '@shared/api'
import { arrange, groupOf, neighbourTo, wrap, type Direction, type Dot, type Group, type Line, type Scene, type Spots } from './layout'

export interface Kept { spots: Spots; view?: [number, number, number] }
export interface Pointed { dot: Dot; x: number; y: number } // where it is on the canvas
interface Hooks { point(at: Pointed | null, by: 'mouse' | 'keys'): void; open(dot: Dot): void; keep(state: Kept): void }

// One quiet colour for each area. They only have to differ from their neighbours, so eight are enough.
const AREAS = ['#7d5a9e', '#3f7f8c', '#9a7a35', '#4f8a5a', '#a05a6c', '#4c6fae', '#8a6a4a', '#5e8f86']
const RADIUS: Record<Group, number> = { step: 9, explained: 5, read: 3.6, new: 3.2, note: 4.4, book: 6, file: 3.6 }
const SLOW = matchMedia('(prefers-reduced-motion: reduce)')

export class GraphCanvas {
  private scene: Scene = { dots: [], lines: [], areas: [], near: new Map() }
  private shown: Dot[] = []
  private view: ZoomTransform = zoomIdentity
  private readonly zoom: ZoomBehavior<HTMLCanvasElement, unknown>
  private readonly pen: CanvasRenderingContext2D
  private readonly glow = document.createElement('canvas')
  private readonly force: Simulation<Dot, undefined>
  private readonly stop = new AbortController()
  private readonly watchers: { disconnect(): void }[] = []
  private hidden = new Set<Group>()
  private found: Set<string> | null = null // what the search box found
  private pointed: Dot | null = null
  private dragged: Dot | null = null
  private frame = 0
  private flight = 0
  private width = 0
  private height = 0
  private fitting = true // follow the picture until you move it yourself
  private saving = 0
  private ink = { text: '', soft: '', faint: '', bg: '', accent: '', good: '', dark: true, font: '' }

  constructor(private readonly canvas: HTMLCanvasElement, private readonly hooks: Hooks, private kept: Kept) {
    this.pen = canvas.getContext('2d')!
    this.force = forceSimulation<Dot>().stop().alphaDecay(0.035).velocityDecay(0.5)
      .force('charge', forceManyBody<Dot>().strength((d) => (d.kind === 'step' ? -420 : -130)).distanceMax(420))
      .force('collide', forceCollide<Dot>((d) => RADIUS[groupOf(d)] + 9))
      .force('x', forceX<Dot>(0).strength((d) => (d.links ? 0.022 : 0.05))).force('y', forceY<Dot>(0).strength((d) => (d.links ? 0.028 : 0.06)))
      .on('tick', () => { if (this.fitting) this.fit(false); this.draw() }).on('end', () => this.keep())
    this.zoom = zoom<HTMLCanvasElement, unknown>().scaleExtent([0.12, 5])
      .filter((event: MouseEvent) => !event.button && (event.type === 'wheel' || !this.at(event)) && event.type !== 'dblclick')
      .on('zoom', (event: { transform: ZoomTransform; sourceEvent: Event | null }) => {
        this.view = event.transform
        if (event.sourceEvent) { this.fitting = false; cancelAnimationFrame(this.flight); this.point(null) }
        this.draw()
      }).on('end', (event: { sourceEvent: Event | null }) => { if (event.sourceEvent) this.keep() })
    select(canvas).call(this.zoom)
    this.listen()
    this.colours()
    const themes = new MutationObserver(() => { this.colours(); this.draw() })
    themes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    const sizes = new ResizeObserver(() => this.resize())
    sizes.observe(canvas)
    this.watchers.push(themes, sizes)
    if (kept.view) { this.fitting = false; this.go(zoomIdentity.translate(kept.view[0], kept.view[1]).scale(kept.view[2]), false) }
  }
  close(): void {
    this.keep(true)
    this.stop.abort(); this.force.stop(); this.watchers.forEach((w) => w.disconnect())
    cancelAnimationFrame(this.frame); cancelAnimationFrame(this.flight); clearTimeout(this.saving)
    select(this.canvas).on('.zoom', null)
  }

  // ---------- what to show ----------
  load(graph: Graph): void {
    const before = this.scene.dots.length
    if (before) this.remember()
    const { scene, fresh } = arrange(graph, this.kept.spots)
    this.scene = scene
    if (this.pointed) this.pointed = scene.dots.find((d) => d.id === this.pointed!.id) ?? null
    this.force.nodes(scene.dots)
    this.force.force<ForceManyBody<Dot>>('charge')?.theta(scene.dots.length > 400 ? 1.2 : 0.9) // a little less exact, much faster
    this.force.force('link', forceLink<Dot, Line>(scene.lines).distance((l) => ({ next: 150, link: 48, teaches: 95, source: 105 })[l.kind])
      .strength((l) => ({ next: 0.12, link: 0.35, teaches: 0.05, source: 0.05 })[l.kind] / Math.sqrt(Math.min(l.source.links, l.target.links) || 1)))
    this.force.force('area', (alpha) => this.gather(alpha))
    this.select()
    if (fresh) {
      // Most of the way is made before you see it. Only the rest moves, slowly.
      this.force.alpha(fresh > 0.5 * scene.dots.length ? 1 : 0.35)
      const until = performance.now() + (before ? 0 : 350)
      while (this.force.alpha() > this.force.alphaMin() && (SLOW.matches || performance.now() < until)) this.force.tick()
      if (SLOW.matches) this.keep(); else this.force.restart()
      if (this.fitting) this.fit(false)
    } else if (!before && this.fitting) this.fit(false)
    this.draw()
  }
  /** Pulls the members of an area together, so that it stays one place. */
  private gather(alpha: number): void {
    const sums = this.scene.areas.map(() => [0, 0, 0])
    for (const d of this.scene.dots) if (d.area >= 0) { const s = sums[d.area]!; s[0]! += d.x; s[1]! += d.y; s[2]!++ }
    for (const d of this.scene.dots) if (d.area >= 0) {
      const [x, y, n] = sums[d.area] as [number, number, number]
      d.vx = (d.vx ?? 0) + (x / n - d.x) * 0.09 * alpha; d.vy = (d.vy ?? 0) + (y / n - d.y) * 0.09 * alpha
    }
  }
  filter(hidden: Set<Group>, found: Set<string> | null): void { this.hidden = hidden; this.found = found; this.select(); this.draw() }
  private select(): void {
    this.shown = this.scene.dots.filter((d) => !this.hidden.has(groupOf(d)))
    if (this.pointed && !this.shown.includes(this.pointed)) this.point(null)
  }

  // ---------- the view ----------
  private go(to: ZoomTransform, smooth = true): void {
    cancelAnimationFrame(this.flight)
    const set = (t: ZoomTransform): void => { select(this.canvas).call(this.zoom.transform, t) }
    if (!smooth || SLOW.matches) { set(to); return }
    const from = this.view; const start = performance.now()
    const step = (now: number): void => {
      const t = Math.min(1, (now - start) / 380); const e = 1 - (1 - t) ** 3
      const k = from.k * (to.k / from.k) ** e
      set(zoomIdentity.translate(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e).scale(k))
      if (t < 1) this.flight = requestAnimationFrame(step); else this.keep()
    }
    this.flight = requestAnimationFrame(step)
  }
  fit(smooth = true): void {
    if (!this.shown.length || !this.width) return
    const xs = this.shown.map((d) => d.x); const ys = this.shown.map((d) => d.y)
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const k = Math.min(1.5, Math.max(0.12, Math.min((this.width - 130) / (right - left || 1), (this.height - 90) / (bottom - top || 1))))
    if (smooth) this.fitting = true
    this.go(zoomIdentity.translate(this.width / 2 - (k * (left + right)) / 2, this.height / 2 - (k * (top + bottom)) / 2).scale(k), smooth)
  }
  scale(by: number): void {
    const k = Math.min(5, Math.max(0.12, this.view.k * by)); const [x, y] = [this.width / 2, this.height / 2]; const [px, py] = this.view.invert([x, y])
    this.fitting = false
    this.go(zoomIdentity.translate(x - px * k, y - py * k).scale(k))
  }
  /** Shows one thing, in the middle when it was not visible. */
  show(id: string): void {
    const dot = this.shown.find((d) => d.id === id)
    if (!dot) return
    const [x, y] = this.view.apply([dot.x, dot.y])
    if (x < 60 || y < 40 || x > this.width - 60 || y > this.height - 60 || this.view.k < 0.6) {
      const k = Math.max(this.view.k, 1)
      this.fitting = false
      this.go(zoomIdentity.translate(this.width / 2 - dot.x * k, this.height / 2 - dot.y * k).scale(k))
      this.point(dot, 'keys', [this.width / 2, this.height / 2])
    } else this.point(dot, 'keys')
  }
  private resize(): void {
    const { clientWidth: width, clientHeight: height } = this.canvas
    if (!width || !height) return
    const ratio = devicePixelRatio || 1
    const [dx, dy] = this.width ? [(width - this.width) / 2, (height - this.height) / 2] : [0, 0]
    this.width = width; this.height = height
    this.canvas.width = Math.round(width * ratio); this.canvas.height = Math.round(height * ratio)
    if (this.fitting) this.fit(false)
    else if (dx || dy) this.go(zoomIdentity.translate(this.view.x + dx, this.view.y + dy).scale(this.view.k), false)
    this.paint()
  }
  private remember(): void { this.kept.spots = Object.fromEntries(this.scene.dots.map((d) => [d.id, [Math.round(d.x), Math.round(d.y)]])) }
  private keep(now = false): void {
    clearTimeout(this.saving)
    const save = (): void => {
      if (!this.scene.dots.length) return
      this.remember()
      this.hooks.keep({ spots: this.kept.spots, ...(this.fitting ? {} : { view: [Math.round(this.view.x), Math.round(this.view.y), Number(this.view.k.toFixed(3))] }) })
    }
    if (now) save(); else this.saving = window.setTimeout(save, 400)
  }

  // ---------- mouse and keys ----------
  private at(event: MouseEvent): Dot | null {
    const box = this.canvas.getBoundingClientRect()
    const [x, y] = this.view.invert([event.clientX - box.left, event.clientY - box.top])
    let best: Dot | null = null; let least = Infinity
    for (const dot of this.shown) {
      const far = Math.hypot(dot.x - x, dot.y - y) * this.view.k - this.radius(dot)
      if (far < 7 && far < least) { least = far; best = dot }
    }
    return best
  }
  private point(dot: Dot | null, by: 'mouse' | 'keys' = 'mouse', where?: [number, number]): void {
    if (dot === this.pointed && !dot) return
    this.pointed = dot
    const [x, y] = where ?? (dot ? this.view.apply([dot.x, dot.y]) : [0, 0])
    this.hooks.point(dot && { dot, x, y }, by)
    this.draw()
  }
  private listen(): void {
    const { canvas } = this; const { signal } = this.stop
    let start: [number, number] | null = null
    canvas.addEventListener('pointerdown', (event) => {
      const dot = event.button ? null : this.at(event)
      if (!dot) return
      this.dragged = dot; start = [event.clientX, event.clientY]
      canvas.setPointerCapture(event.pointerId)
    }, { signal })
    canvas.addEventListener('pointermove', (event) => {
      const dot = this.dragged
      if (!dot || !start) {
        if (event.buttons) return
        const over = this.at(event)
        canvas.style.cursor = over ? 'pointer' : ''
        if (over !== this.pointed) this.point(over)
        return
      }
      if (dot.fx == null && Math.hypot(event.clientX - start[0], event.clientY - start[1]) < 4) return
      if (dot.fx == null) { this.fitting = false; this.point(null); if (!SLOW.matches) this.force.alphaTarget(0.12).restart() }
      const box = canvas.getBoundingClientRect()
      ;[dot.fx, dot.fy] = this.view.invert([event.clientX - box.left, event.clientY - box.top])
      dot.x = dot.fx; dot.y = dot.fy
      this.draw()
    }, { signal })
    const release = (event: PointerEvent): void => {
      const dot = this.dragged
      this.dragged = null; start = null
      if (!dot) return
      if (dot.fx != null) { dot.fx = dot.fy = null; this.force.alphaTarget(0); this.keep() } else if (event.type === 'pointerup') this.hooks.open(dot)
    }
    canvas.addEventListener('pointerup', release, { signal })
    canvas.addEventListener('pointercancel', release, { signal })
    canvas.addEventListener('pointerleave', () => { if (!this.dragged) this.point(null) }, { signal })
    canvas.addEventListener('blur', () => this.point(null), { signal })
    canvas.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key in { ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1 }) {
        const reach = this.found ? this.shown.filter((d) => this.found!.has(d.id)) : this.shown
        const [x, y] = this.view.invert([this.width / 2, this.height / 2])
        const next = this.pointed ? neighbourTo(this.pointed, reach, event.key as Direction)
          : reach.reduce<Dot | null>((best, d) => (!best || Math.hypot(d.x - x, d.y - y) < Math.hypot(best.x - x, best.y - y) ? d : best), null)
        if (next) this.show(next.id)
      } else if (event.key === 'Enter' && this.pointed) this.hooks.open(this.pointed)
      else if (event.key === 'Escape') this.point(null)
      else if (event.key === '+' || event.key === '=') this.scale(1.4)
      else if (event.key === '-') this.scale(1 / 1.4)
      else if (event.key === '0') this.fit()
      else return
      event.preventDefault()
    }, { signal })
  }

  // ---------- drawing ----------
  private colours(): void {
    const css = getComputedStyle(document.documentElement)
    const get = (name: string): string => css.getPropertyValue(name).trim()
    this.ink = { text: get('--ink'), soft: get('--soft'), faint: get('--faint'), bg: get('--bg'), accent: get('--accent'), good: get('--good'), dark: css.colorScheme !== 'light', font: getComputedStyle(document.body).fontFamily }
  }
  private radius(dot: Dot): number {
    const more = dot.kind === 'step' ? 0 : Math.min(2.5, 0.45 * Math.sqrt(dot.links))
    return (RADIUS[groupOf(dot)] + more) * Math.min(1.8, Math.max(0.6, Math.sqrt(this.view.k)))
  }
  private draw(): void { this.frame ||= requestAnimationFrame(() => this.paint()) }
  private paint(): void {
    cancelAnimationFrame(this.frame); this.frame = 0
    const { pen, ink, view } = this
    const ratio = devicePixelRatio || 1
    pen.setTransform(ratio, 0, 0, ratio, 0, 0)
    pen.clearRect(0, 0, this.width, this.height)
    this.paintAreas()
    const hot = this.pointed && this.scene.near.get(this.pointed.id)
    const strong = (d: Dot): boolean => (hot ? d === this.pointed || hot.has(d.id) : !this.found || this.found.has(d.id))
    const visible = new Set(this.shown)

    pen.lineCap = 'round'
    for (const line of this.scene.lines) {
      const { source: a, target: b } = line
      if (!visible.has(a) || !visible.has(b)) continue
      const own = hot ? a === this.pointed || b === this.pointed : !this.found || (this.found.has(a.id) && this.found.has(b.id))
      const [ax, ay] = view.apply([a.x, a.y]); const [bx, by] = view.apply([b.x, b.y])
      if (Math.max(ax, bx) < 0 || Math.max(ay, by) < 0 || Math.min(ax, bx) > this.width || Math.min(ay, by) > this.height) continue
      const path = line.kind === 'next'
      pen.strokeStyle = path ? ink.accent : ink.soft
      pen.globalAlpha = own ? (hot ? 0.9 : path ? 0.75 : line.kind === 'link' ? 0.42 : 0.24) : 0.07
      pen.lineWidth = path ? 1.6 : 0.9
      const long = Math.hypot(bx - ax, by - ay) || 1
      const [ux, uy] = [(bx - ax) / long, (by - ay) / long]
      const [ra, rb] = [this.radius(a) + 1, this.radius(b) + (path ? 4 : 1)]
      if (long < ra + rb) continue
      const [x, y] = [bx - ux * rb, by - uy * rb]
      pen.beginPath(); pen.moveTo(ax + ux * ra, ay + uy * ra); pen.lineTo(x, y)
      if (path) { pen.moveTo(x - 6 * ux - 3.5 * uy, y - 6 * uy + 3.5 * ux); pen.lineTo(x, y); pen.lineTo(x - 6 * ux + 3.5 * uy, y - 6 * uy - 3.5 * ux) }
      pen.stroke()
    }
    for (const dot of this.shown) {
      const [x, y] = view.apply([dot.x, dot.y])
      if (x < -30 || y < -30 || x > this.width + 30 || y > this.height + 30) continue
      pen.globalAlpha = strong(dot) ? 1 : 0.16
      this.paintDot(dot, x, y)
    }
    this.paintNames(strong)
    pen.globalAlpha = 1
  }
  private readonly spots = new Map<string, HTMLCanvasElement>()
  /** A soft round spot of a colour, made once. */
  private spot(colour: string): HTMLCanvasElement {
    let spot = this.spots.get(colour)
    if (!spot) {
      spot = document.createElement('canvas'); spot.width = spot.height = 64
      const pen = spot.getContext('2d')!; const shade = pen.createRadialGradient(32, 32, 0, 32, 32, 32)
      shade.addColorStop(0, `${colour}66`); shade.addColorStop(0.5, `${colour}2b`); shade.addColorStop(1, `${colour}00`)
      pen.fillStyle = shade; pen.fillRect(0, 0, 64, 64)
      this.spots.set(colour, spot)
    }
    return spot
  }
  private paintAreas(): void {
    const { glow, view } = this; const small = 8
    glow.width = Math.ceil(this.width / small) || 1; glow.height = Math.ceil(this.height / small) || 1
    const soft = glow.getContext('2d')!
    const count = this.scene.areas.map(() => 0)
    for (const d of this.shown) if (d.area >= 0) count[d.area]!++
    const size = Math.max(44, 92 * view.k) / small
    for (const d of this.shown) {
      if (d.area < 0 || count[d.area]! < 3) continue // two things are not a topic yet
      const [x, y] = view.apply([d.x, d.y]).map((v) => v / small) as [number, number]
      if (x < -size || y < -size || x > glow.width + size || y > glow.height + size) continue
      soft.drawImage(this.spot(AREAS[d.area % AREAS.length]!), x - size, y - size, 2 * size, 2 * size)
    }
    this.pen.globalAlpha = (this.ink.dark ? 0.36 : 0.3) * (this.pointed || this.found ? 0.6 : 1)
    this.pen.imageSmoothingQuality = 'high'
    this.pen.drawImage(glow, 0, 0, glow.width * small, glow.height * small)
    this.pen.globalAlpha = 1
  }
  private paintDot(dot: Dot, x: number, y: number): void {
    const { pen, ink } = this; const r = this.radius(dot); const group = groupOf(dot)
    const alpha = pen.globalAlpha
    pen.lineWidth = 1.4
    pen.beginPath()
    if (group === 'book') pen.roundRect(x - 0.72 * r, y - r, 1.44 * r, 2 * r, 1.5)
    else if (group === 'note') { pen.moveTo(x, y - 1.15 * r); pen.lineTo(x + 1.15 * r, y); pen.lineTo(x, y + 1.15 * r); pen.lineTo(x - 1.15 * r, y); pen.closePath() }
    else if (group === 'file') pen.rect(x - 0.85 * r, y - 0.85 * r, 1.7 * r, 1.7 * r)
    else pen.arc(x, y, r, 0, 2 * Math.PI)
    if (group === 'explained') { // the only thing that shines: you can say it yourself
      pen.drawImage(this.spot(ink.good), x - 3.6 * r, y - 3.6 * r, 7.2 * r, 7.2 * r)
      pen.fillStyle = ink.good; pen.fill()
    } else if (group === 'note') { pen.fillStyle = ink.text; pen.fill() } else if (group === 'step' && dot.state === 'done') { pen.fillStyle = ink.accent; pen.fill() } else {
      pen.fillStyle = ink.bg; pen.fill() // lines do not shine through
      pen.strokeStyle = { step: ink.accent, read: ink.accent, new: ink.faint, book: ink.text, file: ink.soft, explained: ink.good, note: ink.text }[group]
      if (group === 'read') { pen.fillStyle = ink.accent; pen.globalAlpha = alpha * 0.4; pen.fill(); pen.globalAlpha = alpha }
      pen.stroke()
    }
    if (group === 'step' && r > 6) {
      pen.fillStyle = dot.state === 'done' ? ink.bg : ink.accent
      pen.font = `600 ${Math.round(r * 1.15)}px ${ink.font}`; pen.textAlign = 'center'; pen.textBaseline = 'middle'
      pen.fillText(String(dot.step), x, y + 0.5)
    }
    if (dot === this.pointed) { pen.strokeStyle = ink.text; pen.lineWidth = 1.5; pen.beginPath(); pen.arc(x, y, r + 5, 0, 2 * Math.PI); pen.stroke() }
  }
  /** Names, the important ones first, and only where there is room. */
  private paintNames(strong: (dot: Dot) => boolean): void {
    const { pen, ink, view } = this
    const from: Record<Group, number> = { step: 0.12, book: 0.4, explained: 0.5, note: 0.62, read: 0.7, new: 0.8, file: 0.8 }
    const special = Boolean(this.pointed || this.found)
    const order = this.shown.filter((d) => (special ? strong(d) : view.k >= from[groupOf(d)]))
      .sort((a, b) => Number(b.kind === 'step') - Number(a.kind === 'step') || from[groupOf(a)] - from[groupOf(b)] || b.links - a.links)
    const names = new Map<string, [number, number, number, number][]>(); const things: typeof names = new Map()
    const cellsOf = (l: number, t: number, r: number, b: number): string[] => {
      const cells: string[] = []
      for (let i = Math.floor(l / 90); i <= Math.floor(r / 90); i++) for (let j = Math.floor(t / 40); j <= Math.floor(b / 40); j++) cells.push(`${i},${j}`)
      return cells
    }
    const take = (map: typeof names, l: number, t: number, r: number, b: number): void => { for (const c of cellsOf(l, t, r, b)) { const own = map.get(c); if (own) own.push([l, t, r, b]); else map.set(c, [[l, t, r, b]]) } }
    const free = (map: typeof names, l: number, t: number, r: number, b: number): boolean => !cellsOf(l, t, r, b).some((c) => map.get(c)?.some((o) => l < o[2] && r > o[0] && t < o[3] && b > o[1]))
    for (const dot of this.shown) { // a name does not cover a thing, except the name of a step
      const [x, y] = view.apply([dot.x, dot.y]); const r = this.radius(dot)
      if (x > 0 && y > 0 && x < this.width && y < this.height && (!special || strong(dot))) take(things, x - r, y - r, x + r, y + r)
    }
    pen.textAlign = 'center'; pen.textBaseline = 'top'; pen.lineJoin = 'round'
    for (const dot of order) {
      const [x, y] = view.apply([dot.x, dot.y])
      if (dot === this.pointed || x < -80 || y < -40 || x > this.width + 80 || y > this.height + 20) continue // the card names what you point at
      const big = dot.kind === 'step'
      pen.font = `${big ? '600 12.5' : '11.5'}px ${ink.font}`
      const lines = wrap(dot.label); const high = big ? 15 : 14
      const wide = Math.max(...lines.map((line) => pen.measureText(line).width)) / 2 + 3
      const top = y + this.radius(dot) + 4
      const room = [x - wide, top, x + wide, top + lines.length * high] as const
      if (!free(names, ...room) || (!big && !free(things, ...room))) continue
      take(names, ...room)
      pen.globalAlpha = 1
      pen.strokeStyle = ink.bg; pen.lineWidth = 3
      const group = groupOf(dot)
      pen.fillStyle = big || group === 'explained' ? ink.text : ink.soft
      lines.forEach((line, i) => { pen.globalAlpha = 0.7; pen.strokeText(line, x, top + i * high); pen.globalAlpha = 1; pen.fillText(line, x, top + i * high) })
    }
  }
}
