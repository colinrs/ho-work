import { useState } from 'react'
import { PERSONA_PRESETS, PERSONA_CLEAR } from '../../utils/personaPresets'

export type PromptScope = 'session' | 'folder' | 'global'

interface Props {
  initialPrompt?: string | null
  hasFolderContext?: boolean
  onSave: (prompt: string, scope: PromptScope) => Promise<void>
  onClose: () => void
}

export function SystemPromptPanel({ initialPrompt, hasFolderContext, onSave, onClose }: Props) {
  const [prompt, setPrompt] = useState(initialPrompt ?? '')
  const [scope, setScope] = useState<PromptScope>('session')
  const [isSaving, setIsSaving] = useState(false)
  const [showPreview, setShowPreview] = useState(false)

  const handlePersonaSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const id = e.target.value
    if (id === 'clear') { setPrompt(''); return }
    const preset = PERSONA_PRESETS.find((p) => p.id === id)
    if (preset) setPrompt(preset.prompt)
  }

  const handleSave = async () => {
    setIsSaving(true)
    try {
      await onSave(prompt, scope)
      onClose()
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-3 p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg w-full max-w-lg">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">系统提示 / Persona</h3>
        <button
          onClick={onClose}
          className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer transition-colors"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      {/* Persona 预设下拉 */}
      <div>
        <label className="text-xs text-slate-500 dark:text-slate-400 mb-1 block">预设 Persona</label>
        <select
          onChange={handlePersonaSelect}
          defaultValue=""
          className="w-full text-xs px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300 outline-none cursor-pointer focus:border-blue-400 transition-colors"
        >
          <option value="" disabled>选择预设…</option>
          {PERSONA_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>{p.label}</option>
          ))}
          <option value={PERSONA_CLEAR.id}>{PERSONA_CLEAR.label}</option>
        </select>
      </div>

      {/* 文本域 */}
      <div>
        <div className="flex items-center justify-between mb-1">
          <label className="text-xs text-slate-500 dark:text-slate-400">系统提示内容</label>
          <span className={`text-xs ${prompt.length > 1800 ? 'text-orange-500' : 'text-slate-400'}`}>
            {prompt.length} / 2000
          </span>
        </div>
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value.slice(0, 2000))}
          maxLength={2000}
          rows={5}
          placeholder="输入系统提示，定义 AI 的角色和行为…"
          className="w-full resize-none px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 placeholder-slate-400 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-400/10 transition-all"
        />
      </div>

      {/* 应用范围 */}
      <div>
        <label className="text-xs text-slate-500 dark:text-slate-400 mb-1.5 block">应用范围</label>
        <div className="flex gap-2">
          {([
            { value: 'session', label: '仅当前会话' },
            ...(hasFolderContext ? [{ value: 'folder', label: '当前文件夹' }] : []),
            { value: 'global', label: '全局默认' },
          ] as { value: PromptScope; label: string }[]).map((opt) => (
            <button
              key={opt.value}
              onClick={() => setScope(opt.value)}
              className={`flex-1 text-xs py-1.5 rounded-lg border transition-colors cursor-pointer ${
                scope === opt.value
                  ? 'bg-blue-500 border-blue-500 text-white'
                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-400'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* 预览 Modal */}
      {showPreview && (
        <div className="rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-3 text-xs text-slate-600 dark:text-slate-300 space-y-2">
          <p className="font-medium text-slate-500 dark:text-slate-400">预览效果（模拟）</p>
          <div className="bg-blue-50 dark:bg-blue-900/20 rounded-lg p-2">
            <span className="text-blue-600 dark:text-blue-400 font-medium">System: </span>
            <span className="whitespace-pre-wrap">{prompt || '（无系统提示）'}</span>
          </div>
          <div className="bg-slate-100 dark:bg-slate-700 rounded-lg p-2">
            <span className="text-slate-500 font-medium">User: </span>你好，请介绍一下你自己。
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-lg p-2 border border-slate-200 dark:border-slate-700">
            <span className="text-green-600 dark:text-green-400 font-medium">AI: </span>
            <span className="text-slate-400 italic">AI 将根据上方系统提示以对应角色回复…</span>
          </div>
        </div>
      )}

      {/* 操作按钮 */}
      <div className="flex items-center gap-2 pt-1">
        <button
          onClick={() => setShowPreview((v) => !v)}
          className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          {showPreview ? '隐藏预览' : '预览'}
        </button>
        <div className="flex-1" />
        <button
          onClick={onClose}
          className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          取消
        </button>
        <button
          onClick={handleSave}
          disabled={isSaving}
          className="text-xs px-4 py-1.5 rounded-lg bg-blue-500 hover:bg-blue-600 disabled:opacity-50 text-white transition-colors cursor-pointer"
        >
          {isSaving ? '保存中…' : '保存'}
        </button>
      </div>
    </div>
  )
}
