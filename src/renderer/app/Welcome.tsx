// The first launch: without a model nothing can be answered, so this comes before "What do you want to build?".
import { ArrowRight } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Connections } from '../settings/Connections'
import { Banner } from '../look/Banner'
import { Wall } from '../look/Wall'

export function Welcome({ connected, model, next }: { connected: boolean; model: string | null; next: () => void }) {
  const go = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (connected) go.current?.focus() }, [connected]) // ready: Enter goes on
  return (
    <main className="home">
      <Wall />
      <div className="drag" />
      <div className="home-in welcome over">
        <Banner width={420} />
        <p className="lead">Connect an AI to find the right pages and build from them.<br />Use a plan you already pay for, or a key.</p>
        {!connected && <div className="welcome-skip"><button className="link" onClick={next}>Look around first, connect later</button></div>}
        <div aria-live="polite">{connected && <div className="welcome-next"><span className="good">Connected.{model ? ` You start with ${model}.` : ''}</span><button ref={go} className="go with-icon" onClick={next}>Continue<ArrowRight size={14} /></button></div>}</div>
        <Connections first />
      </div>
    </main>
  )
}
