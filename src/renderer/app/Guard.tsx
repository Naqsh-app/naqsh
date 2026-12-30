// When one part of the window fails, only that part says so. The books, notes and chat beside it keep working.
import { Component, type ReactNode } from 'react'

export class Guard extends Component<{ name: string; children: ReactNode }, { failed: string | null }> {
  override state = { failed: null as string | null }
  static getDerivedStateFromError(error: unknown) { return { failed: error instanceof Error ? error.message : String(error) } }
  override componentDidCatch(error: unknown): void { console.error(`[${this.props.name}]`, error) }
  override render(): ReactNode {
    if (this.state.failed === null) return this.props.children
    return <div className="page-empty" role="alert"><p>{this.props.name} stopped because of a mistake in NAQSH. Your files are safe.</p>
      <button className="alt" onClick={() => this.setState({ failed: null })}>Open it again</button><p className="faint small">{this.state.failed.slice(0, 200)}</p></div>
  }
}
