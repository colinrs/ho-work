import { useState, useEffect } from 'react'
import { useSkillStore } from '../../stores/skillStore'
import type { SkillItem } from '../../types'

interface Props {
  skill?: SkillItem | null
  onClose: () => void
  prefillTools?: string[]
  prefillPersona?: string
}

const BUILTIN_TOOL_NAMES = [
  'read_file', 'write_file', 'list_dir', 'move_file', 'rename_file',
  'create_folder', 'delete_file', 'batch_rename',
  'open_url', 'navigate_to', 'click_selector', 'type_text', 'extract_text', 'submit_form', 'get_current_url',
  'search_web', 'read_editor_context', 'insert_suggestion',
]

export function SkillFormModal({ skill, onClose, prefillTools, prefillPersona }: Props) {
  const { createSkill, updateSkill, mcpServers, loadMcpServers } = useSkillStore()

  const [name, setName] = useState(skill?.name ?? '')
  const [description, setDescription] = useState(skill?.description ?? '')
  const [triggerCommand, setTriggerCommand] = useState(skill?.triggerCommand ?? '')
  const [personaPrompt, setPersonaPrompt] = useState(skill?.personaPrompt ?? prefillPersona ?? '')
  const [selectedTools, setSelectedTools] = useState<string[]>(skill?.tools ?? prefillTools ?? [])
  const [defaultParams, setDefaultParams] = useState(
    skill?.defaultParams ? JSON.stringify(skill.defaultParams, null, 2) : '{}'
  )
  const [paramsError, setParamsError] = useState('')
  const [saving, setSaving] = useState(false)
  const [category, setCategory] = useState<string>(skill?.category ?? '')
  const [tags, setTags] = useState<string>(skill?.tags?.join(', ') ?? '')
  const [exampleInputs, setExampleInputs] = useState<string[]>(skill?.exampleInputs ?? ['', '', ''])

  useEffect(() => { loadMcpServers() }, [])

  const mcpToolOptions = mcpServers.flatMap((srv) =>
    srv.discoveredTools.map((t) => ({
      ref: `mcp:${srv.id}:${t.name}`,
      label: `${srv.name} / ${t.name}`,
      description: t.description,
    }))
  )

  const toggleTool = (ref: string) => {
    setSelectedTools((prev) =>
      prev.includes(ref) ? prev.filter((t) => t !== ref) : [...prev, ref]
    )
  }

  const handleSave = async () => {
    if (!name.trim()) return
    let parsedParams: Record<string, unknown> = {}
    try {
      parsedParams = JSON.parse(defaultParams)
      setParamsError('')
    } catch {
      setParamsError('defaultParams 不是有效的 JSON')
      return
    }

    setSaving(true)
    try {
      const payload = {
        name: name.trim(),
        description: description || null,
        triggerCommand: triggerCommand || null,
        personaPrompt: personaPrompt || null,
        tools: selectedTools,
        defaultParams: parsedParams,
        // V4.1:
        category: category || null,
        tags: tags.split(',').map(t => t.trim()).filter(Boolean),
        exampleInputs: exampleInputs.filter(Boolean),
      }
      if (skill) {
        await updateSkill(skill.id, payload)
      } else {
        await createSkill(payload)
      }
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
      <div
        className="bg-white dark:bg-slate-900 rounded-xl shadow-2xl w-full max-w-lg mx-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/60 dark:border-slate-800/60">
          <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            {skill ? '编辑 Skill' : '新建 Skill'}
          </h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">名称 *</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg outline-none focus:border-primary-400"
              placeholder="例如：文件整理"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">描述</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg outline-none focus:border-primary-400"
              placeholder="简短描述此 Skill 的用途"
            />
          </div>

          {/* Category */}
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              分类
            </label>
            <select
              value={category}
              onChange={e => setCategory(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 outline-none focus:border-primary-400"
            >
              <option value="">不设置</option>
              <option value="file">文件操作</option>
              <option value="web">网络/搜索</option>
              <option value="code">代码/开发</option>
              <option value="data">数据处理</option>
              <option value="writing">写作/文档</option>
              <option value="travel">旅行/规划</option>
              <option value="other">其他</option>
            </select>
          </div>

          {/* Tags */}
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              标签 <span className="text-slate-400 font-normal">（逗号分隔，如：整理, 文件, 自动化）</span>
            </label>
            <input
              type="text"
              value={tags}
              onChange={e => setTags(e.target.value)}
              placeholder="整理, 文件, 自动化"
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 outline-none focus:border-primary-400"
            />
          </div>

          {/* Example Inputs */}
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              示例输入 <span className="text-slate-400 font-normal">（最多 3 条，帮助 AI 识别调用时机）</span>
            </label>
            {[0, 1, 2].map(i => (
              <input
                key={i}
                type="text"
                value={exampleInputs[i] ?? ''}
                onChange={e => {
                  const next = [...exampleInputs]
                  next[i] = e.target.value
                  setExampleInputs(next)
                }}
                placeholder={`示例 ${i + 1}`}
                className="w-full px-3 py-2 mb-1 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 outline-none focus:border-primary-400"
              />
            ))}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">触发命令（/ 后输入）</label>
            <input
              value={triggerCommand}
              onChange={(e) => setTriggerCommand(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg outline-none focus:border-primary-400"
              placeholder="例如：整理文件"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Persona 提示词</label>
            <textarea
              value={personaPrompt}
              onChange={(e) => setPersonaPrompt(e.target.value)}
              rows={3}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg outline-none focus:border-primary-400 resize-none"
              placeholder="描述 AI 的角色和职责..."
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">工具</label>
            <div className="space-y-1 max-h-40 overflow-y-auto border border-slate-200 dark:border-slate-700 rounded-lg p-2">
              <p className="text-[10px] text-slate-400 dark:text-slate-500 uppercase tracking-wide mb-1">内置工具</p>
              {BUILTIN_TOOL_NAMES.map((t) => (
                <label key={t} className="flex items-center gap-2 cursor-pointer py-0.5">
                  <input
                    type="checkbox"
                    checked={selectedTools.includes(t)}
                    onChange={() => toggleTool(t)}
                    className="rounded"
                  />
                  <span className="text-xs text-slate-700 dark:text-slate-300">{t}</span>
                </label>
              ))}
              {mcpToolOptions.length > 0 && (
                <>
                  <p className="text-[10px] text-slate-400 dark:text-slate-500 uppercase tracking-wide mb-1 mt-2">MCP 工具</p>
                  {mcpToolOptions.map((opt) => (
                    <label key={opt.ref} className="flex items-center gap-2 cursor-pointer py-0.5">
                      <input
                        type="checkbox"
                        checked={selectedTools.includes(opt.ref)}
                        onChange={() => toggleTool(opt.ref)}
                        className="rounded"
                      />
                      <span className="text-xs text-slate-700 dark:text-slate-300">{opt.label}</span>
                      <span className="text-[10px] text-slate-400 truncate">{opt.description}</span>
                    </label>
                  ))}
                </>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">默认参数（JSON）</label>
            <textarea
              value={defaultParams}
              onChange={(e) => setDefaultParams(e.target.value)}
              rows={2}
              className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg outline-none focus:border-primary-400 resize-none"
            />
            {paramsError && <p className="text-[10px] text-red-500 mt-1">{paramsError}</p>}
          </div>
        </div>

        <div className="flex justify-end gap-2 px-5 py-4 border-t border-slate-200/60 dark:border-slate-800/60">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer"
          >
            取消
          </button>
          <button
            onClick={handleSave}
            disabled={!name.trim() || saving}
            className="px-4 py-2 text-sm bg-primary-500 hover:bg-primary-600 disabled:bg-slate-200 dark:disabled:bg-slate-700 disabled:text-slate-400 text-white rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            {saving ? '保存中...' : '保存'}
          </button>
        </div>
      </div>
    </div>
  )
}
