import { useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useFloatStore } from '../stores/floatStore'
import { API_BASE } from '../config'

export function FloatActionBar() {
  const { question, answer, isStreaming, openInMain, reset } = useFloatStore()
  const [showConfirm, setShowConfirm] = useState(false)
  const [savingMemory, setSavingMemory] = useState(false)
  const [memorySaved, setMemorySaved] = useState(false)

  const handleSaveMemory = async () => {
    if (!answer) return
    setSavingMemory(true)
    try {
      await fetch(`${API_BASE}/memories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: answer, category: 'fact' }),
      })
      setMemorySaved(true)
      setTimeout(() => setMemorySaved(false), 2000)
    } finally {
      setSavingMemory(false)
    }
  }

  const hasDraft = question.trim().length > 0 && !answer

  const handleHide = async () => {
    if (hasDraft) {
      setShowConfirm(true)
      return
    }
    await getCurrentWindow().hide()
  }

  const handleConfirmDiscard = async () => {
    reset()
    setShowConfirm(false)
    await getCurrentWindow().hide()
  }

  return (
    <>
      {/* 确认丢弃草稿对话框 */}
      {showConfirm && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/40 rounded-2xl">
          <div className="bg-white dark:bg-slate-800 rounded-xl shadow-xl p-4 mx-4 text-center">
            <p className="text-sm text-slate-700 dark:text-slate-200 mb-3">草稿将被丢弃，确认关闭？</p>
            <div className="flex gap-2 justify-center">
              <button
                onClick={() => setShowConfirm(false)}
                className="px-3 py-1.5 text-xs rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors cursor-pointer"
              >
                取消
              </button>
              <button
                onClick={handleConfirmDiscard}
                className="px-3 py-1.5 text-xs rounded-lg bg-red-500 hover:bg-red-600 text-white transition-colors cursor-pointer"
              >
                丢弃并关闭
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between flex-shrink-0">
        <div className="flex items-center gap-1.5">
        {/* 在主窗口中打开 */}
        <button
          onClick={openInMain}
          disabled={!answer || isStreaming}
          className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          title="将对话保存到主窗口"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
          </svg>
          在主窗口中打开
        </button>

        {/* 存为记忆 */}
        <button
          onClick={handleSaveMemory}
          disabled={!answer || isStreaming || savingMemory}
          className={`flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
            memorySaved
              ? 'bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
          }`}
          title="将回答存为记忆"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
          </svg>
          {memorySaved ? '已存为记忆' : '存为记忆'}
        </button>
        </div>

        {/* 关闭按钮 */}
        <button
          onClick={handleHide}
          className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          title="隐藏浮窗"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
          关闭
        </button>
      </div>
    </>
  )
}
