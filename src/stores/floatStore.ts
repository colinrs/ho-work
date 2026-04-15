import { create } from 'zustand'
import { emit } from '@tauri-apps/api/event'
import { ModelConfig } from '../types'

import { API_BASE } from '../config'
const SETTING_KEY = 'float_window_last_config_id'

interface FloatStore {
  question: string
  answer: string
  isStreaming: boolean
  selectedConfigId: string | null
  abortController: AbortController | null

  setQuestion: (q: string) => void
  setSelectedConfig: (id: string) => Promise<void>
  loadLastConfig: (configs: ModelConfig[]) => Promise<void>
  sendMessage: (config: ModelConfig) => Promise<void>
  stopStreaming: () => void
  copyAnswer: () => Promise<void>
  openInMain: () => Promise<void>
  reset: () => void
}

export const useFloatStore = create<FloatStore>((set, get) => ({
  question: '',
  answer: '',
  isStreaming: false,
  selectedConfigId: null,
  abortController: null,

  setQuestion: (q) => set({ question: q }),

  /** 切换模型并持久化到 app_settings */
  setSelectedConfig: async (id) => {
    set({ selectedConfigId: id })
    await fetch(`${API_BASE}/settings/${SETTING_KEY}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: id }),
    }).catch(() => {})
  },

  /** 初始化时从 app_settings 读取上次选中的模型，回退到默认 */
  loadLastConfig: async (configs) => {
    try {
      const res = await fetch(`${API_BASE}/settings/${SETTING_KEY}`)
      if (res.ok) {
        const { value } = await res.json()
        if (value && configs.find((c) => c.id === value)) {
          set({ selectedConfigId: value })
          return
        }
      }
    } catch { /* 忽略，回退到默认 */ }

    // 回退：选中 is_default=true 的配置，或第一个
    const def = configs.find((c) => c.isDefault) ?? configs[0]
    if (def) set({ selectedConfigId: def.id })
  },

  /** 发送消息，通过 SSE 流式接收回复 */
  sendMessage: async (config) => {
    const { question } = get()
    if (!question.trim()) return

    const controller = new AbortController()
    set({ isStreaming: true, answer: '', abortController: controller })

    try {
      const response = await fetch(`${API_BASE}/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: question }],
          config,
          useRag: false,
        }),
        signal: controller.signal,
      })

      const reader = response.body!.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      outer: while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const parts = buffer.split('\n\n')
        buffer = parts.pop() ?? ''

        for (const part of parts) {
          let eventType = '', dataStr = ''
          for (const line of part.split('\n')) {
            if (line.startsWith('event:')) eventType = line.slice(6).trim()
            else if (line.startsWith('data:')) dataStr = line.slice(5).trim()
          }
          if (!eventType || !dataStr) continue
          try {
            const data = JSON.parse(dataStr)
            if (eventType === 'chunk') {
              set((s) => ({ answer: s.answer + data.chunk }))
            } else if (eventType === 'done' || eventType === 'error') {
              break outer
            }
          } catch { /* 跳过格式错误的 SSE 帧 */ }
        }
      }
    } catch (e: any) {
      if (e.name !== 'AbortError') console.error('[floatStore] 流式请求失败:', e)
    } finally {
      set({ isStreaming: false, abortController: null })
    }
  },

  stopStreaming: () => {
    get().abortController?.abort()
    set({ isStreaming: false, abortController: null })
  },

  /** 复制回答到剪贴板 */
  copyAnswer: async () => {
    const { answer } = get()
    if (answer) await navigator.clipboard.writeText(answer)
  },

  /** 将当前问答发送到主窗口，作为新 Session 打开 */
  openInMain: async () => {
    const { question, answer } = get()
    await emit('float:open-in-main', { question, answer })
    get().reset()
  },

  reset: () => set({ question: '', answer: '', isStreaming: false, abortController: null }),
}))
