export function AccountSection() {
  return (
    <div className="p-8 space-y-8">
      <div>
        <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200 mb-1">账号</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">管理您的账号信息</p>
      </div>

      <div className="flex items-center gap-6">
        <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-primary-400 to-primary-500 flex items-center justify-center shadow-glow">
          <svg className="w-10 h-10 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
          </svg>
        </div>
        <div className="space-y-1">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">本地用户</p>
          <p className="text-xs text-slate-400 dark:text-slate-500">所有数据存储在本地 ~/.ai-agent/</p>
        </div>
      </div>

      <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-700/60">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          HoWork 是一个完全本地运行的 AI Agent。您的数据（会话、知识库、记忆）均存储在本地，不会上传到任何服务器。
        </p>
      </div>
    </div>
  )
}
