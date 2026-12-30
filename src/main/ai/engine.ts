// What every way of reaching a model has in common.
import { redact } from '../keys'
import { REDIRECTED } from './boundary'
import type { ToolHost } from './gate'

export interface Turn {
  system: string
  prompt: string
  model: string // the part of the ref after the provider
  thinking: string // '' when the model has no levels
  host: ToolHost
  signal: AbortSignal
  text(delta: string): void // words of the answer, as they come
  paragraph(): void // the next words are a new piece of the answer
  retry(): void // the last piece failed and is tried again: forget it
  round?(): void // the model was asked once more
}
export interface Outcome {
  tokens: number
  cost: number
  error?: string // for the user
  raw?: string // what the provider really said
}

/** Turns an error from a provider into something a person can act on. */
export function explain(raw: string, who = 'The model'): string {
  const text = redact(raw.slice(0, 5000)).slice(0, 1000).replace(/\s+/g, ' ').trim() // a server may send anything, also your key, and some patterns below are slow on long texts
  const has = (pattern: RegExp): boolean => pattern.test(text)
  if (text.includes(REDIRECTED)) return `${who} did not answer. ${REDIRECTED}`
  if (has(/not logged in|please run \/login|authentication_failed|oauth token (has )?expired|sign.?in (has )?(expired|ended)/i)) return `${who} is signed out. Sign in again, then try once more.`
  if (has(/\b401\b|\b403\b|invalid (x-)?api.?key|incorrect api key|api key not valid|unauthori[sz]ed|permission.?denied|authentication/i)) return `${who} did not accept the key or sign-in. Check it in Settings.`
  if (has(/insufficient_quota|billing|credit|payment required|\b402\b/i)) return `${who} has no credit left on this account. Add credit at the provider, or choose another model.`
  if (has(/usage limit|limit reached|hit your .*limit/i)) return `You have reached the limit of your plan. ${text.slice(0, 160)}`
  if (has(/\b429\b|rate.?limit|quota|resource.?exhausted/i)) return `${who} gets too many requests right now, or this account reached its limit. Wait a minute, or choose another model.`
  if (has(/overloaded|\b5(00|02|03|04|29)\b|unavailable|internal server error/i)) return `${who} is overloaded. Try again in a minute, or choose another model.`
  if (has(/context.?(length|window)|too long|too many tokens|maximum.*tokens/i)) return 'This chat has become too long for the model. Start a new chat; your reading path and terms are kept.'
  if (has(/\b404\b|model.*not.*(found|exist|supported|available)|not_found/i)) return 'This account cannot use that model. Choose another one.'
  if (has(/fetch failed|enotfound|econn|etimedout|network|socket|getaddrinfo|connection error/i)) return `${who} cannot be reached. Check the internet connection.`
  return text ? `${who} stopped with an error: ${text.slice(0, 300)}` : `${who} stopped without saying why.`
}
