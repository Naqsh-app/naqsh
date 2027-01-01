// The open chat: its messages, and what is happening in it right now.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Attachment, ChatInfo, ChatMessage, Mode, Study, ToolCall } from '@shared/api'
import { attempt } from '../app/store'
import { ask, on } from '../bridge'

export interface Waiting { messageId: string; tool: ToolCall; question: string }
const change = (list: ChatMessage[], id: string, edit: (m: ChatMessage) => ChatMessage): ChatMessage[] => list.map((m) => (m.id === id ? edit(m) : m))
const withTool = (tool: ToolCall) => (m: ChatMessage): ChatMessage =>
  ({ ...m, tools: m.tools?.some((t) => t.id === tool.id) ? m.tools.map((t) => (t.id === tool.id ? tool : t)) : [...(m.tools ?? []), tool] })

export function useChat(folder: string) {
  const [id, setId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [busy, setBusy] = useState(false)
  const [waiting, setWaiting] = useState<Waiting[]>([])
  const [cost, setCost] = useState<{ tokens?: number; cost?: number }>({})
  const [list, setList] = useState<ChatInfo[]>([])
  const current = useRef<string | null>(null)
  current.current = id

  const refresh = useCallback(() => { if (folder) void ask('chat:list').then(setList).catch(() => setList([])) }, [folder])
  const open = useCallback(async (next: string | null) => {
    current.current = next
    setId(next); setWaiting([]); setBusy(false); setCost({})
    setMessages(next ? ((await attempt(ask('chat:open', { id: next }))) ?? []) : [])
  }, [])
  useEffect(() => {
    if (!folder) return // no project yet
    void ask('chat:list').then((chats) => { setList(chats); void open(chats[0]?.id ?? null) }).catch(() => {})
  }, [folder, open])

  useEffect(() => on('chat:event', (e) => {
    if (e.type === 'end') refresh() // also for a chat that is not open: its place in the list changes
    if (e.chatId !== current.current) return
    if (e.type === 'start') { setBusy(true); setMessages((l) => [...l.filter((m) => m.id !== e.message.id), e.message]) }
    if (e.type === 'text') setMessages((l) => change(l, e.messageId, (m) => ({ ...m, text: m.text + e.delta })))
    if (e.type === 'tool') { setMessages((l) => change(l, e.messageId, withTool(e.tool))); if (e.tool.state !== 'waiting') setWaiting((w) => w.filter((x) => x.tool.id !== e.tool.id)) }
    if (e.type === 'approve') { setMessages((l) => change(l, e.messageId, withTool(e.tool))); setWaiting((w) => [...w.filter((x) => x.tool.id !== e.tool.id), e]) }
    if (e.type === 'end') {
      setMessages((l) => (l.some((m) => m.id === e.message.id) ? change(l, e.message.id, () => e.message) : [...l, e.message]))
      setBusy(false); setWaiting([]); setCost({ tokens: e.tokens, cost: e.cost })
    }
  }), [refresh])

  const send = useCallback(async (text: string, mode: Mode, attachments: Attachment[], study?: Study | null, spoken = false): Promise<boolean> => {
    const mine: ChatMessage = { id: `you-${Date.now()}`, role: 'you', text, attachments }
    setMessages((l) => [...l, mine]); setBusy(true)
    // Events may arrive before the answer to this call, so a new chat gets its id from the answer and then loads.
    const reply = await attempt(ask('chat:send', { id: current.current, text, mode, attachments, ...(study === undefined ? {} : { study }), ...(current.current ? {} : { folder }), ...(spoken ? { spoken } : {}) }))
    if (!reply) { setMessages((l) => l.filter((m) => m !== mine)); setBusy(false); return false }
    if (reply.id !== current.current) {
      current.current = reply.id; setId(reply.id)
      const saved = await ask('chat:open', { id: reply.id }).catch(() => null)
      if (saved?.length) setMessages((l) => (l.length > saved.length || l.some((m) => m.role === 'ai') ? l : saved))
    }
    refresh()
    return true
  }, [refresh, folder])
  const stop = useCallback(() => { if (current.current) void attempt(ask('chat:stop', { id: current.current })) }, [])
  const decide = useCallback((toolId: string, answer: 'once' | 'always' | 'no') => {
    setWaiting((w) => w.filter((x) => x.tool.id !== toolId))
    if (current.current) void attempt(ask('chat:approve', { chatId: current.current, toolId, answer }))
  }, [])
  const remove = useCallback(async (which: string) => { await attempt(ask('chat:delete', { id: which })); refresh(); if (which === current.current) void open(null) }, [open, refresh])
  const replace = useCallback((message: ChatMessage) => setMessages((l) => change(l, message.id, () => message)), [])
  const endStudy = useCallback(async () => { if (current.current) { await attempt(ask('chat:study', { id: current.current, study: null })); refresh() } }, [refresh])
  return { endStudy, replace, id, messages, busy, waiting, cost, list, open, send, stop, decide, remove }
}
