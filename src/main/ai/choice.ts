// Which providers we show, which models are worth listing, and which one to start with.
import type { Model } from '@shared/api'

export interface Known { id: string; name: string; note: string; keyUrl?: string; login?: boolean; key?: boolean; first?: RegExp[] }

/** Shown at once. */
export const FRONT: Known[] = [
  { id: 'openai', name: 'ChatGPT / OpenAI', note: 'Sign in with your ChatGPT plan, or use an API key.', login: true, key: true, keyUrl: 'https://platform.openai.com/api-keys', first: [/^gpt-[\d.]+-sol$/, /^gpt-[\d.]+$/] },
  { id: 'google', name: 'Google Gemini', note: 'API key. Google gives a free one, with limits.', key: true, keyUrl: 'https://aistudio.google.com/apikey', first: [/^gemini-flash-latest$/, /^gemini-[\d.]+-flash$/] },
  { id: 'anthropic', name: 'Claude (API key)', note: 'API key from Anthropic. You pay for what you use.', key: true, keyUrl: 'https://platform.claude.com/settings/keys', first: [/^claude-sonnet-[\d-]+$/] },
  { id: 'github-copilot', name: 'GitHub Copilot', note: 'Sign in with your GitHub account and Copilot plan.', login: true, first: [/^claude-sonnet-[\d.]+$/, /^gpt-[\d.]+-sol$/] },
  { id: 'xai', name: 'Grok (xAI)', note: 'SuperGrok or X Premium plan, or an API key.', login: true, key: true, keyUrl: 'https://console.x.ai' },
]
/** Behind "More". */
export const MORE: Known[] = [
  { id: 'openrouter', name: 'OpenRouter', note: 'Many models with one account. Some are free.', login: true, key: true, keyUrl: 'https://openrouter.ai/settings/keys' },
  { id: 'openai-codex', name: 'ChatGPT (Codex limits)', note: 'Your ChatGPT plan, counted as Codex use.', login: true, first: [/^gpt-[\d.]+-sol$/] },
  { id: 'google-ai-ultra', name: 'Google AI Ultra', note: 'Your Google AI Ultra plan. Google ends the sign-in after 7 days.', login: true },
  { id: 'mistral', name: 'Mistral', note: 'API key.', key: true, keyUrl: 'https://console.mistral.ai/api-keys', first: [/^mistral-medium-latest$/] },
  { id: 'deepseek', name: 'DeepSeek', note: 'API key.', key: true, keyUrl: 'https://platform.deepseek.com/api_keys' },
  { id: 'groq', name: 'Groq', note: 'API key.', key: true, keyUrl: 'https://console.groq.com/keys' },
  { id: 'cerebras', name: 'Cerebras', note: 'API key.', key: true, keyUrl: 'https://cloud.cerebras.ai' },
  { id: 'kimi-coding', name: 'Kimi Code', note: 'Kimi Code plan, or its API key.', login: true, key: true, keyUrl: 'https://www.kimi.com/code' },
  { id: 'moonshotai', name: 'Moonshot AI', note: 'API key.', key: true, keyUrl: 'https://platform.moonshot.ai/console/api-keys' },
  { id: 'zai', name: 'Z.AI', note: 'Key of the GLM Coding Plan.', key: true, keyUrl: 'https://z.ai/manage-apikey/apikey-list' },
  { id: 'meta', name: 'Meta', note: 'Meta plan, or an API key.', login: true, key: true },
  { id: 'fireworks', name: 'Fireworks', note: 'API key.', key: true, keyUrl: 'https://app.fireworks.ai/settings/users/api-keys' },
  { id: 'together', name: 'Together AI', note: 'API key.', key: true, keyUrl: 'https://api.together.ai/settings/api-keys' },
  { id: 'huggingface', name: 'Hugging Face', note: 'Access token.', key: true, keyUrl: 'https://huggingface.co/settings/tokens' },
  { id: 'vercel-ai-gateway', name: 'Vercel AI Gateway', note: 'API key.', key: true, keyUrl: 'https://vercel.com/ai-gateway' },
]
export const KNOWN = [...FRONT, ...MORE]

/** Models for special jobs, and old dated copies, only make the list long. */
export const usable = (id: string): boolean =>
  !/deep-research|robotics|healthcare|cyber|daybreak|embed|tts|audio|voxtral|transcri|moderation|guard|customtools|-image|-20\d{6}$|-20\d\d-\d\d-\d\d$|chat-latest/i.test(id)

const version = (id: string): number[] => (id.match(/\d+/g) ?? []).map(Number)
export function newestFirst(a: string, b: string): number {
  const [x, y] = [version(a), version(b)]
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0)
  return a.localeCompare(b)
}
/** "Claude Opus 5.6" and "Claude Opus 5" are the same kind: the name without its version. A size such as 14B is not a version. */
const kind = (name: string): string => name.toLowerCase().replace(/\((latest|preview)\)|\bpreview\b/g, '').replace(/(?<![a-z.\d])\d+(\.\d+)*(?![\d.]*b\b)[a-z]?\b/g, '').replace(/[\s-]+/g, ' ').trim()
const numbers = (name: string): number[] => (/\blatest\b/i.test(name) && !/\d/.test(name) ? [Infinity] : version(name))
const newer = (a: number[], b: number[]): number => { for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (b[i] ?? 0) > (a[i] ?? 0) ? 1 : -1; return 0 }
/** The list as people look for it: one kind after the other, the kind with the newest version first, newest versions on top. */
export function arrange(models: Model[], shown = 3): Model[] {
  return [...new Set(models.map((m) => m.provider))].flatMap((provider) => {
    const kinds = new Map<string, Model[]>()
    for (const m of models.filter((one) => one.provider === provider)) kinds.set(kind(m.name), [...(kinds.get(kind(m.name)) ?? []), m])
    return [...kinds.values()].map((list) => list.sort((a, b) => newer(numbers(a.name), numbers(b.name)) || a.name.localeCompare(b.name)))
      .sort((a, b) => newer(numbers(a[0]!.name), numbers(b[0]!.name)) || a[0]!.name.localeCompare(b[0]!.name))
      .flatMap((list) => list.map((m, at) => (at < shown ? m : { ...m, older: true })))
  })
}
/** A good model to start with: capable, but not the most expensive one. */
export function firstModel(provider: string, ids: string[]): string | undefined {
  for (const pattern of KNOWN.find((k) => k.id === provider)?.first ?? []) {
    const fits = ids.filter((id) => pattern.test(id)).sort(newestFirst)
    if (fits[0]) return fits[0]
  }
  return ids[0]
}

const ORDER = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
/** The wanted thinking level, or the closest one this model has. */
export function level(levels: string[], wanted: string): string {
  if (!levels.length || levels.includes(wanted)) return levels.length ? wanted : ''
  const at = Math.max(0, ORDER.indexOf(wanted))
  return [...levels].sort((a, b) => Math.abs(ORDER.indexOf(a) - at) - Math.abs(ORDER.indexOf(b) - at))[0] ?? ''
}
