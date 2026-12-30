// Today's words, always up to date. Small, so that the status bar can use it without loading the whole view.
import { useEffect, useState } from 'react'
import type { RecallState } from '@shared/api'
import { ask, on } from '../bridge'

export function useRecall(): [state: RecallState | null, set: (state: RecallState) => void] {
  const [state, set] = useState<RecallState | null>(null)
  useEffect(() => {
    let live = true
    void ask('recall:get').then((now) => { if (live) set(now) }).catch(() => {})
    const stop = on('recall:changed', set)
    return () => { live = false; stop() }
  }, [])
  return [state, set]
}
