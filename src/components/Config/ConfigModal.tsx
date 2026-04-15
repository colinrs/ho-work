import { useState, useEffect, useCallback } from 'react'
import { register, unregisterAll } from '@tauri-apps/plugin-global-shortcut'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useConfigStore } from '../../stores/configStore'
import { useUIStore } from '../../stores/uiStore'
import { useToastStore } from '../../stores/toastStore'
import { useConfirmDialog } from '../../stores/confirmDialogStore'
import { ModelConfig } from '../../types'
import { SandboxSettings } from '../Sandbox/SandboxSettings'
import { SubscriptionBanner } from '../Subscription/SubscriptionBanner'

import { API_BASE } from '../../config'

const EMPTY_FORM = {
  name: '',
  apiKey: '',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  maxTokens: 2048,
  temperature: 0.7,
  isDefault: false,
}

function formatKeys(e: KeyboardEvent): string {
  const parts: string[] = []
  if (e.metaKey) parts.push('CommandOrControl')
  else if (e.ctrlKey) parts.push('Control')
  if (e.altKey) parts.push('Alt')
  if (e.shiftKey) parts.push('Shift')
  const key = e.key
  if (!['Meta', 'Control', 'Alt', 'Shift'].includes(key)) {
    parts.push(key.length === 1 ? key.toUpperCase() : key)
  }
  return parts.join('+')
}

// Tab icons
const TabIcons = {
  model: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
    </svg>
  ),
  hotkey: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 21a4 4 0 01-4-4V5a2 2 0 012-2h4a2 2 0 012 2v12a4 4 0 01-4 4zm0 0h12a2 2 0 002-2v-4a2 2 0 00-2-2h-2.343M11 7.343l1.657-1.657a2 2 0 012.828 0l2.829 2.829a2 2 0 010 2.828l-8.486 8.485M7 17h.01" />
    </svg>
  ),
  theme: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 21a4 4 0 01-4-4V5a2 2 0 012-2h4a2 2 0 012 2v12a4 4 0 01-4 4zm0 0h12a2 2 0 002-2v-4a2 2 0 00-2-2h-2.343M11 7.343l1.657-1.657a2 2 0 012.828 0l2.829 2.829a2 2 0 010 2.828l-8.486 8.485M7 17h.01" />
    </svg>
  ),
  sandbox: (
    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
    </svg>
  ),
}

// Theme Panel Component
function ThemePanel() {
  const { theme, setTheme } = useUIStore()

  const themes = [
    { id: 'light', name: '浅色', icon: '☀️', description: '明亮清爽的界面' },
    { id: 'dark', name: '深色', icon: '🌙', description: '护眼深色模式' },
    { id: 'system', name: '跟随系统', icon: '💻', description: '自动适应系统设置' },
  ] as const

  return (
    <div className="p-8 space-y-8">
      <div>
        <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200 mb-1">外观主题</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">选择你喜欢的界面风格</p>
      </div>

      <div className="grid grid-cols-3 gap-4">
        {themes.map((t) => (
          <button
            key={t.id}
            onClick={() => setTheme(t.id)}
            className={`relative p-4 rounded-xl border-2 transition-all duration-200 text-left group cursor-pointer ${
              theme === t.id
                ? 'border-primary-400 bg-primary-50 dark:bg-primary-900/20'
                : 'border-slate-200 dark:border-slate-700 hover:border-primary-300 dark:hover:border-primary-600 bg-white dark:bg-slate-800'
            }`}
          >
            {/* Checkmark */}
            {theme === t.id && (
              <div className="absolute top-2 right-2 w-5 h-5 bg-primary-400 rounded-full flex items-center justify-center">
                <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                </svg>
              </div>
            )}
            
            <div className="text-2xl mb-2">{t.icon}</div>
            <div className="font-medium text-slate-700 dark:text-slate-200">{t.name}</div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{t.description}</div>
          </button>
        ))}
      </div>

      {/* Preview Section */}
      <div className="pt-4 border-t border-slate-200/60 dark:border-slate-700/60">
        <h4 className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-4">配色预览</h4>
        <div className="flex gap-3">
          <div className="flex-1 p-4 rounded-xl bg-surface-50 dark:bg-slate-900 border border-slate-200/60 dark:border-slate-700/60">
            <div className="flex items-center gap-2 mb-3">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-primary-400 to-primary-500" />
              <div>
                <div className="text-sm font-medium text-slate-700 dark:text-slate-200">主色调</div>
                <div className="text-[10px] text-slate-500">Sky Blue</div>
              </div>
            </div>
            <div className="flex gap-1.5">
              {['bg-primary-300', 'bg-primary-400', 'bg-primary-500', 'bg-primary-600'].map((bg, i) => (
                <div key={i} className={`w-6 h-6 rounded-md ${bg}`} />
              ))}
            </div>
          </div>
          <div className="flex-1 p-4 rounded-xl bg-surface-50 dark:bg-slate-900 border border-slate-200/60 dark:border-slate-700/60">
            <div className="flex items-center gap-2 mb-3">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-surface-100 to-surface-200 dark:from-slate-700 dark:to-slate-800" />
              <div>
                <div className="text-sm font-medium text-slate-700 dark:text-slate-200">背景色</div>
                <div className="text-[10px] text-slate-500">Cream / Slate</div>
              </div>
            </div>
            <div className="flex gap-1.5">
              {['bg-surface-50', 'bg-surface-100', 'bg-surface-200', 'dark:bg-slate-800'].map((bg, i) => (
                <div key={i} className={`w-6 h-6 rounded-md border border-slate-200/40 dark:border-slate-600/40 ${bg.includes('dark:') ? 'bg-slate-800' : bg}`} />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// Hotkey Panel Component
function HotkeyPanel() {
  const [hotkey, setHotkey] = useState<string>('')
  const [recording, setRecording] = useState(false)
  const [status, setStatus] = useState<'idle' | 'saved' | 'error'>('idle')
  const [errorMsg, setErrorMsg] = useState('')

  useEffect(() => {
    fetch(`${API_BASE}/settings/global_hotkey`)
      .then((r) => r.json())
      .then(({ value }) => { if (value && value !== '-disabled') setHotkey(value) })
      .catch(() => {})
  }, [])

  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    e.preventDefault()
    const combo = formatKeys(e)
    if (combo) setHotkey(combo)
  }, [])

  const handleKeyUp = useCallback(() => {
    setRecording(false)
    window.removeEventListener('keydown', handleKeyDown)
    window.removeEventListener('keyup', handleKeyUp)
  }, [handleKeyDown])

  const startRecording = () => {
    setRecording(true)
    setStatus('idle')
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keyup', handleKeyUp)
  }

  const save = async () => {
    try {
      await unregisterAll()
      if (hotkey) {
        await register(hotkey, async () => {
          const win = getCurrentWindow()
          await win.show()
          await win.setFocus()
          window.dispatchEvent(new CustomEvent('focus-input'))
        })
      }
      await fetch(`${API_BASE}/settings/global_hotkey`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value: hotkey || '-disabled' }),
      })
      setStatus('saved')
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : '注册失败')
      setStatus('error')
    }
  }

  const disable = async () => {
    await unregisterAll()
    await fetch(`${API_BASE}/settings/global_hotkey`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: '-disabled' }),
    })
    setHotkey('')
    setStatus('saved')
  }

  return (
    <div className="p-8 space-y-6">
      <div>
        <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200 mb-1">全局快捷键</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          设置快捷键，在任意位置唤起应用并聚焦输入框
        </p>
      </div>

      <div>
        <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">当前快捷键</label>
        <div className="flex items-center gap-3">
          <div
            onClick={startRecording}
            className={`flex-1 h-20 flex items-center justify-center rounded-xl border-2 border-dashed cursor-pointer select-none transition-all duration-200 ${
              recording
                ? 'border-primary-400 bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:border-primary-300 dark:hover:border-primary-600 hover:bg-surface-50 dark:hover:bg-slate-800/50'
            }`}
          >
            <div className="text-center">
              {recording ? (
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 bg-primary-400 rounded-full animate-pulse" />
                  <span className="text-lg font-medium">按下组合键...</span>
                </div>
              ) : hotkey ? (
                <span className="text-2xl font-semibold font-mono">{hotkey}</span>
              ) : (
                <span className="text-sm">点击录制快捷键</span>
              )}
            </div>
          </div>
          <button
            onClick={disable}
            className="h-11 px-4 text-sm border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors duration-150 cursor-pointer"
          >
            禁用
          </button>
        </div>
        <p className="mt-2 text-[11px] text-slate-400 dark:text-slate-500">
          支持 Command/Ctrl + Alt/Option + Shift + 字母键
        </p>
      </div>

      <div className="flex items-center gap-3 pt-2">
        <button
          onClick={save}
          disabled={!hotkey}
          className="btn-primary h-10 px-6 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
        >
          保存
        </button>
        {status === 'saved' && (
          <span className="flex items-center gap-1.5 text-sm text-green-600 dark:text-green-400">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
            已保存
          </span>
        )}
        {status === 'error' && (
          <span className="text-sm text-red-500 dark:text-red-400">{errorMsg}</span>
        )}
      </div>
    </div>
  )
}

// Model Config Panel Component
function ModelPanel() {
  const { configs, saveConfig, updateConfig, deleteConfig, testConnection } = useConfigStore()
  const { error } = useToastStore()
  const { confirm } = useConfirmDialog()
  const [form, setForm] = useState(EMPTY_FORM)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ success: boolean; latency?: number; error?: string } | null>(null)
  const [saving, setSaving] = useState(false)

  const startEdit = (config: ModelConfig) => {
    setEditingId(config.id)
    setForm({
      name: config.name,
      apiKey: config.apiKey,
      baseUrl: config.baseUrl,
      model: config.model,
      maxTokens: config.maxTokens,
      temperature: config.temperature,
      isDefault: config.isDefault,
    })
    setTestResult(null)
  }

  const resetForm = () => {
    setEditingId(null)
    setForm(EMPTY_FORM)
    setTestResult(null)
  }

  const handleTest = async () => {
    setTesting(true)
    setTestResult(null)
    const result = await testConnection({ ...form, id: '', createdAt: 0, updatedAt: 0 })
    setTestResult(result)
    setTesting(false)
  }

  const handleSave = async () => {
    if (!form.name || !form.apiKey || !form.baseUrl || !form.model) {
      error('请填写所有必填字段')
      return
    }
    setSaving(true)
    try {
      if (editingId) {
        await updateConfig(editingId, { ...form, updatedAt: Date.now() })
      } else {
        await saveConfig(form)
      }
      resetForm()
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string) => {
    const confirmed = await confirm({
      title: '删除配置',
      message: '确认删除此配置？此操作不可撤销。',
      variant: 'danger',
      confirmLabel: '删除',
      cancelLabel: '取消',
    })
    if (!confirmed) return
    const result = await deleteConfig(id)
    if (!result.success) error(result.error || '删除失败')
    if (editingId === id) resetForm()
  }

  return (
    <div className="flex flex-1 overflow-hidden">
      {/* Config list - left panel */}
      <div className="w-[220px] border-r border-slate-100 dark:border-slate-800/60 overflow-y-auto p-3 bg-surface-50/50 dark:bg-slate-900/30">
        <button
          onClick={resetForm}
          className={`w-full h-10 flex items-center justify-center gap-2 rounded-lg text-sm mb-2 transition-all duration-200 cursor-pointer font-medium ${
            !editingId
              ? 'bg-primary-400 text-white shadow-sm'
              : 'bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400 hover:bg-primary-100 dark:hover:bg-primary-900/30'
          }`}
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
          新建配置
        </button>

        <div className="space-y-1">
          {configs.map((c) => (
            <div
              key={c.id}
              className={`group flex items-center h-11 px-3 rounded-lg text-sm cursor-pointer transition-all duration-150 ${
                editingId === c.id
                  ? 'bg-white dark:bg-slate-800 text-primary-600 dark:text-primary-400 shadow-sm border border-primary-200/60 dark:border-primary-700/40'
                  : 'hover:bg-white dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
              onClick={() => startEdit(c)}
            >
              <div className="w-2 h-2 rounded-full bg-primary-400 mr-2.5 flex-shrink-0" />
              <span className="flex-1 truncate">{c.name}</span>
              {c.isDefault && (
                <span className="text-[10px] px-1.5 py-0.5 bg-primary-100 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400 rounded ml-1 shrink-0">
                  默认
                </span>
              )}
              <button
                onClick={(e) => { e.stopPropagation(); handleDelete(c.id) }}
                className="opacity-0 group-hover:opacity-100 ml-1 p-1 text-red-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded transition-all cursor-pointer"
              >
                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Form - right panel */}
      <div className="flex-1 overflow-y-auto p-6">
        <div className="max-w-md space-y-5">
          {/* Config Name */}
          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              配置名称 <span className="text-red-400">*</span>
            </label>
            <input
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="例如：GPT-4o"
              className="input-base"
            />
          </div>

          {/* API Key */}
          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              API Key <span className="text-red-400">*</span>
            </label>
            <input
              type="password"
              value={form.apiKey}
              onChange={(e) => setForm((f) => ({ ...f, apiKey: e.target.value }))}
              placeholder="sk-..."
              className="input-base"
            />
          </div>

          {/* Base URL */}
          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              API 端点 <span className="text-red-400">*</span>
            </label>
            <input
              value={form.baseUrl}
              onChange={(e) => setForm((f) => ({ ...f, baseUrl: e.target.value }))}
              placeholder="https://api.openai.com/v1"
              className="input-base"
            />
          </div>

          {/* Model */}
          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              模型名称 <span className="text-red-400">*</span>
            </label>
            <input
              value={form.model}
              onChange={(e) => setForm((f) => ({ ...f, model: e.target.value }))}
              placeholder="gpt-4o-mini"
              className="input-base"
            />
          </div>

          {/* Temperature & Max Tokens */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                Temperature
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.1"
                  value={form.temperature}
                  onChange={(e) => setForm((f) => ({ ...f, temperature: Number(e.target.value) }))}
                  className="flex-1 accent-primary-400 h-2"
                />
                <span className="w-10 text-center text-sm text-slate-600 dark:text-slate-400 font-mono">
                  {form.temperature}
                </span>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                Max Tokens
              </label>
              <input
                type="number"
                value={form.maxTokens}
                onChange={(e) => setForm((f) => ({ ...f, maxTokens: Number(e.target.value) }))}
                className="input-base h-9"
              />
            </div>
          </div>

          {/* Default checkbox */}
          <div className="flex items-center gap-2.5">
            <input
              type="checkbox"
              id="isDefault"
              checked={form.isDefault}
              onChange={(e) => setForm((f) => ({ ...f, isDefault: e.target.checked }))}
              className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-primary-500 focus:ring-primary-400 cursor-pointer"
            />
            <label htmlFor="isDefault" className="text-sm text-slate-600 dark:text-slate-400 cursor-pointer">
              设为默认配置
            </label>
          </div>

          {/* Test Result */}
          {testResult && (
            <div className={`flex items-center gap-2 px-4 py-3 rounded-lg text-sm ${
              testResult.success
                ? 'bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400 border border-green-200/60 dark:border-green-800/40'
                : 'bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 border border-red-200/60 dark:border-red-800/40'
            }`}>
              <svg className="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                {testResult.success ? (
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                ) : (
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                )}
              </svg>
              {testResult.success
                ? `连接成功，延迟 ${testResult.latency}ms`
                : `连接失败：${testResult.error}`}
            </div>
          )}

          {/* Actions */}
          <div className="flex gap-3 pt-2">
            <button
              onClick={handleTest}
              disabled={testing || !form.apiKey || !form.baseUrl}
              className="btn-secondary h-10 px-5 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {testing ? (
                <span className="flex items-center gap-2">
                  <span className="w-3 h-3 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" />
                  测试中...
                </span>
              ) : '测试连接'}
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="btn-primary h-10 px-5 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? '保存中...' : editingId ? '更新配置' : '保存配置'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// Main ConfigModal Component
export function ConfigModal() {
  const { closeConfigModal } = useUIStore()
  const [tab, setTab] = useState<'model' | 'hotkey' | 'theme' | 'sandbox'>('model')

  const tabs = [
    { id: 'model' as const, label: '模型', icon: TabIcons.model },
    { id: 'hotkey' as const, label: '快捷键', icon: TabIcons.hotkey },
    { id: 'theme' as const, label: '主题', icon: TabIcons.theme },
    { id: 'sandbox' as const, label: '权限', icon: TabIcons.sandbox },
  ]

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="glass rounded-2xl shadow-2xl w-[780px] max-h-[600px] flex flex-col overflow-hidden border border-slate-200/60 dark:border-slate-700/60 animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100/80 dark:border-slate-800/60">
          <div className="flex items-center gap-6">
            <h2 className="text-lg font-semibold font-display text-slate-800 dark:text-slate-200">设置</h2>
            
            {/* Tab Navigation */}
            <div className="flex gap-1 bg-surface-100 dark:bg-slate-800 rounded-lg p-1">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-all duration-150 cursor-pointer ${
                    tab === t.id
                      ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-slate-200 shadow-sm'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'
                  }`}
                >
                  {t.icon}
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          
          <div className="flex items-center gap-2">
            <SubscriptionBanner />
            <button
              onClick={closeConfigModal}
              className="w-7 h-7 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors duration-150 cursor-pointer text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
            >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-hidden">
          {tab === 'model' && <ModelPanel />}
          {tab === 'hotkey' && <HotkeyPanel />}
          {tab === 'theme' && <ThemePanel />}
          {tab === 'sandbox' && <SandboxSettings />}
        </div>
      </div>
    </div>
  )
}
