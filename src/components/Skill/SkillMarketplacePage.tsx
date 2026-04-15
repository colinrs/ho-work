import { useEffect, useState } from 'react'
import { useSkillStore } from '../../stores/skillStore'
import { useConfirmDialog } from '../../stores/confirmDialogStore'
import { McpServerList } from './McpServerList'
import { SkillFormModal } from './SkillFormModal'
import type { SkillItem } from '../../types'

type SubTab = 'library' | 'local' | 'github' | 'recommended' | 'mcp'

const RECOMMENDED_MCP = [
  {
    name: 'Filesystem MCP',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-filesystem', '~/.ai-agent'],
    description: '访问本地文件系统的 MCP 服务器',
  },
  {
    name: 'GitHub MCP',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-github'],
    description: '访问 GitHub 仓库和 Issues 的 MCP 服务器',
  },
  {
    name: 'Brave Search MCP',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-brave-search'],
    description: '使用 Brave Search API 搜索网页',
  },
  {
    name: 'Puppeteer MCP',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-puppeteer'],
    description: '控制浏览器进行自动化操作',
  },
]

const TABS: Array<{ id: SubTab; label: string }> = [
  { id: 'library', label: '我的 Skill' },
  { id: 'local', label: '本地导入' },
  { id: 'github', label: 'GitHub URL' },
  { id: 'recommended', label: '推荐工具' },
  { id: 'mcp', label: 'MCP 服务器' },
]

export function SkillMarketplacePage() {
  const { skills, isLoading, loadSkills, deleteSkill, exportSkill, loadMcpServers, importSkill, createMcpServer } = useSkillStore()
  const { confirm } = useConfirmDialog()
  const [tab, setTab] = useState<SubTab>('library')
  const [localPath, setLocalPath] = useState('')
  const [githubUrl, setGithubUrl] = useState('')
  const [lastScan, setLastScan] = useState<{ riskLevel: string; findings: string[] } | null>(null)
  const [importing, setImporting] = useState(false)
  const [importResult, setImportResult] = useState<string | null>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const [editingSkill, setEditingSkill] = useState<SkillItem | null | undefined>(undefined)
  const [exportMsg, setExportMsg] = useState<string | null>(null)

  useEffect(() => { loadMcpServers(); loadSkills() }, [])

  const handleImportSkill = async (source: string) => {
    if (!source.trim()) return
    setImporting(true)
    setImportError(null)
    setImportResult(null)
    try {
      const skill = await importSkill(source.trim())
      setImportResult(`已导入 Skill「${skill.name}」`)
    } catch (err: any) {
      setImportError(err.message)
    } finally {
      setImporting(false)
    }
  }

  const handleDeleteSkill = async (skill: SkillItem) => {
    const confirmed = await confirm({
      title: '删除 Skill',
      message: `确定删除 Skill「${skill.name}」？此操作不可撤销。`,
      variant: 'danger',
      confirmLabel: '删除',
      cancelLabel: '取消',
    })
    if (!confirmed) return
    await deleteSkill(skill.id)
  }
  const handleExportSkill = async (skill: SkillItem) => {
    try {
      const filePath = await exportSkill(skill.id)
      setExportMsg(`已导出至 ${filePath}`)
      setTimeout(() => setExportMsg(null), 4000)
    } catch { /* ignore */ }
  }

  const handleAddRecommended = async (rec: typeof RECOMMENDED_MCP[0]) => {
    try {
      const { scan } = await createMcpServer({ name: rec.name, command: rec.command, args: rec.args })
      setLastScan(scan)
    } catch { /* ignore */ }
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-200/60 dark:border-slate-800/60 shrink-0">
        <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Skill 市场</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">导入 .skill 文件或注册 MCP 服务器</p>
      </div>

      {/* Sub-tabs */}
      <div className="flex gap-1 px-6 pt-3 shrink-0 border-b border-slate-200/60 dark:border-slate-800/60">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-3 py-2 text-xs font-medium rounded-t-lg transition-colors cursor-pointer ${
              tab === t.id
                ? 'bg-white dark:bg-slate-900 text-primary-600 dark:text-primary-400 border border-b-0 border-slate-200/60 dark:border-slate-700/60'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {tab === 'library' && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <p className="text-xs text-slate-500 dark:text-slate-400">管理可通过 / 命令调用的自定义 Skill</p>
              <button
                onClick={() => setEditingSkill(null)}
                className="flex items-center gap-1.5 text-xs px-3 py-1.5 bg-primary-500 hover:bg-primary-600 text-white rounded-lg transition-colors cursor-pointer"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                </svg>
                新建 Skill
              </button>
            </div>
            {exportMsg && (
              <div className="px-3 py-2 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800/40 rounded-lg text-xs text-green-700 dark:text-green-400">
                {exportMsg}
              </div>
            )}
            {isLoading ? (
              <p className="text-xs text-slate-400">加载中...</p>
            ) : skills.length === 0 ? (
              <div className="text-center py-12">
                <p className="text-sm text-slate-500 dark:text-slate-400">暂无 Skill</p>
                <p className="text-xs text-slate-400 mt-1">点击「新建 Skill」创建第一个</p>
              </div>
            ) : (
              <div className="space-y-2">
                {skills.map((skill) => (
                  <div key={skill.id} className="flex items-start gap-3 p-3 rounded-xl bg-white dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60 hover:border-slate-300 dark:hover:border-slate-600 transition-colors">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium text-slate-700 dark:text-slate-200 truncate">{skill.name}</span>
                        {skill.triggerCommand && (
                          <code className="text-[10px] font-mono bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 px-1.5 py-0.5 rounded">/{skill.triggerCommand}</code>
                        )}
                        {skill.source === 'builtin' && <span className="text-[10px] bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400 px-1.5 py-0.5 rounded">内置</span>}
                        {skill.source === 'imported' && <span className="text-[10px] bg-purple-50 dark:bg-purple-900/20 text-purple-600 dark:text-purple-400 px-1.5 py-0.5 rounded">导入</span>}
                      </div>
                      {skill.description && <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">{skill.description}</p>}
                      {skill.tools.length > 0 && (
                        <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-1">工具：{skill.tools.slice(0, 3).join(', ')}{skill.tools.length > 3 ? ` +${skill.tools.length - 3}` : ''}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button onClick={() => setEditingSkill(skill)} title="编辑" className="p-1.5 text-slate-400 hover:text-primary-500 dark:hover:text-primary-400 transition-colors cursor-pointer">
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
                      </button>
                      <button onClick={() => handleExportSkill(skill)} title="导出" className="p-1.5 text-slate-400 hover:text-primary-500 dark:hover:text-primary-400 transition-colors cursor-pointer">
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
                      </button>
                      {skill.source !== 'builtin' && (
                        <button onClick={() => handleDeleteSkill(skill)} title="删除" className="p-1.5 text-slate-400 hover:text-red-500 transition-colors cursor-pointer">
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {editingSkill !== undefined && (
              <SkillFormModal skill={editingSkill} onClose={() => setEditingSkill(undefined)} />
            )}
          </div>
        )}

        {tab === 'local' && (
          <div className="space-y-4 max-w-md">
            <p className="text-xs text-slate-500 dark:text-slate-400">输入本地 .skill 文件的绝对路径进行导入</p>
            <input
              value={localPath}
              onChange={(e) => setLocalPath(e.target.value)}
              placeholder="/path/to/my-skill.skill"
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg outline-none focus:border-primary-400"
            />
            <button
              onClick={() => handleImportSkill(localPath)}
              disabled={!localPath.trim() || importing}
              className="px-4 py-2 text-sm bg-primary-500 hover:bg-primary-600 disabled:bg-slate-200 dark:disabled:bg-slate-700 disabled:text-slate-400 text-white rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              {importing ? '导入中...' : '导入'}
            </button>
            {importResult && <p className="text-xs text-green-600 dark:text-green-400">{importResult}</p>}
            {importError && <p className="text-xs text-red-500">{importError}</p>}
          </div>
        )}

        {tab === 'github' && (
          <div className="space-y-4 max-w-md">
            <p className="text-xs text-slate-500 dark:text-slate-400">输入 GitHub raw URL 导入 .skill 文件</p>
            <input
              value={githubUrl}
              onChange={(e) => setGithubUrl(e.target.value)}
              placeholder="https://raw.githubusercontent.com/..."
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg outline-none focus:border-primary-400"
            />
            <button
              onClick={() => handleImportSkill(githubUrl)}
              disabled={!githubUrl.trim() || importing}
              className="px-4 py-2 text-sm bg-primary-500 hover:bg-primary-600 disabled:bg-slate-200 dark:disabled:bg-slate-700 disabled:text-slate-400 text-white rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              {importing ? '获取中...' : '获取并导入'}
            </button>
            {importResult && <p className="text-xs text-green-600 dark:text-green-400">{importResult}</p>}
            {importError && <p className="text-xs text-red-500">{importError}</p>}
          </div>
        )}

        {tab === 'recommended' && (
          <div className="space-y-3 max-w-lg">
            <p className="text-xs text-slate-500 dark:text-slate-400">一键注册精选 MCP 服务器（注册后在「MCP 服务器」标签页中启用）</p>
            {lastScan && (
              <div className={`p-3 rounded-lg text-xs border ${
                lastScan.riskLevel === 'danger'
                  ? 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800/40 text-red-700 dark:text-red-400'
                  : lastScan.riskLevel === 'warn'
                    ? 'bg-yellow-50 dark:bg-yellow-900/20 border-yellow-200 dark:border-yellow-800/40 text-yellow-700 dark:text-yellow-400'
                    : 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800/40 text-green-700 dark:text-green-400'
              }`}>
                <p className="font-medium mb-1">安全扫描：{lastScan.riskLevel === 'safe' ? '安全' : lastScan.riskLevel === 'warn' ? '警告' : '危险'}</p>
                {lastScan.findings.length > 0 && (
                  <ul className="list-disc list-inside space-y-0.5">
                    {lastScan.findings.map((f, i) => <li key={i}>{f}</li>)}
                  </ul>
                )}
              </div>
            )}
            {RECOMMENDED_MCP.map((rec, i) => (
              <div key={i} className="p-3 rounded-xl bg-white dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200">{rec.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{rec.description}</p>
                    <p className="text-[10px] font-mono text-slate-400 dark:text-slate-500 mt-1 truncate">
                      {rec.command} {rec.args.join(' ')}
                    </p>
                  </div>
                  <button
                    onClick={() => handleAddRecommended(rec)}
                    className="shrink-0 px-2.5 py-1 text-xs bg-primary-500 hover:bg-primary-600 text-white rounded-lg transition-colors cursor-pointer"
                  >
                    添加
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'mcp' && (
          <div className="max-w-lg">
            <McpServerList />
          </div>
        )}
      </div>
    </div>
  )
}
