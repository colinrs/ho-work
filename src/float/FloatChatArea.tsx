import { useRef, useEffect } from 'react'
import { useFloatStore } from '../stores/floatStore'
import { useConfigStore } from '../stores/configStore'
import { FloatResponse } from './FloatResponse'

export function FloatChatArea() {
  const { question, isStreaming, setQuestion, sendMessage, stopStreaming } = useFloatStore()
  const { configs, getConfigById } = useConfigStore()
  const selectedConfigId = useFloatStore((s) => s.selectedConfigId)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // 自动聚焦
  useEffect(() => {
    textareaRef.current?.focus()
  }, [])

  // 自动调整高度
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
      textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, 120) + 'px'
    }
  }, [question])

  const handleSend = () => {
    if (!question.trim() || isStreaming) return
    const config = getConfigById(selectedConfigId) ?? configs[0]
    if (!config) return
    sendMessage(config)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  return (
    <div className="flex flex-col gap-2 flex-1 min-h-0">
      {/* 回复区域 */}
      <FloatResponse />

      {/* 输入区域 */}
      <div className="flex items-end gap-2 flex-shrink-0">
        <textarea
          ref={textareaRef}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="输入问题... (Enter 发送，Shift+Enter 换行)"
          rows={1}
          disabled={isStreaming}
          className="flex-1 resize-none px-3 py-2 bg-white/60 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 rounded-xl text-sm text-slate-800 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 outline-none focus:border-blue-400 dark:focus:border-blue-500 focus:ring-2 focus:ring-blue-400/10 transition-all duration-150 disabled:opacity-50"
        />
        {isStreaming ? (
          <button
            onClick={stopStreaming}
            className="flex-shrink-0 w-8 h-8 flex items-center justify-center bg-red-500 hover:bg-red-600 text-white rounded-xl transition-colors cursor-pointer shadow-sm"
            title="停止生成"
          >
            <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 24 24">
              <rect x="6" y="6" width="12" height="12" rx="2" />
            </svg>
          </button>
        ) : (
          <button
            onClick={handleSend}
            disabled={!question.trim()}
            className="flex-shrink-0 w-8 h-8 flex items-center justify-center bg-blue-500 hover:bg-blue-600 disabled:bg-slate-200 dark:disabled:bg-slate-700 disabled:text-slate-400 text-white rounded-xl transition-colors cursor-pointer disabled:cursor-not-allowed shadow-sm"
            title="发送"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
            </svg>
          </button>
        )}
      </div>
    </div>
  )
}
