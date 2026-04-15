import { create } from 'zustand'
import { Attachment, Citation, Message, ModelConfig, Session, ToolExecution } from '../types'
import { generateTitle } from '../utils/titleGenerator'
import { isValidMessage } from '../utils/messageValidator'
import { useExecutionStore } from './executionStore'
import { parseSSEStream } from '../utils/streamParser'

export interface FloatPayload {
  question: string
  answer: string
}

import { API_BASE } from '../config'
const RAG_SLOW_THRESHOLD_MS = 800

interface SessionStore {
  sessions: Session[]
  activeSessionId: string | null
  messages: Record<string, Message[]>
  messageHasMore: Record<string, boolean>
  isLoadingMore: Record<string, boolean>
  isStreaming: boolean
  streamingContent: string
  abortController: AbortController | null
  isSearchingKnowledge: boolean
  ragTimeoutWarning: boolean
  citations: Record<string, Citation[]>
  usedMemories: Record<string, Array<{ id: string; content: string; category: string }>>
  // per-session streaming state
  streamingSessionId: string | null
  // per-session working directory (overrides global sandbox file permissions when set)
  sessionWorkDirs: Record<string, string | null>
  setSessionWorkDir: (sessionId: string, workDir: string | null) => void
  loadSessions: () => Promise<void>
  createSession: () => Promise<void>
  switchSession: (id: string) => Promise<void>
  loadMoreMessages: (sessionId: string) => Promise<void>
  renameSession: (id: string, title: string) => Promise<void>
  deleteSession: (id: string) => Promise<void>
  moveSession: (id: string, folderId: string | null) => Promise<void>
  sendMessage: (content: string, config: ModelConfig, options?: { skillId?: string; attachments?: Attachment[]; workDir?: string }) => Promise<void>
  resumeAfterToolResult: (toolResult: string, config: ModelConfig) => Promise<void>
  stopStreaming: () => void
  toggleSessionRag: (id: string) => Promise<void>
  enableSessionRag: (id: string) => Promise<void>
  disableSessionRag: (id: string) => Promise<void>
  createSessionFromFloat: (payload: FloatPayload) => Promise<void>
  updateSystemPrompt: (sessionId: string, prompt: string, scope: 'session' | 'folder' | 'global') => Promise<void>
  truncateMessagesFrom: (sessionId: string, fromMessageId: string) => Promise<void>
  rateMessage: (messageId: string, rating: 1 | -1) => Promise<void>
}

// ── Shared SSE callback factory ──────────────────────────────────────────────

/**
 * Builds the reusable parseSSEStream callbacks for sendMessage and resumeAfterToolResult.
 * Encapsulates pendingMemories state and saveAndFinish so neither call site duplicates them.
 */
function buildStreamCallbacks(
  activeSessionId: string,
  set: (partial: Partial<SessionStore> | ((s: SessionStore) => Partial<SessionStore>)) => void,
  get: () => SessionStore,
) {
  let pendingMemories: Array<{ id: string; content: string; category: string }> = []

  const saveAndFinish = async (finalContent: string, isError = false, msgCitations: Citation[] = []) => {
    // B1: skip saving empty non-error messages — occurs when confirmation_required fires
    // before the LLM outputs any text (tool called immediately). Saving an empty string
    // inflates the pair count in maybeExtract and pollutes conversation history.
    if (!finalContent.trim() && !isError) {
      set({ isStreaming: false, streamingContent: '', abortController: null, ragTimeoutWarning: false, streamingSessionId: null })
      return
    }
    const msg: Message = await fetch(`${API_BASE}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: activeSessionId, role: 'assistant', content: finalContent, isError }),
    }).then((r) => r.json())
    set((s) => ({
      messages: { ...s.messages, [activeSessionId]: [...(s.messages[activeSessionId] ?? []), msg] },
      citations: msgCitations.length > 0 ? { ...s.citations, [msg.id]: msgCitations } : s.citations,
      usedMemories: pendingMemories.length > 0 ? { ...s.usedMemories, [msg.id]: pendingMemories } : s.usedMemories,
      isStreaming: false, streamingContent: '', abortController: null, ragTimeoutWarning: false, streamingSessionId: null,
    }))
  }

  return {
    onMemoryUsed: (memories: Array<{ id: string; content: string; category: string }>) => {
      pendingMemories = memories
    },
    onDone: async (citations: unknown) => {
      await saveAndFinish(get().streamingContent, false, citations as Citation[])
    },
    onError: async (errorMsg: string) => {
      await saveAndFinish(errorMsg, true)
    },
    onToolCall: (data: any) => {
      const execState = useExecutionStore.getState()
      const newExec: ToolExecution = {
        id: data.executionId, sessionId: activeSessionId, toolName: data.toolName,
        parametersJson: JSON.stringify(data.params), resultStatus: 'running',
        errorMessage: null, durationMs: null, createdAt: Date.now(),
      }
      const current = execState.executions[activeSessionId] ?? []
      useExecutionStore.setState({ executions: { ...execState.executions, [activeSessionId]: [...current, newExec] } })
    },
    onConfirmationRequired: (data: any) => {
      useExecutionStore.setState({
        pendingConfirmation: {
          executionId: data.executionId,
          toolName: data.toolName,
          params: data.params as Record<string, unknown>,
          previewMarkdown: data.previewMarkdown,
        },
      })
    },
    onToolResult: (data: any) => {
      const execState = useExecutionStore.getState()
      const sessionExecs = execState.executions[activeSessionId] ?? []
      // Match by toolName+running because ToolCallEvent doesn't include executionId
      // so all frontend executions may have id=undefined.
      let matched = false
      useExecutionStore.setState({
        executions: {
          ...execState.executions,
          [activeSessionId]: sessionExecs.map((e) => {
            if (matched) return e
            if (e.toolName === data.toolName && e.resultStatus === 'running') {
              matched = true
              return {
                ...e,
                resultStatus: data.status as import('../types').ExecutionStatus,
                durationMs: data.duration ?? data.durationMs ?? null,
                errorMessage: data.error ?? null,
              }
            }
            return e
          }),
        },
      })
    },
  }
}

export const useSessionStore = create<SessionStore>((set, get) => ({
  sessions: [],
  activeSessionId: null,
  messages: {},
  messageHasMore: {},
  isLoadingMore: {},
  isStreaming: false,
  streamingContent: '',
  abortController: null,
  isSearchingKnowledge: false,
  ragTimeoutWarning: false,
  citations: {},
  usedMemories: {},
  streamingSessionId: null,
  sessionWorkDirs: {},

  setSessionWorkDir: (sessionId, workDir) => {
    set((s) => ({ sessionWorkDirs: { ...s.sessionWorkDirs, [sessionId]: workDir } }))
  },

  loadSessions: async () => {
    const sessions: Session[] = await fetch(`${API_BASE}/sessions`).then((r) => r.json())
    if (sessions.length === 0) {
      set({ sessions: [], activeSessionId: null })
      return
    }
    set({ sessions, activeSessionId: sessions[0].id })
    await get().switchSession(sessions[0].id)
  },

  createSession: async () => {
    const session: Session = await fetch(`${API_BASE}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '新会话' }),
    }).then((r) => r.json())
    set((s) => ({ sessions: [session, ...s.sessions], activeSessionId: session.id, messages: { ...s.messages, [session.id]: [] } }))
  },

  switchSession: async (id) => {
    set({ activeSessionId: id })
    if (!get().messages[id]) {
      const result = await fetch(`${API_BASE}/messages/${id}?limit=50`).then((r) => r.json())
      if (result.messages) {
        set((s) => ({
          messages: { ...s.messages, [id]: result.messages },
          messageHasMore: { ...s.messageHasMore, [id]: result.hasMore },
        }))
      } else {
        set((s) => ({
          messages: { ...s.messages, [id]: result },
          messageHasMore: { ...s.messageHasMore, [id]: false },
        }))
      }
    }
  },

  loadMoreMessages: async (sessionId) => {
    const state = get()
    if (state.isLoadingMore[sessionId] || !state.messageHasMore[sessionId]) return
    
    const currentMessages = state.messages[sessionId] ?? []
    const oldestMessage = currentMessages[0]
    if (!oldestMessage) return

    set((s) => ({ isLoadingMore: { ...s.isLoadingMore, [sessionId]: true } }))
    
    try {
      const result = await fetch(
        `${API_BASE}/messages/${sessionId}?limit=50&before=${oldestMessage.id}`
      ).then((r) => r.json())
      
      set((s) => ({
        messages: {
          ...s.messages,
          [sessionId]: [...result.messages, ...(s.messages[sessionId] ?? [])],
        },
        messageHasMore: { ...s.messageHasMore, [sessionId]: result.hasMore },
        isLoadingMore: { ...s.isLoadingMore, [sessionId]: false },
      }))
    } catch (e) {
      console.error('Load more messages error:', e)
      set((s) => ({ isLoadingMore: { ...s.isLoadingMore, [sessionId]: false } }))
    }
  },

  renameSession: async (id, title) => {
    await fetch(`${API_BASE}/sessions/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title }) })
    set((s) => ({ sessions: s.sessions.map((sess) => (sess.id === id ? { ...sess, title } : sess)) }))
  },

  deleteSession: async (id) => {
    await fetch(`${API_BASE}/sessions/${id}`, { method: 'DELETE' })
    const { sessions, activeSessionId } = get()
    const remaining = sessions.filter((s) => s.id !== id)
    const newMessages = { ...get().messages }
    delete newMessages[id]
    if (remaining.length === 0) {
      set({ sessions: [], messages: newMessages, activeSessionId: null })
    } else {
      const newActive = activeSessionId === id ? remaining.sort((a, b) => b.updatedAt - a.updatedAt)[0].id : activeSessionId
      set({ sessions: remaining, messages: newMessages, activeSessionId: newActive })
      if (newActive && !get().messages[newActive]) await get().switchSession(newActive)
    }
  },

  moveSession: async (id, folderId) => {
    await fetch(`${API_BASE}/sessions/${id}/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folderId }),
    })
    set((s) => ({ sessions: s.sessions.map((sess) => (sess.id === id ? { ...sess, folderId } : sess)) }))
  },

  toggleSessionRag: async (id) => {
    const session = get().sessions.find((s) => s.id === id)
    if (!session) return
    const newUseRag = !session.useRag
    await fetch(`${API_BASE}/sessions/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ useRag: newUseRag }) })
    set((s) => ({ sessions: s.sessions.map((sess) => (sess.id === id ? { ...sess, useRag: newUseRag } : sess)) }))
  },

  enableSessionRag: async (id) => {
    await fetch(`${API_BASE}/sessions/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ useRag: true }) })
    set((s) => ({ sessions: s.sessions.map((sess) => (sess.id === id ? { ...sess, useRag: true } : sess)) }))
  },

  disableSessionRag: async (id) => {
    await fetch(`${API_BASE}/sessions/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ useRag: false }) })
    set((s) => ({ sessions: s.sessions.map((sess) => (sess.id === id ? { ...sess, useRag: false } : sess)) }))
  },

  /** 按范围保存 SystemPrompt */
  updateSystemPrompt: async (sessionId, prompt, scope) => {
    if (scope === 'session') {
      await fetch(`${API_BASE}/sessions/${sessionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ systemPrompt: prompt }),
      })
      set((s) => ({
        sessions: s.sessions.map((sess) =>
          sess.id === sessionId ? { ...sess, systemPrompt: prompt || null } : sess
        ),
      }))
    } else if (scope === 'folder') {
      const session = get().sessions.find((s) => s.id === sessionId)
      if (!session?.folderId) return
      await fetch(`${API_BASE}/folders/${session.folderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ defaultSystemPrompt: prompt }),
      })
    } else {
      // global
      await fetch(`${API_BASE}/settings/global_default_system_prompt`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value: prompt }),
      })
    }
  },
  truncateMessagesFrom: async (sessionId, fromMessageId) => {
    await fetch(`${API_BASE}/messages/${sessionId}/from/${fromMessageId}`, { method: 'DELETE' })
    set((s) => {
      const msgs = s.messages[sessionId] ?? []
      const idx = msgs.findIndex((m) => m.id === fromMessageId)
      if (idx === -1) return {}
      return { messages: { ...s.messages, [sessionId]: msgs.slice(0, idx) } }
    })
  },

  sendMessage: async (content, config, options) => {
    const { skillId, attachments, workDir } = options ?? {}
    if (!isValidMessage(content)) return
    const { activeSessionId } = get()
    if (!activeSessionId) return

    const userMsg: Message = await fetch(`${API_BASE}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: activeSessionId, role: 'user', content }),
    }).then((r) => r.json())

    if ((get().messages[activeSessionId] ?? []).length === 0) {
      await get().renameSession(activeSessionId, generateTitle(content))
    }

    const userMsgWithAttachments: Message = attachments && attachments.length > 0
      ? { ...userMsg, attachments: attachments.map(({ name, type }) => ({ name, type })) }
      : userMsg
    set((s) => ({
      messages: { ...s.messages, [activeSessionId]: [...(s.messages[activeSessionId] ?? []), userMsgWithAttachments] },
      sessions: s.sessions.map((sess) => sess.id === activeSessionId ? { ...sess, updatedAt: userMsg.createdAt } : sess),
    }))

    const chatMessages = (get().messages[activeSessionId] ?? []).map((m) => ({ role: m.role, content: m.content }))
    const useRag = get().sessions.find((s) => s.id === activeSessionId)?.useRag ?? false
    const controller = new AbortController()
    set({ isStreaming: true, streamingContent: '', abortController: controller, ragTimeoutWarning: false, streamingSessionId: activeSessionId })

    let ragTimer: ReturnType<typeof setTimeout> | null = null
    if (useRag) ragTimer = setTimeout(() => set({ isSearchingKnowledge: true }), RAG_SLOW_THRESHOLD_MS)

    try {
      const response = await fetch(`${API_BASE}/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: chatMessages, config, useRag, sessionId: activeSessionId, useTools: true,
          skillId, attachments, workDir,
        }),
        signal: controller.signal,
      })
      if (ragTimer) { clearTimeout(ragTimer); ragTimer = null }
      set({ isSearchingKnowledge: false })

      const callbacks = buildStreamCallbacks(activeSessionId, set, get)
      await parseSSEStream(response, {
        onChunk: (chunk) => set((s) => ({ streamingContent: s.streamingContent + chunk })),
        onRagTimeout: () => set({ ragTimeoutWarning: true }),
        ...callbacks,
      })
    } catch (e: any) {
      if (ragTimer) { clearTimeout(ragTimer); ragTimer = null }
      set({ isSearchingKnowledge: false })
      if (e.name !== 'AbortError') console.error('Chat error:', e)
      set({ isStreaming: false, streamingContent: '', abortController: null, streamingSessionId: null })
    }
  },

  resumeAfterToolResult: async (toolResult, config) => {
    const { activeSessionId } = get()
    if (!activeSessionId) return

    // B2: persist tool result to DB and local state so memory extraction has full context.
    // Previously this was only injected into the LLM context but never saved anywhere,
    // causing maybeExtract to operate on incomplete conversation history.
    // I1 fix: guard the fetch — a transient backend error must not corrupt Zustand state.
    try {
      const toolResp = await fetch(`${API_BASE}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: activeSessionId, role: 'user', content: toolResult }),
      })
      if (toolResp.ok) {
        const toolMsg: Message = await toolResp.json()
        set((s) => ({
          messages: { ...s.messages, [activeSessionId]: [...(s.messages[activeSessionId] ?? []), toolMsg] },
        }))
      } else {
        console.error('[resumeAfterToolResult] failed to persist tool result:', toolResp.status)
      }
    } catch (e) {
      console.error('[resumeAfterToolResult] failed to persist tool result:', e)
    }

    // chatMessages now already contains the tool result (if persisted successfully above)
    const chatMessages = (get().messages[activeSessionId] ?? []).map((m) => ({ role: m.role, content: m.content }))

    // Carry the session's working directory so tool continuation stays in the same context
    const workDir = get().sessionWorkDirs[activeSessionId] ?? undefined

    const controller = new AbortController()
    set({ isStreaming: true, streamingContent: '', abortController: controller, ragTimeoutWarning: false, streamingSessionId: activeSessionId })

    try {
      const response = await fetch(`${API_BASE}/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: chatMessages, config, sessionId: activeSessionId, useTools: true, workDir }),
        signal: controller.signal,
      })

      const callbacks = buildStreamCallbacks(activeSessionId, set, get)
      await parseSSEStream(response, {
        onChunk: (chunk) => set((s) => ({ streamingContent: s.streamingContent + chunk })),
        ...callbacks,
      })
    } catch (e: any) {
      if (e.name !== 'AbortError') console.error('Resume error:', e)
      set({ isStreaming: false, streamingContent: '', abortController: null, streamingSessionId: null })
    }
  },

  stopStreaming: () => {
    get().abortController?.abort()
    set({ isStreaming: false, streamingContent: '', abortController: null, isSearchingKnowledge: false, streamingSessionId: null })
  },

  rateMessage: async (messageId, rating) => {
    await fetch(`${API_BASE}/messages/${messageId}/rating`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating }),
    })
    // Optimistically update local state
    set((state) => {
      const sessionId = Object.keys(state.messages).find(sid =>
        state.messages[sid]?.some(m => m.id === messageId)
      )
      if (!sessionId) return state
      return {
        messages: {
          ...state.messages,
          [sessionId]: state.messages[sessionId].map(m =>
            m.id === messageId ? { ...m, rating } : m
          ),
        },
      }
    })
  },

  /** 将 FloatWindow 的问答保存为新 Session，并切换到该 Session */
  createSessionFromFloat: async ({ question, answer }) => {
    // 创建新会话，标题取问题前 30 字
    const title = question.slice(0, 30) + (question.length > 30 ? '…' : '')
    const session: Session = await fetch(`${API_BASE}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    }).then((r) => r.json())

    // 创建用户消息
    const userMsg: Message = await fetch(`${API_BASE}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: session.id, role: 'user', content: question }),
    }).then((r) => r.json())

    // 创建助手消息
    const assistantMsg: Message = await fetch(`${API_BASE}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: session.id, role: 'assistant', content: answer }),
    }).then((r) => r.json())

    set((s) => ({
      sessions: [session, ...s.sessions],
      activeSessionId: session.id,
      messages: { ...s.messages, [session.id]: [userMsg, assistantMsg] },
    }))
  },
}))

// Emergency abort hotkey: CmdOrCtrl+Shift+Esc
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && e.shiftKey && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      const sessionId = useSessionStore.getState().activeSessionId
      if (sessionId) {
        useSessionStore.getState().stopStreaming()
        useExecutionStore.getState().abortAll(sessionId)
      }
    }
  })
}
