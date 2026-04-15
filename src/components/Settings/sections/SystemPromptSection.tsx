import { useEffect, useRef, useState } from 'react'
import { API_BASE } from '../../../config'

type SaveStatus = 'idle' | 'saving' | 'saved'

export function SystemPromptSection() {
  const [builtinPrompt, setBuiltinPrompt] = useState('')
  const [value, setValue] = useState('')
  const [isCustom, setIsCustom] = useState(false)
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle')
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    Promise.all([
      fetch(`${API_BASE}/system-prompt/builtin`).then((r) => r.json()),
      fetch(`${API_BASE}/settings/global_default_system_prompt`).then((r) => r.json()),
    ]).then(([{ prompt }, { value: stored }]) => {
      setBuiltinPrompt(prompt)
      if (stored?.trim()) {
        setValue(stored.trim())
        setIsCustom(true)
      } else {
        setValue(prompt)
        setIsCustom(false)
      }
    }).catch(() => {})

    return () => {
      if (savedTimer.current) clearTimeout(savedTimer.current)
    }
  }, [])

  const handleChange = (next: string) => {
    setValue(next)
    setIsCustom(next.trim() !== builtinPrompt.trim())
    setSaveStatus('idle')
  }

  const save = async () => {
    setSaveStatus('saving')
    await fetch(`${API_BASE}/settings/global_default_system_prompt`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: value.trim() }),
    })
    setIsCustom(value.trim() !== builtinPrompt.trim())
    setSaveStatus('saved')
    savedTimer.current = setTimeout(() => setSaveStatus('idle'), 2000)
  }

  const reset = async () => {
    await fetch(`${API_BASE}/settings/global_default_system_prompt`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: '' }),
    })
    setValue(builtinPrompt)
    setIsCustom(false)
    setSaveStatus('idle')
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="p-8 space-y-6">
        {/* Header */}
        <div>
          <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200 mb-1">系统提示词</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            配置全局默认 System Prompt，对所有未单独设置提示词的会话生效。会话级 &gt; 文件夹级 &gt; 此全局默认。
          </p>
        </div>

        {/* Status badge */}
        <div className="flex items-center gap-2">
          {isCustom ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-700/50">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
              已自定义
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
              <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
              使用内置默认
            </span>
          )}
        </div>

        {/* Textarea */}
        <textarea
          value={value}
          onChange={(e) => handleChange(e.target.value)}
          rows={20}
          spellCheck={false}
          className="w-full px-4 py-3 text-sm font-mono bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:border-primary-400 dark:focus:border-primary-500 text-slate-800 dark:text-slate-200 resize-none leading-relaxed transition-colors"
          placeholder="输入系统提示词..."
        />

        {/* Actions */}
        <div className="flex items-center gap-3">
          <button
            onClick={save}
            disabled={saveStatus === 'saving'}
            className="btn-primary h-9 px-5 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saveStatus === 'saving' ? '保存中...' : saveStatus === 'saved' ? '已保存 ✓' : '保存'}
          </button>
          {isCustom && (
            <button
              onClick={reset}
              className="h-9 px-4 text-sm border-[1.5px] border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 rounded-[10px] hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              重置为内置默认
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
