// Highlights painted by the browser over text, without changing the page (CSS Custom Highlight API).
// Names are shared by all readers in the window, so each reader adds and removes only its own ranges.
export type Mark = 'reader-quote' | 'reader-find' | 'reader-now'
type Realm = Window & typeof globalThis

export class Marks {
  private readonly mine = new Map<string, { highlight: Highlight; ranges: Range[] }>()

  set(realm: Realm, name: Mark, group: string | number, ranges: Range[]): void {
    this.drop(`${name} ${group}`)
    if (!ranges.length) return
    let highlight = realm.CSS.highlights.get(name)
    if (!highlight) {
      highlight = new realm.Highlight()
      highlight.priority = { 'reader-quote': 0, 'reader-find': 1, 'reader-now': 2 }[name]
      realm.CSS.highlights.set(name, highlight)
    }
    for (const range of ranges) highlight.add(range)
    this.mine.set(`${name} ${group}`, { highlight, ranges })
  }
  clear(keep: (group: string) => boolean = () => false): void {
    for (const key of [...this.mine.keys()]) if (!keep(key.split(' ')[1]!)) this.drop(key)
  }
  private drop(key: string): void {
    const old = this.mine.get(key)
    old?.ranges.forEach((range) => old.highlight.delete(range))
    this.mine.delete(key)
  }
}
