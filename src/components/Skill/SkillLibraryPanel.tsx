import { useEffect, useState } from 'react'
import { useSkillStore } from '../../stores/skillStore'
import { useConfirmDialog } from '../../stores/confirmDialogStore'
import { SkillFormModal } from './SkillFormModal'
import type { SkillItem } from '../../types'

export function SkillLibraryPanel() {
  const { skills, isLoading, loadSkills, deleteSkill, exportSkill } = useSkillStore()
  const { confirm } = useConfirmDialog()
  const [editingSkill, setEditingSkill] = useState<SkillItem | null | undefined>(undefined)
  const [exportMsg, setExportMsg] = useState<string | null>(null)

  useEffect(() => { loadSkills() }, [])

  const handleDelete = async (skill: SkillItem) => {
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

  const handleExport = async (skill: SkillItem) => {
    try {
      const filePath = await exportSkill(skill.id)
      setExportMsg(`已导出至 ${filePath}`)
      setTimeout(() => setExportMsg(null), 4000)
    } catch { /* ignore */ }
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/60 dark:border-slate-800/60 shrink-0">
        <div>
          <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Skill 库</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">管理可通过 / 命令调用的自定义 Skill</p>
        </div>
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
        <div className="mx-6 mt-3 px-3 py-2 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800/40 rounded-lg text-xs text-green-700 dark:text-green-400">
          {exportMsg}
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-6">
        {isLoading ? (
          <p className="text-xs text-slate-400 dark:text-slate-500">加载中...</p>
        ) : skills.length === 0 ? (
          <div className="text-center py-12">
            <p className="text-sm text-slate-500 dark:text-slate-400">暂无 Skill</p>
            <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">点击「新建 Skill」创建第一个</p>
          </div>
        ) : (
          <div className="space-y-2">
            {skills.map((skill) => (
              <div
                key={skill.id}
                className="flex items-start gap-3 p-3 rounded-xl bg-white dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60 hover:border-slate-300 dark:hover:border-slate-600 transition-colors"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium text-slate-700 dark:text-slate-200 truncate">{skill.name}</span>
                    {skill.triggerCommand && (
                      <code className="text-[10px] font-mono bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 px-1.5 py-0.5 rounded">
                        /{skill.triggerCommand}
                      </code>
                    )}
                    {skill.source === 'builtin' && (
                      <span className="text-[10px] bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400 px-1.5 py-0.5 rounded">内置</span>
                    )}
                    {skill.source === 'imported' && (
                      <span className="text-[10px] bg-purple-50 dark:bg-purple-900/20 text-purple-600 dark:text-purple-400 px-1.5 py-0.5 rounded">导入</span>
                    )}
                  </div>
                  {skill.description && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">{skill.description}</p>
                  )}
                  {skill.tools.length > 0 && (
                    <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-1">
                      工具：{skill.tools.slice(0, 3).join(', ')}{skill.tools.length > 3 ? ` +${skill.tools.length - 3}` : ''}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => setEditingSkill(skill)}
                    title="编辑"
                    className="p-1.5 text-slate-400 hover:text-primary-500 dark:hover:text-primary-400 transition-colors cursor-pointer"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                    </svg>
                  </button>
                  <button
                    onClick={() => handleExport(skill)}
                    title="导出"
                    className="p-1.5 text-slate-400 hover:text-primary-500 dark:hover:text-primary-400 transition-colors cursor-pointer"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                    </svg>
                  </button>
                  {skill.source !== 'builtin' && (
                    <button
                      onClick={() => handleDelete(skill)}
                      title="删除"
                      className="p-1.5 text-slate-400 hover:text-red-500 transition-colors cursor-pointer"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {editingSkill !== undefined && (
        <SkillFormModal
          skill={editingSkill}
          onClose={() => setEditingSkill(undefined)}
        />
      )}
    </div>
  )
}
