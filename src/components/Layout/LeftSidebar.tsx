import { useEffect, useState, useMemo, useCallback } from 'react'
import { useSessionStore } from '../../stores/sessionStore'
import { useUIStore } from '../../stores/uiStore'
import { useFolderStore, getSortedFolders } from '../../stores/folderStore'
import { useSearchStore } from '../../stores/searchStore'
import { SessionItem } from '../Sidebar/SessionItem'
import { FolderItem } from '../Sidebar/FolderItem'
import { SearchBox } from '../Sidebar/SearchBox'
import { SearchResultItem } from '../Sidebar/SearchResultItem'
import { buildSessionMarkdown, saveMarkdownFile } from '../../utils/exportSession'

export function LeftSidebar() {
  const { sessions, activeSessionId, createSession, switchSession, renameSession, deleteSession, moveSession } =
    useSessionStore()
  const { theme, setTheme, openSettings, openConfigModal, openWorkflowPanel, openMemoryPanel, openTriggerPanel } = useUIStore()
  const { folders, collapsedIds, sortMode, loadFolders, loadCollapseState, loadSortMode, restoreCollapseIds } =
    useFolderStore()
  const { query, results, isSearching, navigateToResult } = useSearchStore()

  const [searchSnapshot, setSearchSnapshot] = useState<Set<string> | null>(null)

  useEffect(() => {
    const isActive = query.length >= 2
    if (isActive && searchSnapshot === null) {
      setSearchSnapshot(new Set(collapsedIds))
    } else if (!isActive && searchSnapshot !== null) {
      restoreCollapseIds(searchSnapshot)
      setSearchSnapshot(null)
    }
  }, [query])

  useEffect(() => {
    loadFolders().then(() => loadCollapseState())
    loadSortMode() // still needed for FolderItem sort order
  }, [])

  const toggleTheme = useCallback(
    () => setTheme(theme === 'dark' ? 'light' : 'dark'),
    [theme, setTheme],
  )

  const handleExportSession = useCallback(async (sessionId: string) => {
    const title = useSessionStore.getState().sessions.find((s) => s.id === sessionId)?.title ?? sessionId
    const content = await buildSessionMarkdown(sessionId, title)
    const safeName = title.replace(/[/\\?%*:|"<>]/g, '-').slice(0, 50)
    await saveMarkdownFile(content, `${safeName}-${new Date().toISOString().slice(0, 10)}.md`)
  }, [])

  const isSearchActive = query.length >= 2
  const rootFolders = useMemo(
    () => getSortedFolders(folders.filter((f) => f.parentId === null), sortMode),
    [folders, sortMode],
  )
  const uncategorizedSessions = useMemo(
    () => sessions.filter((s) => s.folderId === null),
    [sessions],
  )
  const activeFolderId = useMemo(
    () => sessions.find((s) => s.id === activeSessionId)?.folderId ?? null,
    [sessions, activeSessionId],
  )

  return (
    <div className="flex flex-col w-[240px] shrink-0 h-full border-r border-slate-200/60 dark:border-slate-800/60 bg-surface-50 dark:bg-dark-bg">
      {/* Header - draggable area with macOS traffic lights inset */}
      <div
        data-tauri-drag-region
        className="px-4 pb-3 flex items-center justify-between shrink-0"
        style={{ paddingTop: 'max(28px, env(titlebar-area-y, 28px))' }}
      >
        <div className="flex items-center gap-2 pointer-events-none select-none">
          <div className="w-6 h-6 rounded-md bg-gradient-to-br from-primary-400 to-primary-500 flex items-center justify-center shadow-sm">
            <svg className="w-3.5 h-3.5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
            </svg>
          </div>
          <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">HoWork</span>
        </div>
        <button
          data-tauri-drag-region-exclude
          onClick={createSession}
          className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          title="新建会话"
          aria-label="新建会话"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
        </button>
      </div>

      {/* Search */}
      <div className="px-3 pb-2">
        <SearchBox activeFolderId={activeFolderId} />
      </div>

      {/* Session list */}
      <div className="flex-1 overflow-y-auto px-3 py-1 space-y-0.5">
        {isSearchActive ? (
          isSearching ? (
            <p className="text-xs text-slate-400 dark:text-slate-500 text-center py-6">搜索中…</p>
          ) : results.length === 0 ? (
            <p className="text-xs text-slate-400 dark:text-slate-600 text-center py-6">未找到相关会话或消息</p>
          ) : (
            results.map((result, i) => (
              <SearchResultItem
                key={`${result.sessionId}-${result.messageId ?? i}`}
                result={result}
                query={query}
                onClick={() => navigateToResult(result, switchSession)}
              />
            ))
          )
        ) : (
          <>
            {uncategorizedSessions.map((session) => (
              <SessionItem
                key={session.id}
                session={session}
                isActive={session.id === activeSessionId}
                onClick={() => switchSession(session.id)}
                onRename={(title) => renameSession(session.id, title)}
                onDelete={() => deleteSession(session.id)}
                onExport={() => handleExportSession(session.id)}
              />
            ))}
            {rootFolders.map((folder) => (
              <FolderItem
                key={folder.id}
                folder={folder}
                allFolders={folders}
                sessions={sessions}
                activeSessionId={activeSessionId}
                collapsedIds={collapsedIds}
                sortMode={sortMode}
                depth={0}
                onSessionClick={switchSession}
                onSessionRename={(id, title) => renameSession(id, title)}
                onSessionDelete={deleteSession}
                onDropSession={(sessionId, folderId) => moveSession(sessionId, folderId)}
                onSessionExport={handleExportSession}
              />
            ))}
          </>
        )}
      </div>

      {/* Footer */}
      <div className="px-3 py-3 border-t border-slate-200/60 dark:border-slate-800/60 shrink-0 space-y-1">
        {/* Feature quick-access row */}
        <div className="flex gap-1">
          <button
            onClick={openWorkflowPanel}
            className="flex-1 flex items-center justify-center gap-1 py-1.5 text-xs text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            title="工作流"
          >
            <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
            </svg>
            工作流
          </button>
          <button
            onClick={openMemoryPanel}
            className="flex-1 flex items-center justify-center gap-1 py-1.5 text-xs text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            title="记忆"
          >
            <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
            </svg>
            记忆
          </button>
          <button
            onClick={openTriggerPanel}
            className="flex-1 flex items-center justify-center gap-1 py-1.5 text-xs text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            title="触发器"
          >
            <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            触发器
          </button>
        </div>
        {/* Bottom row: model config + settings + theme */}
        <div className="flex items-center gap-1">
          <button
            onClick={openConfigModal}
            className="flex-1 flex items-center gap-2 px-3 py-2 text-sm text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            title="模型配置"
          >
            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
            </svg>
            模型配置
          </button>
          <button
            onClick={() => openSettings('general')}
            className="p-2 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            title="设置"
            aria-label="应用设置"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          </button>
          <button
            onClick={toggleTheme}
            className="p-2 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            title={theme === 'dark' ? '切换到亮色' : '切换到暗色'}
            aria-label={theme === 'dark' ? '切换到亮色模式' : '切换到暗色模式'}
          >
            {theme === 'dark' ? (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
              </svg>
            ) : (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
              </svg>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
