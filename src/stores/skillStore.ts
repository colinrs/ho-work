import { create } from 'zustand'
import { API_BASE } from '../config'
import type { SkillItem, McpServerItem, ModelConfig, Message, ToolExecution, Citation } from '../types'
import { useSessionStore } from './sessionStore'
import { useExecutionStore } from './executionStore'
import { parseSSEStream } from '../utils/streamParser'
import { generateTitle } from '../utils/titleGenerator'

interface SkillStore {
  skills: SkillItem[]
  mcpServers: McpServerItem[]
  isLoading: boolean

  loadSkills: () => Promise<void>
  createSkill: (params: Partial<SkillItem>) => Promise<SkillItem>
  updateSkill: (id: string, params: Partial<SkillItem>) => Promise<SkillItem>
  deleteSkill: (id: string) => Promise<void>
  invokeSkill: (skillId: string, params: string, sessionId: string, config: ModelConfig) => Promise<void>
  exportSkill: (id: string) => Promise<string>
  importSkill: (source: string) => Promise<SkillItem>

  loadMcpServers: () => Promise<void>
  createMcpServer: (params: {
    name: string
    type?: 'stdio' | 'http'
    command?: string
    args?: string[]
    env?: Record<string, string>
    url?: string
    headers?: Record<string, string>
  }) => Promise<{ server: McpServerItem; scan: { riskLevel: string; findings: string[] } }>
  updateMcpServer: (id: string, params: Partial<McpServerItem>) => Promise<McpServerItem>
  deleteMcpServer: (id: string) => Promise<void>
  toggleMcpServer: (id: string, enabled: boolean) => Promise<void>
  startMcpServer: (id: string) => Promise<void>
  stopMcpServer: (id: string) => Promise<void>
}

export const useSkillStore = create<SkillStore>((set) => ({
  skills: [],
  mcpServers: [],
  isLoading: false,

  loadSkills: async () => {
    set({ isLoading: true })
    try {
      const data = await fetch(`${API_BASE}/skills`).then((r) => r.json())
      set({ skills: data.items ?? [] })
    } finally {
      set({ isLoading: false })
    }
  },

  createSkill: async (params) => {
    const skill = await fetch(`${API_BASE}/skills`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    }).then((r) => r.json())
    set((s) => ({ skills: [...s.skills, skill] }))
    return skill
  },

  updateSkill: async (id, params) => {
    const skill = await fetch(`${API_BASE}/skills/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    }).then((r) => r.json())
    set((s) => ({ skills: s.skills.map((sk) => (sk.id === id ? skill : sk)) }))
    return skill
  },

  deleteSkill: async (id) => {
    await fetch(`${API_BASE}/skills/${id}`, { method: 'DELETE' })
    set((s) => ({ skills: s.skills.filter((sk) => sk.id !== id) }))
  },

  invokeSkill: async (skillId, params, sessionId, config) => {
    const sessionStore = useSessionStore.getState()

    // Save user message to DB and add to store
    const userMsg: Message = await fetch(`${API_BASE}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, role: 'user', content: params }),
    }).then((r) => r.json())

    if ((sessionStore.messages[sessionId] ?? []).length === 0) {
      await sessionStore.renameSession(sessionId, generateTitle(params))
    }

    useSessionStore.setState((s) => ({
      messages: { ...s.messages, [sessionId]: [...(s.messages[sessionId] ?? []), userMsg] },
    }))

    const chatMessages = (useSessionStore.getState().messages[sessionId] ?? []).map((m) => ({
      role: m.role,
      content: m.content,
    }))

    const controller = new AbortController()
    useSessionStore.setState({
      isStreaming: true,
      streamingContent: '',
      abortController: controller,
      streamingSessionId: sessionId,
    })

    try {
      const response = await fetch(`${API_BASE}/skills/${skillId}/invoke`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ params, sessionId, config, messages: chatMessages }),
        signal: controller.signal,
      })

      const saveAndFinish = async (finalContent: string, isError = false, msgCitations: Citation[] = []) => {
        const msg: Message = await fetch(`${API_BASE}/messages`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, role: 'assistant', content: finalContent, isError }),
        }).then((r) => r.json())
        useSessionStore.setState((s) => ({
          messages: { ...s.messages, [sessionId]: [...(s.messages[sessionId] ?? []), msg] },
          citations: msgCitations.length > 0 ? { ...s.citations, [msg.id]: msgCitations } : s.citations,
          isStreaming: false,
          streamingContent: '',
          abortController: null,
          streamingSessionId: null,
        }))
      }

      await parseSSEStream(response, {
        onChunk: (chunk) => useSessionStore.setState((s) => ({ streamingContent: s.streamingContent + chunk })),
        onDone: async () => {
          await saveAndFinish(useSessionStore.getState().streamingContent)
        },
        onError: async (errorMsg) => {
          await saveAndFinish(errorMsg, true)
        },
        onToolCall: (data) => {
          const execState = useExecutionStore.getState()
          const newExec: ToolExecution = {
            id: data.executionId,
            sessionId,
            toolName: data.toolName,
            parametersJson: JSON.stringify(data.params),
            resultStatus: 'running',
            errorMessage: null,
            durationMs: null,
            createdAt: Date.now(),
          }
          const current = execState.executions[sessionId] ?? []
          useExecutionStore.setState({
            executions: { ...execState.executions, [sessionId]: [...current, newExec] },
          })
        },
        onConfirmationRequired: (data) => {
          useExecutionStore.setState({
            pendingConfirmation: {
              executionId: data.executionId,
              toolName: data.toolName,
              params: data.params as Record<string, unknown>,
              previewMarkdown: data.previewMarkdown,
            },
          })
        },
        onToolResult: (data) => {
          const execState = useExecutionStore.getState()
          const sessionExecs = execState.executions[sessionId] ?? []
          let matched = false
          useExecutionStore.setState({
            executions: {
              ...execState.executions,
              [sessionId]: sessionExecs.map((e) => {
                if (matched) return e
                if (e.toolName === (data as any).toolName && e.resultStatus === 'running') {
                  matched = true
                  return {
                    ...e,
                    resultStatus: data.status as import('../types').ExecutionStatus,
                    durationMs: (data as any).duration ?? data.durationMs ?? null,
                    errorMessage: data.error ?? null,
                  }
                }
                return e
              }),
            },
          })
        },
      })
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        useSessionStore.setState({ isStreaming: false, streamingContent: '', abortController: null, streamingSessionId: null })
      }
    }
  },

  exportSkill: async (id) => {
    const data = await fetch(`${API_BASE}/skills/${id}/export`, { method: 'POST' }).then((r) => r.json())
    return data.filePath
  },

  importSkill: async (source) => {
    const skill = await fetch(`${API_BASE}/skills/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source }),
    }).then((r) => r.json())
    set((s) => ({ skills: [...s.skills, skill] }))
    return skill
  },

  loadMcpServers: async () => {
    const data = await fetch(`${API_BASE}/mcp`).then((r) => r.json())
    set({ mcpServers: data.items ?? [] })
  },

  createMcpServer: async (params) => {
    const data = await fetch(`${API_BASE}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    }).then((r) => r.json())
    set((s) => ({ mcpServers: [...s.mcpServers, data.server] }))
    return data
  },

  updateMcpServer: async (id, params) => {
    const server = await fetch(`${API_BASE}/mcp/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    }).then((r) => r.json())
    set((s) => ({ mcpServers: s.mcpServers.map((sv) => (sv.id === id ? server : sv)) }))
    return server
  },

  deleteMcpServer: async (id) => {
    await fetch(`${API_BASE}/mcp/${id}`, { method: 'DELETE' })
    set((s) => ({ mcpServers: s.mcpServers.filter((sv) => sv.id !== id) }))
  },

  toggleMcpServer: async (id, enabled) => {
    const server = await fetch(`${API_BASE}/mcp/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    }).then((r) => r.json())
    set((s) => ({ mcpServers: s.mcpServers.map((sv) => (sv.id === id ? server : sv)) }))
  },

  startMcpServer: async (id) => {
    const server = await fetch(`${API_BASE}/mcp/${id}/start`, { method: 'POST' }).then((r) => r.json())
    set((s) => ({ mcpServers: s.mcpServers.map((sv) => (sv.id === id ? server : sv)) }))
  },

  stopMcpServer: async (id) => {
    const server = await fetch(`${API_BASE}/mcp/${id}/stop`, { method: 'POST' }).then((r) => r.json())
    set((s) => ({ mcpServers: s.mcpServers.map((sv) => (sv.id === id ? server : sv)) }))
  },
}))
