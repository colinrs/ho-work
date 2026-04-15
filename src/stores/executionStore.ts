import { create } from 'zustand'
import { ToolExecution, PendingConfirmation } from '../types'

import { API_BASE } from '../config'

interface ExecutionStore {
  executions: Record<string, ToolExecution[]>
  pendingConfirmation: PendingConfirmation | null
  consoleExpanded: boolean

  loadExecutions: (sessionId: string) => Promise<void>
  confirmExecution: (executionId: string) => Promise<void>
  rejectExecution: (executionId: string) => Promise<void>
  abortAll: (sessionId: string) => Promise<void>
  toggleConsole: () => void
  exportLog: (sessionId: string) => Promise<void>
}

export const useExecutionStore = create<ExecutionStore>((set, get) => ({
  executions: {},
  pendingConfirmation: null,
  consoleExpanded: false,

  loadExecutions: async (sessionId: string) => {
    const data: ToolExecution[] = await fetch(
      `${API_BASE}/executions/${sessionId}`
    ).then((r) => r.json())
    set((s) => ({
      executions: { ...s.executions, [sessionId]: data },
    }))
  },

  confirmExecution: async (executionId: string) => {
    const pending = get().pendingConfirmation
    const res = await fetch(`${API_BASE}/executions/${executionId}/confirm`, {
      method: 'POST',
    })
    const result = await res.json()

    if (pending) {
      // Update execution status in local state.
      // Fall back to matching by toolName+running when the frontend execution id is undefined
      // (ToolCallEvent from backend doesn't include executionId, so e.id may be undefined).
      const newStatus: ToolExecution['resultStatus'] = result?.error ? 'failed' : 'success'
      set((s) => {
        const updated: Record<string, ToolExecution[]> = {}
        for (const [sid, execs] of Object.entries(s.executions)) {
          let matched = false
          updated[sid] = execs.map((e) => {
            if (matched) return e
            const byId = e.id === executionId
            const byName = e.toolName === pending.toolName && e.resultStatus === 'running'
            if (byId || byName) {
              matched = true
              return { ...e, id: executionId, resultStatus: newStatus, errorMessage: result?.message ?? null }
            }
            return e
          })
        }
        return { executions: updated, pendingConfirmation: null }
      })

      // Resume LLM conversation silently (no visible user message)
      const { useSessionStore } = await import('./sessionStore')
      const { useConfigStore } = await import('./configStore')
      const config = useConfigStore.getState().configs.find((c) => c.isDefault) ?? useConfigStore.getState().configs[0]
      if (config) {
        const resultStr = typeof result === 'string' ? result : JSON.stringify(result)
        await useSessionStore.getState().resumeAfterToolResult(
          `[系统] 工具 ${pending.toolName} 执行结果：${resultStr}`,
          config,
        )
      }
    } else {
      set({ pendingConfirmation: null })
    }
  },

  rejectExecution: async (_executionId: string) => {
    const pending = get().pendingConfirmation
    set({ pendingConfirmation: null })

    if (pending) {
      const { useSessionStore } = await import('./sessionStore')
      const { useConfigStore } = await import('./configStore')
      const config = useConfigStore.getState().configs.find((c) => c.isDefault) ?? useConfigStore.getState().configs[0]
      if (config) {
        await useSessionStore.getState().resumeAfterToolResult(
          `[系统] 用户拒绝了工具 ${pending.toolName} 的执行，请用其他方式帮助用户。`,
          config,
        )
      }
    }
  },

  abortAll: async (sessionId: string) => {
    await fetch(`${API_BASE}/executions/abort/${sessionId}`, {
      method: 'POST',
    })
  },

  toggleConsole: () => {
    set((s) => ({ consoleExpanded: !s.consoleExpanded }))
  },

  exportLog: async (sessionId: string) => {
    const markdown = await fetch(
      `${API_BASE}/executions/${sessionId}/export`
    ).then((r) => r.text())

    const blob = new Blob([markdown], { type: 'text/markdown' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `execution-log-${sessionId}.md`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  },
}))
