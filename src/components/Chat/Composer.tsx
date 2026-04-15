import { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import { ModelConfig, Attachment } from '../../types'
import { useSessionStore } from '../../stores/sessionStore'
import { useUIStore } from '../../stores/uiStore'
import { useDraftStore } from '../../stores/draftStore'
import { useSkillStore } from '../../stores/skillStore'
import { useSandboxStore } from '../../stores/sandboxStore'
import { CommandMenu } from './CommandMenu'
import { SystemPromptPanel } from './SystemPromptPanel'
import { filterCommands } from '../../utils/fuzzyMatch'
import { COMMANDS, CommandContext } from '../../utils/commands'
import type { SlashCommand } from '../../types'

import { API_BASE } from '../../config'

interface ComposerProps {
  onSend: (content: string, options?: { skillId?: string; attachments?: Attachment[]; workDir?: string }) => Promise<boolean>
  onStop: () => void
  isStreaming: boolean
  configs: ModelConfig[]
  selectedConfigId: string | null
  onConfigChange: (id: string | null) => void
  activeSessionId: string | null
}

export function Composer({
  onSend,
  onStop,
  isStreaming,
  configs,
  selectedConfigId,
  onConfigChange,
  activeSessionId,
}: ComposerProps) {
  const [value, setValue] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [showCommandMenu, setShowCommandMenu] = useState(false)
  const [commandHighlight, setCommandHighlight] = useState(0)
  const [showPersonaPanel, setShowPersonaPanel] = useState(false)
  const [showHelpModal, setShowHelpModal] = useState(false)
  const [activeSkill, setActiveSkill] = useState<{ id: string; name: string } | null>(null)
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const prevSessionIdRef = useRef<string | null>(null)
  const commandMenuTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const { skills, loadSkills } = useSkillStore()
  const { filePermissions, loadPermissions } = useSandboxStore()

  useEffect(() => { loadSkills(); loadPermissions() }, [])

  // Build skill slash-commands from skills that have a trigger_command
  const skillCommands = useMemo<SlashCommand[]>(() =>
    skills
      .filter((sk) => !!sk.triggerCommand)
      .map((sk) => ({
        id: `skill:${sk.id}`,
        name: sk.triggerCommand!,
        description: sk.description ?? sk.name,
        keywords: [sk.triggerCommand!, sk.name],
        skillId: sk.id,
        execute: () => { /* routed to invokeSkill in executeCommand */ },
      })),
    [skills],
  )

  const allCommands = useMemo(() => [...COMMANDS, ...skillCommands], [skillCommands])

  const isSearchingKnowledge = useSessionStore((s) => s.isSearchingKnowledge)
  const sessionWorkDir = useSessionStore((s) => activeSessionId ? (s.sessionWorkDirs[activeSessionId] ?? null) : null)
  const { createSession, toggleSessionRag, enableSessionRag, disableSessionRag, updateSystemPrompt, setSessionWorkDir } = useSessionStore()
  const { openConfigModal, openWorkflowPanel, openMemoryPanel, openTriggerPanel } = useUIStore()
  const { loadDraft, scheduleSave, deleteDraft, commitDiscard } = useDraftStore()

  // Focus input on global event
  useEffect(() => {
    const handler = () => textareaRef.current?.focus()
    window.addEventListener('focus-input', handler)
    return () => window.removeEventListener('focus-input', handler)
  }, [])

  // Auto-resize textarea
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
      textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, 200) + 'px'
    }
  }, [value])

  // Load draft when session changes
  useEffect(() => {
    const prevId = prevSessionIdRef.current
    if (prevId && prevId !== activeSessionId) commitDiscard(prevId)
    prevSessionIdRef.current = activeSessionId

    if (!activeSessionId) {
      setValue('')
      return
    }

    loadDraft(activeSessionId).then((content) => {
      setValue(content || '')
    })
  }, [activeSessionId])

  // Slash command detection
  const checkCommandTrigger = useCallback((val: string, isComposing: boolean) => {
    if (isComposing) return
    if (commandMenuTimerRef.current) clearTimeout(commandMenuTimerRef.current)

    if (val.startsWith('//')) {
      setShowCommandMenu(false)
      return
    }

    if (val.startsWith('/')) {
      commandMenuTimerRef.current = setTimeout(() => {
        setShowCommandMenu(true)
        setCommandHighlight(0)
      }, 200)
    } else {
      setShowCommandMenu(false)
    }
  }, [])

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const newValue = e.target.value
      setValue(newValue)
      if (activeSessionId) scheduleSave(activeSessionId, newValue)
      checkCommandTrigger(newValue, (e.nativeEvent as InputEvent).isComposing ?? false)
    },
    [activeSessionId, scheduleSave, checkCommandTrigger],
  )

  const handleSend = async () => {
    const trimmed = value.trim()
    if ((!trimmed && attachments.length === 0) || isStreaming) return
    const currentSkillId = activeSkill?.id
    const currentAttachments = attachments.length > 0 ? [...attachments] : undefined
    // When a session-specific workDir is set, use it exclusively (ignore global filePermissions).
    // When no session workDir is set, fall back to the first global file permission.
    const effectiveWorkDir = sessionWorkDir !== null ? sessionWorkDir : (filePermissions[0] ?? undefined)
    setValue('')
    setShowCommandMenu(false)
    setActiveSkill(null)
    setAttachments([])
    const success = await onSend(trimmed || '(附件)', {
      skillId: currentSkillId,
      attachments: currentAttachments,
      workDir: effectiveWorkDir,
    })
    if (success && activeSessionId) deleteDraft(activeSessionId)
  }

  // File attachment handler
  const handleFileSelect = useCallback(async (files: FileList | null) => {
    if (!files) return
    const MAX_IMAGE_SIZE = 10 * 1024 * 1024 // 10MB
    const MAX_TEXT_SIZE = 500 * 1024 // 500KB

    for (const file of Array.from(files)) {
      const isImage = file.type.startsWith('image/')
      const isText = file.type === 'text/plain' || file.type === 'text/markdown' ||
        file.name.endsWith('.txt') || file.name.endsWith('.md')

      if (!isImage && !isText) continue

      if (isImage && file.size > MAX_IMAGE_SIZE) continue
      if (isText && file.size > MAX_TEXT_SIZE) continue

      if (isImage) {
        const reader = new FileReader()
        reader.onload = () => {
          setAttachments((prev) => [...prev, { name: file.name, type: 'image', content: reader.result as string }])
        }
        reader.readAsDataURL(file)
      } else {
        const text = await file.text()
        setAttachments((prev) => [...prev, { name: file.name, type: 'text', content: text }])
      }
    }
  }, [])

  const removeAttachment = useCallback((index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index))
  }, [])

  // Working directory picker (Tauri dialog)
  const pickWorkDir = useCallback(async () => {
    if (!activeSessionId) return
    try {
      const { open } = await import('@tauri-apps/plugin-dialog')
      const selected = await open({ directory: true, multiple: false, title: '选择工作目录' })
      if (selected) {
        setSessionWorkDir(activeSessionId, selected as string)
      }
    } catch {
      const dir = prompt('输入工作目录路径:')
      if (dir) setSessionWorkDir(activeSessionId, dir)
    }
  }, [activeSessionId, setSessionWorkDir])

  // Build command context
  const buildCommandContext = useCallback((): CommandContext => ({
    createSession,
    openConfigModal,
    toggleSessionRag,
    enableSessionRag,
    disableSessionRag,
    activeSessionId,
    deleteMessages: async (sessionId) => {
      await fetch(`${API_BASE}/messages/${sessionId}`, { method: 'DELETE' })
      useSessionStore.setState((s) => ({ messages: { ...s.messages, [sessionId]: [] } }))
    },
    openPersonaPanel: () => setShowPersonaPanel(true),
    exportSession: async () => {
      const data = await fetch(`${API_BASE}/data/export`).then((r) => r.json())
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `ai-agent-export-${Date.now()}.json`
      a.click()
      URL.revokeObjectURL(url)
    },
    saveDraft: () => {
      if (activeSessionId && value) scheduleSave(activeSessionId, value)
    },
    showHelp: () => setShowHelpModal(true),
    openWorkflowPanel,
    openMemoryPanel,
    openTriggerPanel,
  }), [createSession, openConfigModal, openWorkflowPanel, openMemoryPanel, openTriggerPanel, toggleSessionRag, enableSessionRag, disableSessionRag, activeSessionId, value, scheduleSave])

  const executeCommand = useCallback((cmd: SlashCommand) => {
    setShowCommandMenu(false)

    if (cmd.skillId) {
      // Activate skill mode: show tag, let user type message
      const skill = skills.find((sk) => sk.id === cmd.skillId)
      setActiveSkill({ id: cmd.skillId, name: skill?.name ?? cmd.name })
      setValue('')
      setTimeout(() => textareaRef.current?.focus(), 0)
      return
    }

    setValue('')
    if (activeSessionId) deleteDraft(activeSessionId)
    cmd.execute(buildCommandContext())
  }, [buildCommandContext, activeSessionId, deleteDraft, skills])

  const filteredCommands = filterCommands(value, allCommands)

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Command menu navigation
    if (showCommandMenu && filteredCommands.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setCommandHighlight((i) => (i + 1) % filteredCommands.length)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setCommandHighlight((i) => (i - 1 + filteredCommands.length) % filteredCommands.length)
        return
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault()
        executeCommand(filteredCommands[commandHighlight])
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setShowCommandMenu(false)
        return
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
      return
    }

    // Escape dismisses active skill when no command menu
    if (e.key === 'Escape' && activeSkill && !showCommandMenu) {
      e.preventDefault()
      setActiveSkill(null)
      return
    }

    // Backspace on empty input dismisses active skill
    if (e.key === 'Backspace' && activeSkill && !value) {
      e.preventDefault()
      setActiveSkill(null)
    }
  }

  const activeSession = useSessionStore((s) => s.sessions.find((sess) => sess.id === s.activeSessionId))
  const hasFolderContext = !!activeSession?.folderId

  return (
    <div className="px-4 pb-4 pt-2">
      {/* RAG search indicator */}
      {isSearchingKnowledge && (
        <div className="mb-2 flex items-center gap-2 px-3 py-2 bg-primary-50 dark:bg-primary-900/20 rounded-xl text-xs text-primary-600 dark:text-primary-400 animate-pulse-soft">
          <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
          </svg>
          <span>正在搜索知识库...</span>
        </div>
      )}

      {/* Settings Panel (expandable) */}
      {expanded && (
        <div className="mb-3 p-3 bg-white dark:bg-dark-surface rounded-xl border border-slate-200/60 dark:border-slate-700/60 animate-slide-up">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">发送设置</span>
            <button
              onClick={() => setExpanded(false)}
              className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 rounded transition-colors"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          
          <div className="flex flex-wrap items-center gap-3">
            {/* Persona button */}
            {activeSessionId && (
              <button
                onClick={() => setShowPersonaPanel((v) => !v)}
                className={`flex items-center gap-1.5 text-sm px-3 py-2 rounded-lg border transition-all ${
                  activeSession?.systemPrompt
                    ? 'border-primary-400 text-primary-600 dark:text-primary-400 bg-primary-50 dark:bg-primary-900/20'
                    : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-primary-300'
                }`}
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                </svg>
                Persona
              </button>
            )}
          </div>
        </div>
      )}

      {/* System Prompt Panel */}
      {showPersonaPanel && activeSessionId && (
        <div className="mb-3 animate-slide-up">
          <SystemPromptPanel
            initialPrompt={activeSession?.systemPrompt}
            hasFolderContext={hasFolderContext}
            onSave={async (prompt, scope) => {
              await updateSystemPrompt(activeSessionId, prompt, scope)
            }}
            onClose={() => setShowPersonaPanel(false)}
          />
        </div>
      )}

      {/* Help Modal */}
      {showHelpModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm" onClick={() => setShowHelpModal(false)}>
          <div className="bg-white dark:bg-dark-surface rounded-2xl shadow-soft-lg p-5 max-w-sm w-full mx-4 animate-scale-in" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-slate-800 dark:text-slate-200">快捷命令</h3>
              <button onClick={() => setShowHelpModal(false)} className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 rounded-lg transition-colors">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="space-y-2">
              {COMMANDS.map((cmd) => (
                <div key={cmd.id} className="flex items-center gap-3 py-1.5">
                  <code className="text-xs font-mono bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded-md text-primary-600 dark:text-primary-400">/{cmd.name}</code>
                  <span className="text-sm text-slate-600 dark:text-slate-400">{cmd.description}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Main Composer */}
      <div className="relative bg-white dark:bg-dark-surface rounded-2xl border border-slate-200/60 dark:border-slate-700/60 shadow-soft transition-shadow hover:shadow-soft-lg focus-within:shadow-soft-lg focus-within:border-primary-300 dark:focus-within:border-primary-600 focus-within:ring-2 focus-within:ring-primary-400/20 dark:focus-within:ring-primary-500/20">
        {/* Command Menu */}
        {showCommandMenu && (
          <div className="absolute bottom-full left-4 right-4 mb-2">
            <CommandMenu
              input={value}
              highlightIndex={commandHighlight}
              onSelect={executeCommand}
              onClose={() => setShowCommandMenu(false)}
              commands={allCommands}
            />
          </div>
        )}

        {/* Attachment previews */}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 px-3 pt-2">
            {attachments.map((att, i) => (
              <div key={i} className="group relative flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs text-slate-600 dark:text-slate-400">
                {att.type === 'image' ? (
                  <img src={att.content} alt={att.name} className="w-8 h-8 rounded object-cover" />
                ) : (
                  <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                )}
                <span className="max-w-[120px] truncate">{att.name}</span>
                <button
                  onClick={() => removeAttachment(i)}
                  className="ml-0.5 text-slate-400 hover:text-red-500 transition-colors cursor-pointer"
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-end gap-2 p-3">
          {/* Attachment button */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,.txt,.md,.markdown,text/plain,text/markdown"
            multiple
            className="hidden"
            onChange={(e) => { handleFileSelect(e.target.files); e.target.value = '' }}
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            className="flex-shrink-0 p-2 text-slate-400 hover:text-primary-500 dark:text-slate-500 dark:hover:text-primary-400 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-all cursor-pointer"
            title="上传图片或文本文件"
            aria-label="上传图片或文本文件"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
            </svg>
          </button>

          {/* Skill tag + Textarea */}
          <div className="flex-1 flex flex-col gap-1">
            {activeSkill && (
              <div className="flex items-center gap-1.5 px-1">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300">
                  <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                  {activeSkill.name}
                  <button
                    onClick={() => setActiveSkill(null)}
                    className="ml-0.5 hover:text-primary-900 dark:hover:text-primary-100 transition-colors cursor-pointer"
                  >
                    <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </span>
              </div>
            )}
            <textarea
            ref={textareaRef}
            value={value}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            aria-label={activeSkill ? `向 ${activeSkill.name} 提问` : '输入消息'}
            onCompositionEnd={(e) => {
              checkCommandTrigger((e.target as HTMLTextAreaElement).value, false)
            }}
            onPaste={(e) => {
              const items = e.clipboardData?.items
              if (!items) return
              for (const item of Array.from(items)) {
                if (item.type.startsWith('image/')) {
                  e.preventDefault()
                  const file = item.getAsFile()
                  if (file) {
                    const dt = new DataTransfer()
                    dt.items.add(file)
                    handleFileSelect(dt.files)
                  }
                }
              }
            }}
            placeholder={activeSkill ? `向 ${activeSkill.name} 提问...` : '输入消息... (/ 触发命令)'}
            rows={1}
            disabled={isStreaming}
            className="flex-1 resize-none bg-transparent text-base leading-relaxed text-slate-800 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 outline-none disabled:opacity-50 py-2"
            style={{ maxHeight: 180 }}
          />
          </div>

          {/* Settings toggle (Persona) — only when a session is active */}
          {activeSessionId && (
            <button
              onClick={() => setExpanded(!expanded)}
              className={`flex-shrink-0 p-2 rounded-lg transition-all cursor-pointer ${
                expanded
                  ? 'text-primary-500 bg-primary-50 dark:bg-primary-900/20'
                  : 'text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
              title="角色设置"
              aria-label="角色设置"
              aria-expanded={expanded}
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
              </svg>
            </button>
          )}

          {/* Send / Stop button */}
          {isStreaming ? (
            <button
              onClick={onStop}
              className="flex-shrink-0 w-10 h-10 flex items-center justify-center bg-red-500 hover:bg-red-600 active:scale-95 text-white rounded-xl transition-all shadow-soft cursor-pointer"
              title="停止"
              aria-label="停止生成"
            >
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                <rect x="6" y="6" width="12" height="12" rx="2" />
              </svg>
            </button>
          ) : (
            <button
              onClick={handleSend}
              disabled={!value.trim() && attachments.length === 0}
              className="flex-shrink-0 w-10 h-10 flex items-center justify-center bg-primary-400 hover:bg-primary-500 active:scale-95 disabled:bg-slate-200 dark:disabled:bg-slate-700 disabled:text-slate-400 text-white rounded-xl transition-all shadow-soft disabled:shadow-none cursor-pointer disabled:cursor-not-allowed"
              title="发送"
              aria-label="发送消息"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
              </svg>
            </button>
          )}
        </div>

        {/* Bottom bar: workDir + model + auto-save */}
        <div className="px-4 pb-2 flex items-center gap-3 text-xs text-slate-400 dark:text-slate-500 min-h-[32px]">
          {/* Working directory */}
          <button
            onClick={pickWorkDir}
            className="flex items-center gap-1 min-h-[32px] hover:text-primary-500 dark:hover:text-primary-400 transition-colors cursor-pointer"
            title={sessionWorkDir ? `工作目录: ${sessionWorkDir}` : filePermissions[0] ? `默认目录: ${filePermissions[0]}` : '选择工作目录'}
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
            </svg>
            <span className="max-w-[160px] truncate">
              {(() => {
                const raw = sessionWorkDir ?? filePermissions[0]
                if (!raw) return '选择目录'
                const parts = raw.replace(/\/$/, '').split('/')
                return parts.length >= 2 ? `${parts[parts.length - 2]}/${parts[parts.length - 1]}` : parts[parts.length - 1]
              })()}
            </span>
            {sessionWorkDir && (
              <span
                onClick={(e) => { e.stopPropagation(); if (activeSessionId) setSessionWorkDir(activeSessionId, null) }}
                className="hover:text-red-500 cursor-pointer"
              >
                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </span>
            )}
          </button>

          {/* Model selector — inline select, no extra click needed */}
          {configs.length > 0 && (
            <div className="flex items-center gap-1">
              <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
              </svg>
              <select
                value={selectedConfigId ?? ''}
                onChange={(e) => onConfigChange(e.target.value || null)}
                className="text-xs bg-transparent text-slate-400 dark:text-slate-500 hover:text-primary-500 dark:hover:text-primary-400 outline-none cursor-pointer max-w-[140px]"
                title="切换模型"
                aria-label="切换模型"
              >
                <option value="">默认模型</option>
                {configs.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          )}

          <div className="flex-1" />

          {/* Auto-save indicator */}
          {value.trim() && (
            <div className="flex items-center gap-1.5">
              <div className="w-1 h-1 rounded-full bg-emerald-400 animate-pulse" />
              <span>自动保存</span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
