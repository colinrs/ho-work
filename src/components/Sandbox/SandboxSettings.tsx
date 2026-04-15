import { useState, useEffect } from 'react'
import { useSandboxStore } from '../../stores/sandboxStore'
import { API_BASE } from '../../config'
import type { Tool } from '../../types'

type PermValue = 'auto' | 'confirm'
type ToolOverride = 'follow' | 'auto' | 'confirm'

export function SandboxSettings() {
  const {
    filePermissions,
    searchProvider,
    searchApiKey,
    loadPermissions,
    addFolder,
    removeFolder,
    setSearchProvider,
    setSearchApiKey,
  } = useSandboxStore()

  const [apiKeyInput, setApiKeyInput] = useState('')
  const [apiKeySaved, setApiKeySaved] = useState(false)
  const [toolPermWrite, setToolPermWrite] = useState<PermValue>('confirm')
  const [toolPermExecute, setToolPermExecute] = useState<PermValue>('confirm')
  const [tools, setTools] = useState<Tool[]>([])
  const [toolOverrides, setToolOverrides] = useState<Record<string, ToolOverride>>({})
  const [expandedCategory, setExpandedCategory] = useState<'write' | 'execute' | null>(null)

  useEffect(() => {
    loadPermissions()
    fetch(`${API_BASE}/settings/tool_permission_write`).then((r) => r.json()).catch(() => ({ value: 'confirm' })).then(({ value }) => setToolPermWrite(value === 'auto' ? 'auto' : 'confirm'))
    fetch(`${API_BASE}/settings/tool_permission_execute`).then((r) => r.json()).catch(() => ({ value: 'confirm' })).then(({ value }) => setToolPermExecute(value === 'auto' ? 'auto' : 'confirm'))
    fetch(`${API_BASE}/tools`).then((r) => r.json()).then((list: Tool[]) => setTools(list)).catch(() => {})
  }, [loadPermissions])

  // Load per-tool overrides when tools are available
  useEffect(() => {
    if (tools.length === 0) return
    const relevantTools = tools.filter(t => t.sensitivity === 'write' || t.sensitivity === 'execute')
    Promise.all(
      relevantTools.map(t =>
        fetch(`${API_BASE}/settings/tool_permission_override_${t.name}`)
          .then(r => r.json())
          .then(({ value }) => ({ name: t.name, value: (value === 'auto' || value === 'confirm') ? value as ToolOverride : 'follow' }))
          .catch(() => ({ name: t.name, value: 'follow' as ToolOverride }))
      )
    ).then(results => {
      const map: Record<string, ToolOverride> = {}
      results.forEach(({ name, value }) => { map[name] = value })
      setToolOverrides(map)
    })
  }, [tools])

  useEffect(() => {
    setApiKeyInput(searchApiKey)
  }, [searchApiKey])

  const saveToolPerm = async (key: string, value: string) => {
    await fetch(`${API_BASE}/settings/${key}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value }),
    })
  }

  const saveToolOverride = async (toolName: string, value: ToolOverride) => {
    setToolOverrides(prev => ({ ...prev, [toolName]: value }))
    await fetch(`${API_BASE}/settings/tool_permission_override_${toolName}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: value === 'follow' ? '' : value }),
    })
  }

  return (
    <div className="p-6 space-y-8">

      {/* 文件夹权限 */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-900/20 flex items-center justify-center text-blue-500 dark:text-blue-400 shrink-0">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
              </svg>
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">文件夹权限</p>
              <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">AI 可读写的本地目录</p>
            </div>
          </div>
          <button
            onClick={addFolder}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-primary-600 dark:text-primary-400 bg-primary-50 dark:bg-primary-900/20 rounded-lg hover:bg-primary-100 dark:hover:bg-primary-900/30 transition-colors cursor-pointer"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
            </svg>
            添加文件夹
          </button>
        </div>

        {filePermissions.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/30">
            <svg className="w-8 h-8 text-slate-300 dark:text-slate-600 mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
            </svg>
            <p className="text-xs text-slate-400 dark:text-slate-500">暂未授权任何文件夹</p>
          </div>
        ) : (
          <div className="space-y-1.5">
            {filePermissions.map((path) => (
              <div key={path} className="flex items-center gap-2.5 px-3 py-2.5 bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700 rounded-lg group">
                <svg className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                </svg>
                <span className="font-mono text-xs text-slate-600 dark:text-slate-400 truncate flex-1">{path}</span>
                <button
                  onClick={() => removeFolder(path)}
                  className="w-5 h-5 flex items-center justify-center rounded text-slate-300 dark:text-slate-600 hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors cursor-pointer opacity-0 group-hover:opacity-100 shrink-0"
                  title="移除"
                >
                  <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="border-t border-slate-100 dark:border-slate-800" />

      {/* 搜索引擎 */}
      <section className="space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-violet-50 dark:bg-violet-900/20 flex items-center justify-center text-violet-500 dark:text-violet-400 shrink-0">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">搜索引擎</p>
            <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">配置 AI 网络搜索服务</p>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5 uppercase tracking-wide">搜索服务</label>
          <select
            value={searchProvider}
            onChange={(e) => setSearchProvider(e.target.value)}
            className="input-base cursor-pointer"
          >
            <option value="tavily">Tavily</option>
            <option value="serper">Serper</option>
            <option value="duckduckgo">DuckDuckGo（免费）</option>
          </select>
        </div>

        {searchProvider !== 'duckduckgo' && (
          <div>
            <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5 uppercase tracking-wide">API Key</label>
            <div className="flex gap-2">
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => { setApiKeyInput(e.target.value); setApiKeySaved(false) }}
                placeholder={searchProvider === 'tavily' ? 'tvly-...' : 'API Key'}
                className="input-base font-mono text-sm flex-1"
              />
              <button
                onClick={async () => { await setSearchApiKey(apiKeyInput); setApiKeySaved(true) }}
                disabled={apiKeyInput === searchApiKey}
                className="btn-primary px-4 text-sm disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
              >
                {apiKeySaved ? '已保存' : '保存'}
              </button>
            </div>
            <p className="mt-2 text-[11px] text-slate-400 dark:text-slate-500">API Key 将加密存储在本地</p>
          </div>
        )}
      </section>

      <div className="border-t border-slate-100 dark:border-slate-800" />

      {/* 工具权限 */}
      <section className="space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 flex items-center justify-center text-emerald-500 dark:text-emerald-400 shrink-0">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
            </svg>
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">工具权限</p>
            <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">控制 AI 调用工具时是否需要您的确认</p>
          </div>
        </div>

        <div className="space-y-3">
          {([
            { label: 'write 类工具', desc: '写文件、重命名等', key: 'tool_permission_write' as const, value: toolPermWrite, set: setToolPermWrite, sensitivity: 'write' as const },
            { label: 'execute 类工具', desc: '浏览器操作、命令等', key: 'tool_permission_execute' as const, value: toolPermExecute, set: setToolPermExecute, sensitivity: 'execute' as const },
          ]).map(({ label, desc, key, value, set, sensitivity }) => {
            const categoryTools = tools.filter(t => t.sensitivity === sensitivity)
            const isExpanded = expandedCategory === sensitivity
            const overriddenCount = categoryTools.filter(t => toolOverrides[t.name] && toolOverrides[t.name] !== 'follow').length

            return (
              <div key={key} className="border border-slate-100 dark:border-slate-700 rounded-xl overflow-hidden">
                {/* Category header row */}
                <div className="flex items-center justify-between gap-4 px-4 py-3 bg-white dark:bg-slate-800">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium text-slate-700 dark:text-slate-300">{label}</p>
                      {overriddenCount > 0 && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 font-medium">
                          {overriddenCount} 个单独设置
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">{desc}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      value={value}
                      aria-label={`${label}默认策略`}
                      onChange={async (e) => {
                        const v = e.target.value as PermValue
                        set(v)
                        await saveToolPerm(key, v)
                      }}
                      className="text-xs px-2.5 py-1.5 bg-slate-50 dark:bg-slate-700/50 border border-slate-200 dark:border-slate-600 rounded-lg text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-1 focus:ring-primary-400 cursor-pointer"
                    >
                      <option value="confirm">需要确认</option>
                      <option value="auto">自动执行</option>
                    </select>
                    {categoryTools.length > 0 && (
                      <button
                        onClick={() => setExpandedCategory(isExpanded ? null : sensitivity)}
                        aria-label={isExpanded ? '收起工具列表' : '展开工具列表'}
                        aria-expanded={isExpanded}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                      >
                        <svg
                          className={`w-4 h-4 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
                          fill="none" stroke="currentColor" viewBox="0 0 24 24"
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                        </svg>
                      </button>
                    )}
                  </div>
                </div>

                {/* Per-tool override list */}
                {isExpanded && categoryTools.length > 0 && (
                  <div className="border-t border-slate-100 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/30">
                    <div className="px-3 py-2">
                      <p className="text-[11px] text-slate-400 dark:text-slate-500 font-medium uppercase tracking-wide">
                        单独设置（覆盖分类默认值）
                      </p>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-700/60">
                      {categoryTools.map(tool => {
                        const override = toolOverrides[tool.name] ?? 'follow'
                        const hasOverride = override !== 'follow'
                        return (
                          <div key={tool.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <code className="text-xs font-mono text-slate-600 dark:text-slate-300">{tool.name}</code>
                                {hasOverride && (
                                  <span className={`text-[10px] px-1 py-0.5 rounded font-medium ${
                                    override === 'auto'
                                      ? 'bg-sky-100 dark:bg-sky-900/30 text-sky-600 dark:text-sky-400'
                                      : 'bg-orange-100 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400'
                                  }`}>
                                    {override === 'auto' ? '自动' : '确认'}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate mt-0.5">{tool.description}</p>
                            </div>
                            <select
                              value={override}
                              aria-label={`${tool.name} 权限设置`}
                              onChange={(e) => saveToolOverride(tool.name, e.target.value as ToolOverride)}
                              className="text-xs px-2 py-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 rounded-lg text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-1 focus:ring-primary-400 cursor-pointer shrink-0"
                            >
                              <option value="follow">跟随分类</option>
                              <option value="confirm">需要确认</option>
                              <option value="auto">自动执行</option>
                            </select>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}
