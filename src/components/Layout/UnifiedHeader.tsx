import { useState, useRef, useEffect } from 'react'
import { useSessionStore } from '../../stores/sessionStore'
import { useUIStore } from '../../stores/uiStore'
import { useKnowledgeStore } from '../../stores/knowledgeStore'
import { buildSessionMarkdown, saveMarkdownFile } from '../../utils/exportSession'

interface UnifiedHeaderProps {
  sidebarCollapsed: boolean
  onToggleSidebar: () => void
}

export function UnifiedHeader({ sidebarCollapsed, onToggleSidebar }: UnifiedHeaderProps) {
  const { sessions, activeSessionId, renameSession } = useSessionStore()
  const { openConfigModal, openKnowledgeModal } = useUIStore()
  const { ragEnabled } = useKnowledgeStore()
  const { isSearchingKnowledge } = useSessionStore()

  const activeSession = sessions.find((s) => s.id === activeSessionId)
  const sessionTitle = activeSession?.title || '新会话'

  const [isEditingTitle, setIsEditingTitle] = useState(false)
  const [editedTitle, setEditedTitle] = useState(sessionTitle)
  const [showMoreMenu, setShowMoreMenu] = useState(false)
  const titleInputRef = useRef<HTMLInputElement>(null)
  const moreMenuRef = useRef<HTMLDivElement>(null)

  // Update edited title when session changes
  useEffect(() => {
    setEditedTitle(sessionTitle)
  }, [sessionTitle])

  // Focus input when editing starts
  useEffect(() => {
    if (isEditingTitle && titleInputRef.current) {
      titleInputRef.current.focus()
      titleInputRef.current.select()
    }
  }, [isEditingTitle])

  // Close more menu on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setShowMoreMenu(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleExportSession = async () => {
    if (!activeSessionId) return
    const title = activeSession?.title ?? activeSessionId
    const content = await buildSessionMarkdown(activeSessionId, title)
    const safeName = title.replace(/[/\\?%*:|"<>]/g, '-').slice(0, 50)
    await saveMarkdownFile(content, `${safeName}-${new Date().toISOString().slice(0, 10)}.md`)
  }

  const handleTitleSubmit = () => {
    const trimmed = editedTitle.trim()
    if (trimmed && trimmed !== sessionTitle && activeSessionId) {
      renameSession(activeSessionId, trimmed)
    } else {
      setEditedTitle(sessionTitle)
    }
    setIsEditingTitle(false)
  }

  const handleTitleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleTitleSubmit()
    } else if (e.key === 'Escape') {
      setEditedTitle(sessionTitle)
      setIsEditingTitle(false)
    }
  }

  return (
    <header
      className="titlebar-drag flex items-center gap-3 px-4 h-12 bg-surface-50 dark:bg-dark-bg border-b border-slate-200/60 dark:border-slate-800/60"
      style={{ minHeight: 48 }}
    >


      {/* Left section */}
      <div className="flex items-center gap-2 ml-16">
        {/* Sidebar Toggle */}
        <button
          onClick={onToggleSidebar}
          className="titlebar-no-drag p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150"
          title={sidebarCollapsed ? '展开侧边栏' : '收起侧边栏'}
        >
          <svg 
            className={`w-4.5 h-4.5 transition-transform duration-200 ${sidebarCollapsed ? 'rotate-180' : ''}`}
            fill="none" 
            stroke="currentColor" 
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h10M4 18h16" />
          </svg>
        </button>

        {/* Logo */}
        <div className="flex items-center gap-2 titlebar-no-drag">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-primary-400 to-primary-500 flex items-center justify-center shadow-glow">
            <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
            </svg>
          </div>
        </div>

        {/* Session Title - Editable */}
        <div className="titlebar-no-drag">
          {isEditingTitle ? (
            <input
              ref={titleInputRef}
              value={editedTitle}
              onChange={(e) => setEditedTitle(e.target.value)}
              onBlur={handleTitleSubmit}
              onKeyDown={handleTitleKeyDown}
              className="px-2 py-1 text-sm font-semibold bg-white dark:bg-slate-800 border border-primary-400 rounded-md outline-none text-slate-800 dark:text-slate-200 min-w-[120px]"
              maxLength={50}
            />
          ) : (
            <button
              onClick={() => setIsEditingTitle(true)}
              className="px-2 py-1 text-sm font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors"
              title="点击编辑标题"
            >
              {sessionTitle}
            </button>
          )}
        </div>
      </div>

      {/* Center - Drag Region (spacer) */}
      <div className="flex-1" />

      {/* Right section */}
      <div className="flex items-center gap-1.5 titlebar-no-drag">
        {/* RAG Indicator */}
        {ragEnabled && (
          <div 
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
              isSearchingKnowledge 
                ? 'bg-primary-100 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400 animate-pulse-soft' 
                : 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400'
            }`}
            title={isSearchingKnowledge ? '正在检索知识库...' : 'RAG 已启用'}
          >
            <div className={`w-1.5 h-1.5 rounded-full ${
              isSearchingKnowledge ? 'bg-primary-500 animate-pulse' : 'bg-emerald-500'
            }`} />
            <span>{isSearchingKnowledge ? '检索中' : 'RAG'}</span>
          </div>
        )}

        {/* Knowledge Base Button */}
        <button
          onClick={openKnowledgeModal}
          className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-primary-500 dark:hover:text-primary-400 transition-all duration-150"
          title="知识库"
        >
          <svg className="w-4.5 h-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
          </svg>
        </button>

        {/* More Menu */}
        <div className="relative" ref={moreMenuRef}>
          <button
            onClick={() => setShowMoreMenu(!showMoreMenu)}
            className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150"
            title="更多选项"
          >
            <svg className="w-4.5 h-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z" />
            </svg>
          </button>

          {/* Dropdown Menu */}
          {showMoreMenu && (
            <div className="absolute right-0 top-full mt-1 w-48 py-1.5 bg-white dark:bg-dark-surface rounded-xl border border-slate-200/60 dark:border-slate-700/60 shadow-soft-lg z-50 animate-scale-in origin-top-right">
              <button
                onClick={() => {
                  openConfigModal()
                  setShowMoreMenu(false)
                }}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
                模型配置
              </button>
              <button
                onClick={() => {
                  openKnowledgeModal()
                  setShowMoreMenu(false)
                }}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                </svg>
                知识库
              </button>
              {activeSessionId && (
                <button
                  onClick={() => {
                    handleExportSession()
                    setShowMoreMenu(false)
                  }}
                  className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                  </svg>
                  导出会话
                </button>
              )}
              <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
              <a
                href="https://github.com"
                target="_blank"
                rel="noopener noreferrer"
                className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                关于
              </a>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
