import { useState } from 'react'
import { useConfigStore } from '../../../stores/configStore'
import { useToastStore } from '../../../stores/toastStore'
import { useConfirmDialog } from '../../../stores/confirmDialogStore'

import { ModelConfig } from '../../../types'

const PRESETS = [
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo'],
    docsUrl: 'https://platform.openai.com/docs',
    color: 'bg-emerald-500',
  },
  {
    id: 'minimax',
    label: 'Minimax',
    baseUrl: 'https://api.minimaxi.com/v1',
    models: ['MiniMax-M2', 'MiniMax-M2.5'],
    docsUrl: 'https://platform.minimaxi.com/docs/api-reference/api-overview',
    color: 'bg-violet-500',
  },
  {
    id: 'qianwen',
    label: '通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: ['qwen3-max', 'qwen3.5-plus'],
    docsUrl: 'https://help.aliyun.com/zh/model-studio/model-pricing',
    color: 'bg-orange-500',
  },
  {
    id: 'kimi',
    label: 'Kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    models: ['kimi-k2.5', 'kimi-k2-thinking', 'kimi-k2-thinking-turbo'],
    docsUrl: 'https://platform.moonshot.cn/docs/overview',
    color: 'bg-blue-500',
  },
] as const

const EMPTY_FORM = {
  name: '',
  apiKey: '',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  maxTokens: 2048,
  temperature: 0.7,
  isDefault: false,
}

const AVATAR_COLORS = [
  'bg-blue-500', 'bg-violet-500', 'bg-emerald-500',
  'bg-orange-500', 'bg-rose-500', 'bg-teal-500',
  'bg-amber-500', 'bg-indigo-500',
]

function getAvatarColor(name: string): string {
  return AVATAR_COLORS[(name.charCodeAt(0) || 0) % AVATAR_COLORS.length]
}

function FieldLabel({ children, required }: { children: React.ReactNode; required?: boolean }) {
  return (
    <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5 uppercase tracking-wide">
      {children}
      {required && <span className="text-red-400 ml-0.5 normal-case tracking-normal">*</span>}
    </label>
  )
}

function SectionDivider({ title }: { title: string }) {
  return (
    <div className="flex items-center gap-3 pt-1">
      <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-widest whitespace-nowrap">{title}</span>
      <div className="flex-1 h-px bg-slate-100 dark:bg-slate-800" />
    </div>
  )
}

function SettingsPanel() {
  const { configs, updateConfig } = useConfigStore()
  const currentDefault = configs.find((c) => c.isDefault) ?? configs[0]

  const handleDefaultChange = async (id: string) => {
    await updateConfig(id, { isDefault: true })
    const currentConfigs = useConfigStore.getState().configs
    for (const c of currentConfigs) {
      if (c.id !== id && c.isDefault) {
        await updateConfig(c.id, { isDefault: false })
      }
    }
  }

  if (configs.length === 0) {
    return (
      <div className="p-6">
        <p className="text-sm text-slate-400 dark:text-slate-500">暂无配置，请先添加一个模型配置。</p>
      </div>
    )
  }

  return (
    <div className="p-6 space-y-6">
      <div>
        <h3 className="text-base font-semibold text-slate-800 dark:text-slate-200">模型设置</h3>
        <p className="text-sm text-slate-400 dark:text-slate-500 mt-0.5">配置默认模型</p>
      </div>
      <div>
        <FieldLabel>默认模型</FieldLabel>
        <p className="text-xs text-slate-400 dark:text-slate-500 mb-2">Agent 工作模型</p>
        <select
          value={currentDefault?.id ?? ''}
          onChange={(e) => handleDefaultChange(e.target.value)}
          className="input-base"
        >
          {configs.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </div>
    </div>
  )
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center h-full py-20 text-center px-8">
      <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center mb-4">
        <svg className="w-6 h-6 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
        </svg>
      </div>
      <p className="text-sm font-medium text-slate-600 dark:text-slate-300">暂无配置</p>
      <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">点击 + 新建第一个配置</p>
    </div>
  )
}

function ModelPanel() {
  const { configs, saveConfig, updateConfig, deleteConfig, testConnection } = useConfigStore()
  const { error } = useToastStore()
  const { confirm } = useConfirmDialog()
  const [form, setForm] = useState(EMPTY_FORM)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [selectedPreset, setSelectedPreset] = useState<string>('')
  const [customModel, setCustomModel] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ success: boolean; latency?: number; error?: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [formActive, setFormActive] = useState(false)
  const [providerApiKey, setProviderApiKey] = useState('')
  const [addingModel, setAddingModel] = useState(false)
  const [newModelName, setNewModelName] = useState('')

  const activePreset = PRESETS.find((p) => p.id === selectedPreset)
  const providerConfigs = activePreset ? configs.filter((c) => c.baseUrl === activePreset.baseUrl) : []

  const updateForm = (updates: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...updates }))
    setTestResult(null)
  }

  const startEdit = (config: ModelConfig) => {
    setEditingId(config.id)
    const preset = PRESETS.find((p) => p.baseUrl === config.baseUrl)
    setSelectedPreset(preset?.id ?? '')
    setCustomModel(preset ? !(preset.models as readonly string[]).includes(config.model) : true)
    setForm({ name: config.name, apiKey: config.apiKey, baseUrl: config.baseUrl, model: config.model, maxTokens: config.maxTokens, temperature: config.temperature, isDefault: config.isDefault })
    setTestResult(null)
  }

  const resetForm = () => {
    setEditingId(null)
    setSelectedPreset('')
    setCustomModel(false)
    setForm(EMPTY_FORM)
    setTestResult(null)
    setShowSettings(false)
    setFormActive(false)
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
        // Stay on the same config — form and editingId remain set, sidebar stays highlighted
        setFormActive(true)
        setShowSettings(false)
      } else {
        const newConfig = await saveConfig(form)
        // Auto-select the newly created config in the sidebar
        startEdit(newConfig)
        setFormActive(true)
        setShowSettings(false)
      }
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

  const handleAddModel = async () => {
    if (!newModelName.trim()) { error('请填写模型名称'); return }
    if (!activePreset) return
    await saveConfig({
      name: `${activePreset.label} - ${newModelName.trim()}`,
      apiKey: providerApiKey,
      baseUrl: activePreset.baseUrl,
      model: newModelName.trim(),
      maxTokens: EMPTY_FORM.maxTokens,
      temperature: EMPTY_FORM.temperature,
      isDefault: false,
    })
    setNewModelName('')
    setAddingModel(false)
  }

  const handleSaveProviderApiKey = async () => {
    if (!providerApiKey) { error('请填写 API Key'); return }
    if (!activePreset) return
    const currentProviderConfigs = useConfigStore.getState().configs.filter((c) => c.baseUrl === activePreset.baseUrl)
    for (const c of currentProviderConfigs) {
      await updateConfig(c.id, { apiKey: providerApiKey, updatedAt: Date.now() })
    }
  }

  return (
    <div className="flex h-full overflow-hidden">
      {/* Sidebar */}
      <div className="w-[200px] border-r border-slate-100 dark:border-slate-800/60 flex flex-col bg-surface-50/50 dark:bg-slate-900/30">
        {/* 模型设置 entry */}
        <div className="px-2 pt-2">
          <button
            onClick={() => { setShowSettings(true); setEditingId(null); setTestResult(null); setFormActive(false) }}
            className={`w-full flex items-center gap-2.5 h-10 px-2.5 rounded-lg text-[13px] transition-all duration-150 cursor-pointer ${
              showSettings
                ? 'bg-white dark:bg-slate-800 text-primary-600 dark:text-primary-400 shadow-sm border border-primary-200/60 dark:border-primary-700/40 font-medium'
                : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <svg className="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            <span>模型设置</span>
          </button>
        </div>

        {/* Divider */}
        <div className="mx-3 border-t border-slate-100 dark:border-slate-800/60 my-2" />

        {/* Preset providers */}
        <div className="px-2 space-y-0.5">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              onClick={() => {
                setEditingId(null)
                setSelectedPreset(p.id)
                setCustomModel(false)
                setTestResult(null)
                setFormActive(true)
                setShowSettings(false)
                setAddingModel(false)
                setNewModelName('')
                const existing = configs.find((c) => c.baseUrl === p.baseUrl)
                setProviderApiKey(existing?.apiKey ?? '')
              }}
              className={`w-full flex items-center gap-2.5 h-10 px-2 rounded-lg text-[13px] transition-all duration-150 cursor-pointer ${
                !showSettings && !editingId && selectedPreset === p.id
                  ? 'bg-white dark:bg-slate-800 text-primary-600 dark:text-primary-400 shadow-sm border border-primary-200/60 dark:border-primary-700/40 font-medium'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <div className={`w-6 h-6 rounded-md flex-shrink-0 flex items-center justify-center text-white text-[11px] font-bold ${p.color}`}>
                {p.label.charAt(0).toUpperCase()}
              </div>
              <span className="flex-1 truncate text-left">{p.label}</span>
            </button>
          ))}
        </div>

        {/* Divider */}
        <div className="mx-3 border-t border-slate-100 dark:border-slate-800/60 my-2" />

        {/* Config list */}
        <div className="flex-1 overflow-y-auto px-2">
          <div className="space-y-0.5">
            {configs.map((c) => (
              <button
                key={c.id}
                title={c.name}
                onClick={() => { setShowSettings(false); startEdit(c); setFormActive(true) }}
                className={`w-full flex items-center gap-2.5 h-10 px-2 rounded-lg text-[13px] transition-all duration-150 cursor-pointer ${
                  !showSettings && editingId === c.id
                    ? 'bg-white dark:bg-slate-800 text-primary-600 dark:text-primary-400 shadow-sm border border-primary-200/60 dark:border-primary-700/40 font-medium'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <div className={`w-6 h-6 rounded-md flex-shrink-0 flex items-center justify-center text-white text-[11px] font-bold ${getAvatarColor(c.name)}`}>
                  {c.name.charAt(0).toUpperCase()}
                </div>
                <span className="flex-1 truncate text-left">{c.name}</span>
                {c.isDefault && (
                  <span className="text-[9px] px-1 py-0.5 bg-primary-100 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400 rounded font-medium shrink-0">默认</span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Bottom action bar */}
        <div className="flex items-center border-t border-slate-100 dark:border-slate-800/60">
          <button
            onClick={() => { resetForm(); setFormActive(true) }}
            title="新建配置"
            className="flex-1 h-10 flex items-center justify-center text-slate-400 dark:text-slate-500 hover:text-primary-500 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-all cursor-pointer"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
            </svg>
          </button>
          <div className="w-px h-5 bg-slate-100 dark:bg-slate-800" />
          <button
            onClick={() => editingId && handleDelete(editingId)}
            disabled={!editingId || showSettings}
            title="删除配置"
            className="flex-1 h-10 flex items-center justify-center text-slate-400 dark:text-slate-500 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-all cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-slate-400 dark:disabled:hover:text-slate-500"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
          </button>
        </div>
      </div>

      {/* Right panel */}
      <div className="flex-1 overflow-y-auto">
        {showSettings ? (
          <SettingsPanel />
        ) : !formActive ? (
          <EmptyState />
        ) : selectedPreset && !editingId && activePreset ? (
          <div className="p-6 max-w-lg space-y-6">
            <div>
              <h3 className="text-base font-semibold text-slate-800 dark:text-slate-200">{activePreset.label}</h3>
              <p className="text-sm text-slate-400 dark:text-slate-500 mt-0.5">管理 {activePreset.label} 模型配置</p>
            </div>

            <div>
              <FieldLabel required>API Key</FieldLabel>
              <input
                type="password"
                value={providerApiKey}
                onChange={(e) => setProviderApiKey(e.target.value)}
                placeholder="sk-..."
                className="input-base font-mono text-sm"
              />
              <p className="mt-1 text-xs text-slate-400 dark:text-slate-500 flex items-center gap-1">
                <svg className="w-3 h-3 text-green-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                </svg>
                AES-256-GCM 加密存储，仅保存在本地
              </p>
            </div>

            <div>
              <FieldLabel>API 端点</FieldLabel>
              <div className="input-base font-mono text-sm text-slate-400 dark:text-slate-500 bg-slate-50 dark:bg-slate-800/50 cursor-default select-all">
                {activePreset.baseUrl}
              </div>
            </div>

            <div>
              <FieldLabel>已配置模型</FieldLabel>
              <div className="space-y-1.5">
                {providerConfigs.length === 0 && (
                  <p className="text-sm text-slate-400 dark:text-slate-500 py-1">暂无模型，请点击下方添加</p>
                )}
                {providerConfigs.map((c) => (
                  <div key={c.id} className="flex items-center gap-2.5 px-3 py-2.5 bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700 rounded-lg group">
                    <svg className="w-3.5 h-3.5 text-primary-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                    </svg>
                    <span className="flex-1 text-sm text-slate-700 dark:text-slate-300 truncate">{c.model}</span>
                    {c.isDefault && (
                      <span className="text-[10px] px-1.5 py-0.5 bg-primary-100 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400 rounded font-medium shrink-0">默认</span>
                    )}
                    <button
                      onClick={() => handleDelete(c.id)}
                      title="删除"
                      className="w-5 h-5 flex items-center justify-center rounded text-slate-300 dark:text-slate-600 hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors cursor-pointer opacity-0 group-hover:opacity-100"
                    >
                      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {addingModel ? (
              <div className="flex items-center gap-2">
                <input
                  autoFocus
                  value={newModelName}
                  onChange={(e) => setNewModelName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddModel()
                    if (e.key === 'Escape') { setAddingModel(false); setNewModelName('') }
                  }}
                  placeholder="模型名称，例如 gpt-4o"
                  className="input-base flex-1 text-sm"
                />
                <button onClick={handleAddModel} className="btn-primary h-9 px-3 text-sm shrink-0">添加</button>
                <button onClick={() => { setAddingModel(false); setNewModelName('') }} className="btn-secondary h-9 px-3 text-sm shrink-0">取消</button>
              </div>
            ) : (
              <button
                onClick={() => setAddingModel(true)}
                className="flex items-center gap-1.5 text-sm text-primary-500 dark:text-primary-400 hover:text-primary-600 dark:hover:text-primary-300 transition-colors cursor-pointer"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
                </svg>
                添加模型
              </button>
            )}

            {providerConfigs.length > 0 && (
              <div className="flex gap-2.5 pt-1">
                <button
                  onClick={handleSaveProviderApiKey}
                  className="btn-primary h-9 px-5 text-sm flex items-center gap-2"
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                  保存 API Key
                </button>
              </div>
            )}
          </div>
        ) : (
        <div className="p-6 max-w-lg space-y-6">

          <SectionDivider title="基础配置" />

          {/* Name */}
          <div>
            <FieldLabel required>配置名称</FieldLabel>
            <input
              value={form.name}
              onChange={(e) => updateForm({ name: e.target.value })}
              placeholder="例如：GPT-4o"
              className="input-base"
            />
          </div>

          {/* API Key */}
          <div>
            <FieldLabel required>API Key</FieldLabel>
            <input
              type="password"
              value={form.apiKey}
              onChange={(e) => updateForm({ apiKey: e.target.value })}
              placeholder="sk-..."
              className="input-base font-mono text-sm"
            />
            <p className="mt-1 text-xs text-slate-400 dark:text-slate-500 flex items-center gap-1">
              <svg className="w-3 h-3 text-green-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
              AES-256-GCM 加密存储，仅保存在本地
            </p>
          </div>

          {/* Base URL */}
          <div>
            <FieldLabel required>API 端点</FieldLabel>
            <input
              value={form.baseUrl}
              onChange={(e) => updateForm({ baseUrl: e.target.value })}
              placeholder="https://api.openai.com/v1"
              className="input-base font-mono text-sm"
            />
          </div>

          {/* Model */}
          <div>
            <FieldLabel required>模型名称</FieldLabel>
            {selectedPreset && !customModel ? (
              <select
                value={form.model}
                onChange={(e) => {
                  if (e.target.value === '__custom__') {
                    setCustomModel(true)
                    updateForm({ model: '' })
                  } else {
                    updateForm({ model: e.target.value })
                  }
                }}
                className="input-base"
              >
                {PRESETS.find((p) => p.id === selectedPreset)!.models.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
                <option value="__custom__">自定义模型…</option>
              </select>
            ) : (
              <input
                value={form.model}
                onChange={(e) => updateForm({ model: e.target.value })}
                placeholder="gpt-4o-mini"
                className="input-base"
              />
            )}
          </div>

          <SectionDivider title="参数设置" />

          {/* Temperature & Max Tokens */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <FieldLabel>Temperature</FieldLabel>
                <span className="text-xs font-mono font-semibold text-primary-500 dark:text-primary-400 bg-primary-50 dark:bg-primary-900/20 px-1.5 py-0.5 rounded">
                  {form.temperature}
                </span>
              </div>
              <div className="pt-1">
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.1"
                  value={form.temperature}
                  onChange={(e) => updateForm({ temperature: Number(e.target.value) })}
                  className="w-full accent-primary-400 h-1.5 cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-slate-400 mt-1">
                  <span>精确</span>
                  <span>创意</span>
                </div>
              </div>
            </div>
            <div>
              <FieldLabel>Max Tokens</FieldLabel>
              <input
                type="number"
                value={form.maxTokens}
                onChange={(e) => { const n = parseInt(e.target.value, 10); updateForm({ maxTokens: isNaN(n) ? 0 : n }) }}
                className="input-base"
              />
            </div>
          </div>

          {/* Default Toggle */}
          <div className="flex items-center justify-between py-3 px-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
            <div>
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">设为默认配置</p>
              <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">新对话将自动使用此配置</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={form.isDefault}
              onClick={() => updateForm({ isDefault: !form.isDefault })}
              className={`relative w-10 h-6 rounded-full transition-colors duration-200 cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary-400/30 ${
                form.isDefault ? 'bg-primary-400' : 'bg-slate-200 dark:bg-slate-700'
              }`}
            >
              <span
                className={`absolute top-1 left-1 w-4 h-4 bg-white rounded-full shadow-sm transition-transform duration-200 ${
                  form.isDefault ? 'translate-x-4' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Test Result */}
          {testResult && (
            <div className={`flex items-start gap-3 px-4 py-3 rounded-xl text-sm border ${
              testResult.success
                ? 'bg-green-50 dark:bg-green-900/10 text-green-700 dark:text-green-400 border-green-200/60 dark:border-green-800/40'
                : 'bg-red-50 dark:bg-red-900/10 text-red-700 dark:text-red-400 border-red-200/60 dark:border-red-800/40'
            }`}>
              <div className={`mt-0.5 w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 ${
                testResult.success ? 'bg-green-100 dark:bg-green-900/30' : 'bg-red-100 dark:bg-red-900/30'
              }`}>
                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  {testResult.success
                    ? <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                    : <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />}
                </svg>
              </div>
              <div>
                <p className="font-medium">{testResult.success ? '连接成功' : '连接失败'}</p>
                <p className="text-xs mt-0.5 opacity-80">
                  {testResult.success ? `延迟 ${testResult.latency}ms` : testResult.error}
                </p>
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="flex gap-2.5 pt-1">
            <button
              onClick={handleTest}
              disabled={testing || !form.apiKey || !form.baseUrl}
              className="btn-secondary h-9 px-4 text-sm disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2"
            >
              {testing ? (
                <>
                  <span className="w-3.5 h-3.5 border-2 border-slate-400 border-t-transparent rounded-full animate-spin" />
                  测试中...
                </>
              ) : (
                <>
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                  测试连接
                </>
              )}
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="btn-primary h-9 px-5 text-sm disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2"
            >
              {saving ? (
                <>
                  <span className="w-3.5 h-3.5 border-2 border-white/50 border-t-white rounded-full animate-spin" />
                  保存中...
                </>
              ) : (
                <>
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                  {editingId ? '更新配置' : '保存配置'}
                </>
              )}
            </button>
          </div>
        </div>
        )}
      </div>
    </div>
  )
}

export function ModelSection() {
  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-hidden">
        <ModelPanel />
      </div>
    </div>
  )
}

