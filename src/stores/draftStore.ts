import { create } from 'zustand'

import { API_BASE } from '../config'

interface DraftStore {
  drafts: Record<string, string>
  pendingTimers: Record<string, ReturnType<typeof setTimeout>>
  pendingDiscard: Record<string, { content: string; timer: ReturnType<typeof setTimeout> }>
  loadDraft: (sessionId: string) => Promise<string>
  saveDraft: (sessionId: string, content: string) => Promise<void>
  deleteDraft: (sessionId: string) => Promise<void>
  scheduleSave: (sessionId: string, content: string) => void
  discardDraft: (sessionId: string) => void
  undoDiscard: (sessionId: string) => string
  commitDiscard: (sessionId: string) => void
}

export const useDraftStore = create<DraftStore>((set, get) => ({
  drafts: {},
  pendingTimers: {},
  pendingDiscard: {},

  loadDraft: async (sessionId) => {
    const res = await fetch(`${API_BASE}/drafts/${sessionId}`)
    if (!res.ok) {
      set((s) => ({ drafts: { ...s.drafts, [sessionId]: '' } }))
      return ''
    }
    const data = await res.json()
    const content: string = data.content ?? ''
    set((s) => ({ drafts: { ...s.drafts, [sessionId]: content } }))
    return content
  },

  saveDraft: async (sessionId, content) => {
    await fetch(`${API_BASE}/drafts/${sessionId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    })
    set((s) => ({ drafts: { ...s.drafts, [sessionId]: content } }))
  },

  deleteDraft: async (sessionId) => {
    await fetch(`${API_BASE}/drafts/${sessionId}`, { method: 'DELETE' })
    set((s) => {
      const drafts = { ...s.drafts }
      delete drafts[sessionId]
      return { drafts }
    })
  },

  scheduleSave: (sessionId, content) => {
    const { pendingTimers } = get()
    if (pendingTimers[sessionId]) clearTimeout(pendingTimers[sessionId])
    // Update in-memory cache immediately
    set((s) => ({ drafts: { ...s.drafts, [sessionId]: content } }))
    const timer = setTimeout(() => {
      get().saveDraft(sessionId, content)
      set((s) => {
        const timers = { ...s.pendingTimers }
        delete timers[sessionId]
        return { pendingTimers: timers }
      })
    }, 3000)
    set((s) => ({ pendingTimers: { ...s.pendingTimers, [sessionId]: timer } }))
  },

  discardDraft: (sessionId) => {
    const content = get().drafts[sessionId] ?? ''
    // Cancel any pending discard timer for this session first
    const existing = get().pendingDiscard[sessionId]
    if (existing) clearTimeout(existing.timer)
    const timer = setTimeout(() => {
      get().commitDiscard(sessionId)
    }, 5000)
    set((s) => ({
      pendingDiscard: { ...s.pendingDiscard, [sessionId]: { content, timer } },
    }))
  },

  undoDiscard: (sessionId) => {
    const entry = get().pendingDiscard[sessionId]
    if (!entry) return ''
    clearTimeout(entry.timer)
    const { content } = entry
    set((s) => {
      const pendingDiscard = { ...s.pendingDiscard }
      delete pendingDiscard[sessionId]
      return { pendingDiscard }
    })
    return content
  },

  commitDiscard: (sessionId) => {
    const entry = get().pendingDiscard[sessionId]
    if (!entry) return
    clearTimeout(entry.timer)
    set((s) => {
      const pendingDiscard = { ...s.pendingDiscard }
      delete pendingDiscard[sessionId]
      return { pendingDiscard }
    })
    get().deleteDraft(sessionId)
  },
}))
