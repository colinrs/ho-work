import { useRef, useState, useEffect } from 'react'
import { useSessionStore } from '../../stores/sessionStore'
import { useConfigStore } from '../../stores/configStore'
import { useUIStore } from '../../stores/uiStore'
import { useKnowledgeStore } from '../../stores/knowledgeStore'
import { MessageList } from './MessageList'
import type { Attachment } from '../../types'
import { Composer } from './Composer'
import { SelectionToolbar } from './SelectionToolbar'
import { useSelectionToolbar } from '../../hooks/useSelectionToolbar'
import { buildActionMessage } from '../../utils/selectionToolbar'
import { DragDropZone } from './DragDropZone'
import { ExecutionConsole } from '../Execution/ExecutionConsole'
import { ConfirmationDialog } from '../Execution/ConfirmationDialog'

export function ChatWindow() {
  // Fine-grained selectors: each subscribes independently, preventing cross-field re-renders
  const activeSessionId = useSessionStore(s => s.activeSessionId)
  const sessions = useSessionStore(s => s.sessions)
  const messages = useSessionStore(s => s.messages)
  const streamingSessionId = useSessionStore(s => s.streamingSessionId)
  const streamingContent = useSessionStore(s => s.streamingContent)
  // Actions have stable references — safe to destructure together
  const { sendMessage, stopStreaming, toggleSessionRag, createSession, truncateMessagesFrom } = useSessionStore()
  const { configs, getConfigById } = useConfigStore()
  const { openKnowledgeModal, artifactSidebarOpen, setArtifactSidebarOpen, openSettings } = useUIStore()
  const indexedDocCount = useKnowledgeStore((s) => s.docs.filter((d) => d.status === 'indexed').length)
  const [selectedConfigId, setSelectedConfigId] = useState<string | null>(null)
  const [configError, setConfigError] = useState(false)

  const messageListRef = useRef<HTMLDivElement>(null)
  const { toolbarState, hideToolbar } = useSelectionToolbar(messageListRef)

  // Load knowledge docs on mount to power the indexed doc count badge
  useEffect(() => { useKnowledgeStore.getState().loadDocs() }, [])

  // Pending suggestion: set when a chip is clicked in the no-session empty state.
  // Using a ref avoids stale-closure issues — it is read after activeSessionId changes.
  const pendingSuggestionRef = useRef<string | null>(null)

  const currentMessages = activeSessionId ? (messages[activeSessionId] ?? []) : []
  const activeSession = sessions.find((s) => s.id === activeSessionId)
  const useRag = activeSession?.useRag ?? false
  const isStreaming = streamingSessionId === activeSessionId
  const currentStreamingContent = isStreaming ? streamingContent : ''

  const handleSend = async (content: string, options?: { skillId?: string; attachments?: Attachment[]; workDir?: string }): Promise<boolean> => {
    const config = getConfigById(selectedConfigId)
    if (!config) {
      setConfigError(true)
      setTimeout(() => setConfigError(false), 4000)
      return false
    }
    try {
      await sendMessage(content, config, options)
      return true
    } catch {
      return false
    }
  }

  // After a new session is created via a suggestion chip, auto-send the pending text.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (activeSessionId && pendingSuggestionRef.current) {
      const text = pendingSuggestionRef.current
      pendingSuggestionRef.current = null
      handleSend(text)
    }
  }, [activeSessionId])

  // Empty state — no session selected
  if (!activeSessionId) {
    // Onboarding: no model configured yet
    if (configs.length === 0) {
      return (
        <div className="flex-1 flex items-center justify-center bg-surface-50 dark:bg-dark-bg">
          <div className="text-center space-y-6 max-w-sm px-6">
            <div className="relative w-20 h-20 mx-auto">
              <div className="absolute inset-0 bg-primary-400/20 rounded-full blur-2xl motion-safe:animate-pulse" />
              <div className="relative w-full h-full rounded-full bg-gradient-to-br from-surface-50 to-surface-100 dark:from-slate-800 dark:to-slate-900 flex items-center justify-center shadow-soft border border-slate-100/50 dark:border-slate-700/50">
                <svg className="w-10 h-10 text-primary-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                </svg>
              </div>
            </div>

            <div className="space-y-1">
              <h2 className="text-xl font-semibold font-display text-slate-800 dark:text-slate-100">欢迎使用 HoWork</h2>
              <div className="flex items-center justify-center gap-1.5 mt-2">
                <svg className="w-3.5 h-3.5 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
                <span className="text-xs text-green-600 dark:text-green-400 font-medium">所有数据仅存储在本地</span>
              </div>
            </div>

            <div className="space-y-3 text-left">
              <div className="flex items-start gap-3 p-3 rounded-xl bg-white dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60">
                <span className="w-5 h-5 rounded-full bg-primary-400 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">1</span>
                <div className="flex-1">
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-200">配置模型</p>
                  <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">添加 API Key 即可开始对话</p>
                  <button
                    onClick={() => openSettings('model')}
                    className="mt-2 text-xs px-3 py-1.5 bg-primary-400 hover:bg-primary-500 text-white rounded-lg transition-colors cursor-pointer font-medium"
                  >
                    前往配置模型 →
                  </button>
                </div>
              </div>
              <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/30 border border-slate-200/40 dark:border-slate-700/40 opacity-60">
                <span className="w-5 h-5 rounded-full bg-slate-300 dark:bg-slate-600 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">2</span>
                <div>
                  <p className="text-sm font-medium text-slate-600 dark:text-slate-300">发送第一条消息</p>
                  <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">配置完成后即可开始对话</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )
    }

    return (
      <div className="flex-1 flex items-center justify-center bg-surface-50 dark:bg-dark-bg">
        <div className="text-center space-y-6 max-w-md px-6">
          {/* Animated icon */}
          <div className="relative w-24 h-24 mx-auto">
            <div className="absolute inset-0 bg-primary-400/20 rounded-full blur-2xl motion-safe:animate-pulse" />
            <div className="relative w-full h-full rounded-full bg-gradient-to-br from-surface-50 to-surface-100 dark:from-slate-800 dark:to-slate-900 flex items-center justify-center shadow-soft border border-slate-100/50 dark:border-slate-700/50">
              <svg className="w-12 h-12 text-primary-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
              </svg>
            </div>
          </div>

          <div className="space-y-2">
            <h2 className="text-2xl font-semibold font-display text-slate-800 dark:text-slate-100">
              开始新对话
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              有什么我可以帮你的吗？
            </p>
          </div>

          {/* Suggestion chips */}
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            {['帮我写一份周报', '解释这段代码', '推荐几本好书'].map((suggestion) => (
              <button
                key={suggestion}
                onClick={async () => {
                  pendingSuggestionRef.current = suggestion
                  await createSession()
                }}
                className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700/60 rounded-full hover:border-primary-300 dark:hover:border-primary-600 hover:text-primary-600 dark:hover:text-primary-400 transition-all duration-200 hover:shadow-sm cursor-pointer"
              >
                {suggestion}
              </button>
            ))}
          </div>
        </div>
      </div>
    )
  }

  return (
    <>
    <DragDropZone sessionId={activeSessionId}>
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-surface-50 dark:bg-dark-bg">
      {/* Sub-header toolbar */}
      <div className="flex items-center justify-between gap-1 px-3 py-1.5 border-b border-slate-200/40 dark:border-slate-800/40 bg-white/70 dark:bg-dark-bg/40 backdrop-blur-sm">
        {/* Session title */}
        <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[200px] select-none" title={activeSession?.title}>
          {activeSession?.title ?? ''}
        </span>
        <div className="flex items-center gap-1">
        {/* Knowledge base button */}
        <button
          onClick={openKnowledgeModal}
          className="p-1.5 text-slate-400 hover:text-primary-500 dark:text-slate-500 dark:hover:text-primary-400 rounded-lg hover:bg-slate-100/80 dark:hover:bg-slate-800/80 transition-all cursor-pointer"
          title="管理知识库"
          aria-label="管理知识库"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
          </svg>
        </button>

        {/* Artifact sidebar toggle */}
        <button
          onClick={() => setArtifactSidebarOpen(!artifactSidebarOpen)}
          className={`p-1.5 rounded-lg transition-all cursor-pointer ${
            artifactSidebarOpen
              ? 'text-primary-500 dark:text-primary-400 bg-primary-50 dark:bg-primary-900/20'
              : 'text-slate-400 hover:text-primary-500 dark:text-slate-500 dark:hover:text-primary-400 hover:bg-slate-100/80 dark:hover:bg-slate-800/80'
          }`}
          title={artifactSidebarOpen ? '关闭产物面板' : '打开产物面板'}
          aria-label={artifactSidebarOpen ? '关闭产物面板' : '打开产物面板'}
          aria-pressed={artifactSidebarOpen}
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
        </button>

        {/* Divider */}
        <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-0.5" />

        {/* RAG toggle — consistent icon-button style */}
        <button
          onClick={() => toggleSessionRag(activeSessionId)}
          role="switch"
          aria-checked={useRag}
          className={`flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium rounded-lg transition-all cursor-pointer ${
            useRag
              ? 'text-primary-600 dark:text-primary-400 bg-primary-50 dark:bg-primary-900/20'
              : 'text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/80'
          }`}
          title={
            useRag
              ? '关闭知识库检索'
              : indexedDocCount === 0
              ? '知识库为空，点击添加文档'
              : '开启知识库检索'
          }
          aria-label={useRag ? '关闭知识库检索' : '开启知识库检索'}
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
          </svg>
          <span>{useRag && indexedDocCount > 0 ? `知识库 · ${indexedDocCount}` : '知识库'}</span>
          {useRag && <span className="w-1.5 h-1.5 rounded-full bg-primary-500 shrink-0" />}
        </button>
        </div>
      </div>

      {/* Message list */}
      <MessageList
        messages={currentMessages}
        isStreaming={isStreaming}
        streamingContent={currentStreamingContent}
        containerRef={messageListRef}
        onSendMessage={(text) => handleSend(text)}
        onRegenerateMessage={async (assistantMsgId, userContent) => {
          if (!activeSessionId) return
          await truncateMessagesFrom(activeSessionId, assistantMsgId)
          handleSend(userContent)
        }}
      />

      {/* Selection toolbar */}
      <SelectionToolbar
        position={toolbarState.position}
        selectedText={toolbarState.selectedText}
        disabled={!activeSessionId}
        onAction={(promptTemplate, selectedText) => {
          const config = getConfigById(selectedConfigId)
          if (!config) {
            setConfigError(true)
            setTimeout(() => setConfigError(false), 4000)
            return
          }
          sendMessage(buildActionMessage(promptTemplate, selectedText), config)
          hideToolbar()
          window.getSelection()?.removeAllRanges()
        }}
      />

      {/* Config error banner */}
      {configError && (
        <div role="alert" aria-live="assertive" className="mx-4 mb-2 flex items-center gap-2 px-3 py-2 bg-red-50 dark:bg-red-900/20 border border-red-200/60 dark:border-red-800/40 rounded-xl text-xs text-red-600 dark:text-red-400 animate-in fade-in slide-in-from-bottom-1 duration-200">
          <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
          <span>
            请先在
            <button
              onClick={() => openSettings('model')}
              className="underline font-medium mx-0.5 hover:text-red-700 dark:hover:text-red-300 cursor-pointer"
            >
              设置 → 模型
            </button>
            中添加配置
          </span>
        </div>
      )}

      {/* Composer */}
      <Composer
        onSend={handleSend}
        onStop={stopStreaming}
        isStreaming={isStreaming}
        configs={configs}
        selectedConfigId={selectedConfigId}
        onConfigChange={setSelectedConfigId}
        activeSessionId={activeSessionId}
      />

      {/* Execution Console */}
      <ExecutionConsole />
    </div>
    </DragDropZone>
    <ConfirmationDialog />
    </>
  )
}
