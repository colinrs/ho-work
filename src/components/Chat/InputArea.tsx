import { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import { ModelConfig } from '../../types'
import { useSessionStore } from '../../stores/sessionStore'
import { useUIStore } from '../../stores/uiStore'
import { useDraftStore } from '../../stores/draftStore'
import { useSkillStore } from '../../stores/skillStore'
import { CommandMenu } from './CommandMenu'
import { SystemPromptPanel } from './SystemPromptPanel'
import { filterCommands } from '../../utils/fuzzyMatch'
import { COMMANDS, CommandContext } from '../../utils/commands'
import type { SlashCommand } from '../../types'

import { API_BASE } from '../../config'

interface Props {
  onSend: (content: string) => Promise<boolean>
  onStop: () => void
  isStreaming: boolean
  configs: ModelConfig[]
  selectedConfigId: string | null
  onConfigChange: (id: string | null) => void
  activeSessionId: string | null
}

export function InputArea({
  onSend,
  onStop,
  isStreaming,
  configs,
  selectedConfigId,
  onConfigChange,
  activeSessionId,
}: Props) {
  const [value, setValue] = useState('')
  const [showDraftBanner, setShowDraftBanner] = useState(false)
  const [showUndoToast, setShowUndoToast] = useState(false)
  const [showCommandMenu, setShowCommandMenu] = useState(false)
  const [commandHighlight, setCommandHighlight] = useState(0)
  const [showPersonaPanel, setShowPersonaPanel] = useState(false)
  const [showHelpModal, setShowHelpModal] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const prevSessionIdRef = useRef<string | null>(null)
  const undoToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const commandMenuTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const { skills, loadSkills, invokeSkill } = useSkillStore()

  useEffect(() => { loadSkills() }, [])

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
        execute: () => { /* routed to invokeSkill below */ },
      })),
    [skills],
  )

  const allCommands = useMemo(() => [...COMMANDS, ...skillCommands], [skillCommands])

  const isSearchingKnowledge = useSessionStore((s) => s.isSearchingKnowledge)
  const { createSession, toggleSessionRag, enableSessionRag, disableSessionRag, updateSystemPrompt } = useSessionStore()
  const { openConfigModal, openWorkflowPanel, openMemoryPanel, openTriggerPanel } = useUIStore()
  // Precise selector: only re-render when the active session's draft value changes
  const currentDraft = useDraftStore((s) => (activeSessionId ? s.drafts[activeSessionId] : undefined))
  const { loadDraft, scheduleSave, deleteDraft, discardDraft, undoDiscard, commitDiscard } = useDraftStore()

  useEffect(() => {
    const handler = () => textareaRef.current?.focus()
    window.addEventListener('focus-input', handler)
    return () => window.removeEventListener('focus-input', handler)
  }, [])

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
      textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, 200) + 'px'
    }
  }, [value])

  // 监听草稿被外部删除（如 SessionItem 右键"清除草稿"），联动清空输入框
  useEffect(() => {
    if (!activeSessionId) return
    if ((currentDraft === undefined || currentDraft === '') && value && !isStreaming) {
      setValue('')
      setShowDraftBanner(false)
    }
  }, [currentDraft, activeSessionId])

  useEffect(() => {
    const prevId = prevSessionIdRef.current
    if (prevId && prevId !== activeSessionId) commitDiscard(prevId)
    prevSessionIdRef.current = activeSessionId

    if (!activeSessionId) {
      setValue('')
      setShowDraftBanner(false)
      return
    }

    loadDraft(activeSessionId).then((content) => {
      if (content) {
        setValue(content)
        setShowDraftBanner(true)
      } else {
        setValue('')
        setShowDraftBanner(false)
      }
    })
  }, [activeSessionId])

  // 斜杠命令触发检测
  const checkCommandTrigger = useCallback((val: string, isComposing: boolean) => {
    if (isComposing) return
    if (commandMenuTimerRef.current) clearTimeout(commandMenuTimerRef.current)

    // // 双斜杠：不触发
    if (val.startsWith('//')) {
      setShowCommandMenu(false)
      return
    }

    if (val.startsWith('/')) {
      // 200ms 延迟兼容 IME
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
      if (showDraftBanner) setShowDraftBanner(false)
      checkCommandTrigger(newValue, (e.nativeEvent as InputEvent).isComposing ?? false)
    },
    [activeSessionId, scheduleSave, showDraftBanner, checkCommandTrigger],
  )

  const handleDiscard = () => {
    if (!activeSessionId) return
    discardDraft(activeSessionId)
    setValue('')
    setShowDraftBanner(false)
    if (undoToastTimerRef.current) clearTimeout(undoToastTimerRef.current)
    setShowUndoToast(true)
    undoToastTimerRef.current = setTimeout(() => setShowUndoToast(false), 5000)
  }

  const handleUndoDiscard = () => {
    if (!activeSessionId) return
    const restored = undoDiscard(activeSessionId)
    if (restored) {
      setValue(restored)
      setShowDraftBanner(true)
    }
    setShowUndoToast(false)
    if (undoToastTimerRef.current) clearTimeout(undoToastTimerRef.current)
  }

  const handleSend = async () => {
    const trimmed = value.trim()
    if (!trimmed || isStreaming) return
    setValue('')
    setShowDraftBanner(false)
    setShowCommandMenu(false)
    const success = await onSend(trimmed)
    if (success && activeSessionId) deleteDraft(activeSessionId)
  }

  // 构建 CommandContext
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
  }), [createSession, openConfigModal, openWorkflowPanel, openMemoryPanel, openTriggerPanel, toggleSessionRag, activeSessionId, value, scheduleSave])

  const executeCommand = useCallback((cmd: SlashCommand) => {
    // /remember and /forget need user to type content — pre-fill prefix instead of executing
    if (cmd.id === 'remember' || cmd.id === 'forget') {
      setValue(`/${cmd.name} `)
      setShowCommandMenu(false)
      textareaRef.current?.focus()
      return
    }

    setValue('')
    setShowCommandMenu(false)
    if (activeSessionId) deleteDraft(activeSessionId)

    if (cmd.skillId && activeSessionId) {
      const config = configs.find((c) => c.id === selectedConfigId) ?? configs[0]
      if (config) {
        invokeSkill(cmd.skillId, value.trim(), activeSessionId, config)
      }
      return
    }

    cmd.execute(buildCommandContext())
  }, [buildCommandContext, activeSessionId, deleteDraft, configs, selectedConfigId, value, invokeSkill])

  const filteredCommands = filterCommands(value, allCommands)

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // CommandMenu 键盘导航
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
    }
  }

  // 当前会话的 systemPrompt
  const activeSession = useSessionStore((s) => s.sessions.find((sess) => sess.id === s.activeSessionId))
  const hasFolderContext = !!activeSession?.folderId

  return (
    <div className="px-6 pb-5 pt-2">
      {isSearchingKnowledge && (
        <div className="mb-2 flex items-center gap-1.5 text-xs text-blue-500 dark:text-blue-400">
          <svg className="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
          </svg>
          <span>正在搜索知识库...</span>
        </div>
      )}

      {showDraftBanner && (
        <div className="mb-2 flex items-center justify-between px-3 py-1.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs text-slate-500 dark:text-slate-400">
          <span>草稿已恢复</span>
          <button className="ml-2 text-red-400 hover:text-red-500 transition-colors cursor-pointer" onClick={handleDiscard}>
            丢弃
          </button>
        </div>
      )}

      {showUndoToast && (
        <div className="mb-2 flex items-center justify-between px-3 py-1.5 bg-slate-800 dark:bg-slate-700 rounded-lg text-xs text-slate-200">
          <span>草稿已丢弃</span>
          <button className="ml-2 text-blue-400 hover:text-blue-300 transition-colors font-medium cursor-pointer" onClick={handleUndoDiscard}>
            撤销
          </button>
        </div>
      )}

      {configs.length > 0 && (
        <div className="mb-2 flex items-center gap-2">
          <select
            value={selectedConfigId ?? ''}
            onChange={(e) => onConfigChange(e.target.value || null)}
            className="text-xs px-2 py-1 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-slate-500 dark:text-slate-400 outline-none cursor-pointer"
          >
            <option value="">默认配置</option>
            {configs.map((c) => (
              <option key={c.id} value={c.id}>{c.name} ({c.model})</option>
            ))}
          </select>

          {/* Persona 按钮 */}
          {activeSessionId && (
            <button
              onClick={() => setShowPersonaPanel((v) => !v)}
              title="系统提示 / Persona"
              className={`flex items-center gap-1 text-xs px-2 py-1 rounded-md border transition-colors cursor-pointer ${
                activeSession?.systemPrompt
                  ? 'border-blue-400 text-blue-500 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20'
                  : 'border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 hover:border-slate-300 dark:hover:border-slate-600'
              }`}
            >
              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
              </svg>
              Persona
            </button>
          )}
        </div>
      )}

      {/* SystemPromptPanel */}
      {showPersonaPanel && activeSessionId && (
        <div className="mb-2">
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={() => setShowHelpModal(false)}>
          <div className="bg-white dark:bg-slate-900 rounded-xl shadow-xl p-5 max-w-sm w-full mx-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">可用命令</h3>
              <button onClick={() => setShowHelpModal(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="space-y-1.5">
              {allCommands.map((cmd) => (
                <div key={cmd.id} className="flex items-center gap-2">
                  <code className="text-xs font-mono bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded text-blue-600 dark:text-blue-400">/{cmd.name}</code>
                  <span className="text-xs text-slate-500 dark:text-slate-400">{cmd.description}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Glass input container */}
      <div className="input-glass rounded-2xl border border-slate-200/60 dark:border-slate-700/40">
        <div className="relative flex items-end gap-3 px-5 py-3">
          {/* Attachment button */}
          <button
            className="flex-shrink-0 w-6 h-6 flex items-center justify-center text-slate-400 hover:text-[#2563eb] dark:text-slate-500 dark:hover:text-blue-400 transition-colors duration-150 cursor-pointer mb-1"
            title="附件"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
            </svg>
          </button>

          {/* CommandMenu Popover */}
          {showCommandMenu && (
            <CommandMenu
              input={value}
              highlightIndex={commandHighlight}
              onSelect={executeCommand}
              onClose={() => setShowCommandMenu(false)}
              commands={allCommands}
            />
          )}

          <textarea
            ref={textareaRef}
            value={value}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            onCompositionEnd={(e) => {
              checkCommandTrigger((e.target as HTMLTextAreaElement).value, false)
            }}
            placeholder="输入消息... (Enter 发送，Shift+Enter 换行，/ 触发命令)"
            rows={1}
            disabled={isStreaming}
            className="flex-1 resize-none bg-transparent text-[15.5px] leading-[1.6] text-slate-800 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 outline-none disabled:opacity-50"
            style={{ maxHeight: 180 }}
          />

          {isStreaming ? (
            <button
              onClick={onStop}
              className="flex-shrink-0 w-12 h-12 flex items-center justify-center bg-red-500 hover:bg-red-600 active:bg-red-700 text-white rounded-full transition-colors duration-150 cursor-pointer shadow-sm"
              title="停止生成"
            >
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                <rect x="6" y="6" width="12" height="12" rx="2" />
              </svg>
            </button>
          ) : (
            <button
              onClick={handleSend}
              disabled={!value.trim()}
              className="flex-shrink-0 w-12 h-12 flex items-center justify-center bg-[#2563eb] hover:bg-[#1e53c9] active:scale-95 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-white rounded-full transition-all duration-150 cursor-pointer disabled:cursor-not-allowed shadow-sm"
              title="发送"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
              </svg>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
