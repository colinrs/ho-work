import { useSkillStore } from '../../stores/skillStore'
import { useConfirmDialog } from '../../stores/confirmDialogStore'
import type { McpServerItem } from '../../types'
import { useState } from 'react'

const STATUS_BADGE: Record<McpServerItem['status'], { label: string; classes: string }> = {
  stopped: { label: '已停止', classes: 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400' },
  starting: { label: '启动中', classes: 'bg-yellow-50 dark:bg-yellow-900/20 text-yellow-600 dark:text-yellow-400' },
  running: { label: '运行中', classes: 'bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400' },
  error: { label: '错误', classes: 'bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400' },
}

export function McpServerList() {
  const { mcpServers, toggleMcpServer, startMcpServer, stopMcpServer, deleteMcpServer, createMcpServer } = useSkillStore()
  const { confirm } = useConfirmDialog()

  const [showForm, setShowForm] = useState(false)
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({})
  const [formType, setFormType] = useState<'stdio' | 'http'>('stdio')
  const [formName, setFormName] = useState('')
  const [formCommand, setFormCommand] = useState('')
  const [formArgs, setFormArgs] = useState('')
  const [formUrl, setFormUrl] = useState('')
  const [formHeaderKey, setFormHeaderKey] = useState('')
  const [formHeaderVal, setFormHeaderVal] = useState('')
  const [formHeaders, setFormHeaders] = useState<Record<string, string>>({})
  const [lastScan, setLastScan] = useState<{ riskLevel: string; findings: string[] } | null>(null)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

  const handleDeleteServer = async (srv: McpServerItem) => {
    const confirmed = await confirm({
      title: '删除 MCP 服务器',
      message: `确定删除 MCP 服务器「${srv.name}」？此操作不可撤销。`,
      variant: 'danger',
      confirmLabel: '删除',
      cancelLabel: '取消',
    })
    if (!confirmed) return
    deleteMcpServer(srv.id)
  }

  const handleAddHeader = () => {
    if (!formHeaderKey.trim()) return
    setFormHeaders((h) => ({ ...h, [formHeaderKey.trim()]: formHeaderVal }))
    setFormHeaderKey('')
    setFormHeaderVal('')
  }

  const handleRemoveHeader = (key: string) => {
    setFormHeaders((h) => { const n = { ...h }; delete n[key]; return n })
  }

  const handleCreate = async () => {
    if (!formName.trim()) return
    setCreating(true)
    setCreateError(null)
    try {
      const params = formType === 'http'
        ? { name: formName.trim(), type: 'http' as const, url: formUrl.trim(), headers: formHeaders }
        : { name: formName.trim(), type: 'stdio' as const, command: formCommand.trim(), args: formArgs.split(' ').filter(Boolean) }
      const { scan } = await createMcpServer(params)
      setLastScan(scan)
      setShowForm(false)
      setFormName(''); setFormCommand(''); setFormArgs(''); setFormUrl('')
      setFormHeaders({}); setFormHeaderKey(''); setFormHeaderVal('')
    } catch (err: any) {
      setCreateError(err.message)
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="space-y-3">
      {/* Add server button */}
      <button
        onClick={() => { setShowForm((v) => !v); setCreateError(null); setLastScan(null) }}
        className="w-full py-2 text-xs text-primary-600 dark:text-primary-400 border border-dashed border-primary-300 dark:border-primary-700 rounded-xl hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-colors cursor-pointer"
      >
        {showForm ? '取消' : '+ 添加 MCP 服务器'}
      </button>

      {/* Creation form */}
      {showForm && (
        <div className="p-3 rounded-xl bg-white dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60 space-y-2">
          {/* Name */}
          <input
            value={formName} onChange={(e) => setFormName(e.target.value)}
            placeholder="服务器名称"
            className="w-full px-2 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg outline-none focus:border-primary-400"
          />
          {/* Type selector */}
          <div className="flex gap-2">
            {(['stdio', 'http'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setFormType(t)}
                className={`px-3 py-1 text-xs rounded-lg border cursor-pointer transition-colors ${formType === t ? 'bg-primary-500 text-white border-primary-500' : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'}`}
              >
                {t === 'stdio' ? 'Stdio（本地进程）' : 'HTTP（远程）'}
              </button>
            ))}
          </div>
          {/* Stdio fields */}
          {formType === 'stdio' && (
            <>
              <input
                value={formCommand} onChange={(e) => setFormCommand(e.target.value)}
                placeholder="命令（如 npx）"
                className="w-full px-2 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg outline-none focus:border-primary-400"
              />
              <input
                value={formArgs} onChange={(e) => setFormArgs(e.target.value)}
                placeholder="参数（空格分隔，如 -y some-mcp-server）"
                className="w-full px-2 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg outline-none focus:border-primary-400"
              />
            </>
          )}
          {/* HTTP fields */}
          {formType === 'http' && (
            <>
              <input
                value={formUrl} onChange={(e) => setFormUrl(e.target.value)}
                placeholder="MCP 服务器 URL（如 https://example.com/mcp）"
                className="w-full px-2 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg outline-none focus:border-primary-400"
              />
              {/* Headers editor */}
              {Object.entries(formHeaders).map(([k, v]) => (
                <div key={k} className="flex items-center gap-1 text-xs">
                  <span className="flex-1 font-mono text-slate-500 truncate">{k}: {v}</span>
                  <button onClick={() => handleRemoveHeader(k)} className="text-red-400 hover:text-red-600 cursor-pointer">✕</button>
                </div>
              ))}
              <div className="flex gap-1">
                <input
                  value={formHeaderKey} onChange={(e) => setFormHeaderKey(e.target.value)}
                  placeholder="Header 名（如 Authorization）"
                  className="flex-1 px-2 py-1 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg outline-none focus:border-primary-400"
                />
                <input
                  value={formHeaderVal} onChange={(e) => setFormHeaderVal(e.target.value)}
                  placeholder="值（如 Bearer token）"
                  className="flex-1 px-2 py-1 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg outline-none focus:border-primary-400"
                />
                <button onClick={handleAddHeader} className="px-2 py-1 text-xs bg-slate-100 dark:bg-slate-700 rounded-lg cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-600">添加</button>
              </div>
            </>
          )}
          {createError && <p className="text-xs text-red-500">{createError}</p>}
          {lastScan && lastScan.riskLevel !== 'safe' && (
            <p className={`text-xs ${lastScan.riskLevel === 'warn' ? 'text-yellow-600 dark:text-yellow-400' : 'text-red-600 dark:text-red-400'}`}>
              安全扫描：{lastScan.findings.join('，')}
            </p>
          )}
          <button
            onClick={handleCreate}
            disabled={creating || !formName.trim() || (formType === 'http' && !formUrl.trim())}
            className="w-full py-1.5 text-xs bg-primary-500 hover:bg-primary-600 disabled:bg-slate-200 dark:disabled:bg-slate-700 disabled:text-slate-400 text-white rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            {creating ? '添加中...' : '添加服务器'}
          </button>
        </div>
      )}

      {/* Existing server list */}
      {mcpServers.length === 0 && !showForm && (
        <p className="text-xs text-slate-400 dark:text-slate-500 py-4">暂无已注册的 MCP 服务器</p>
      )}
      {mcpServers.map((srv) => {
        const badge = STATUS_BADGE[srv.status]
        return (
          <div
            key={srv.id}
            className="p-3 rounded-xl bg-white dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60"
          >
            <div className="flex items-center gap-2 mb-1">
              <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${badge.classes}`}>{badge.label}</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded font-medium bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400">
                {srv.type ?? 'stdio'}
              </span>
              <span className="text-sm font-medium text-slate-700 dark:text-slate-200 flex-1 truncate">{srv.name}</span>

              {/* Enable toggle */}
              <button
                onClick={() => toggleMcpServer(srv.id, !srv.enabled)}
                className={`relative inline-flex w-8 h-4 rounded-full transition-colors cursor-pointer shrink-0 ${srv.enabled ? 'bg-primary-500' : 'bg-slate-300 dark:bg-slate-600'}`}
                title={srv.enabled ? '禁用' : '启用'}
              >
                <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-white shadow transition-transform ${srv.enabled ? 'translate-x-4' : 'translate-x-0.5'}`} />
              </button>
            </div>

            <p className="text-[10px] font-mono text-slate-400 dark:text-slate-500 truncate mb-1">
              {srv.type === 'http' ? srv.url : `${srv.command} ${(srv.args ?? []).join(' ')}`}
            </p>

            {srv.errorMsg && (
              <p className="text-[10px] text-red-500 dark:text-red-400 truncate mb-1">{srv.errorMsg}</p>
            )}

            {srv.discoveredTools.length > 0 ? (
              <div className="mb-1">
                <button
                  onClick={() => setExpandedTools((prev) => ({ ...prev, [srv.id]: !prev[srv.id] }))}
                  className="text-[10px] text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 flex items-center gap-1 transition-colors cursor-pointer"
                >
                  已发现 {srv.discoveredTools.length} 个工具
                  <svg
                    className={`w-2.5 h-2.5 transition-transform ${expandedTools[srv.id] ? 'rotate-180' : ''}`}
                    fill="none" stroke="currentColor" viewBox="0 0 24 24"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
                  </svg>
                </button>
                {expandedTools[srv.id] && (
                  <div className="mt-1 space-y-0.5 pl-2 border-l border-slate-200 dark:border-slate-700">
                    {srv.discoveredTools.map((t) => (
                      <p key={t.name} className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">{t.name}</p>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-[10px] text-slate-300 dark:text-slate-600 mb-1">启动后自动发现工具</p>
            )}

            <div className="flex items-center gap-2 mt-2">
              {srv.status !== 'running' && srv.status !== 'starting' && (
                <button
                  onClick={() => startMcpServer(srv.id)}
                  className="text-[10px] px-2 py-1 bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400 hover:bg-green-100 dark:hover:bg-green-900/40 rounded transition-colors cursor-pointer"
                >
                  启动
                </button>
              )}
              {srv.status === 'running' && (
                <button
                  onClick={() => stopMcpServer(srv.id)}
                  className="text-[10px] px-2 py-1 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600 rounded transition-colors cursor-pointer"
                >
                  停止
                </button>
              )}
              <button
                onClick={() => handleDeleteServer(srv)}
                className="text-[10px] px-2 py-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded transition-colors cursor-pointer"
              >
                删除
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}
