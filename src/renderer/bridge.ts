import type { Bridge } from '@shared/api'

declare global { interface Window { naqsh: Bridge } }
export const { ask, on, pathOf, platform } = window.naqsh
