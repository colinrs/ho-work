export function AboutSection() {
  return (
    <div className="p-8 space-y-8">
      <div>
        <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200 mb-1">关于</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">应用信息与版本</p>
      </div>

      <div className="flex items-center gap-4">
        <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-primary-400 to-primary-500 flex items-center justify-center shadow-glow">
          <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
          </svg>
        </div>
        <div>
          <p className="text-lg font-semibold text-slate-800 dark:text-slate-100">HoWork</p>
          <p className="text-sm text-slate-500 dark:text-slate-400">桌面 AI Agent</p>
          <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">v0.1.0</p>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/40 dark:border-slate-700/40">
          <span className="text-sm text-slate-600 dark:text-slate-400">技术栈</span>
          <span className="text-xs text-slate-500 dark:text-slate-500">Tauri v2 + React 19 + Node.js</span>
        </div>
        <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/40 dark:border-slate-700/40">
          <span className="text-sm text-slate-600 dark:text-slate-400">数据存储</span>
          <span className="text-xs text-slate-500 dark:text-slate-500">~/.ai-agent/</span>
        </div>
        <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/40 dark:border-slate-700/40">
          <span className="text-sm text-slate-600 dark:text-slate-400">AI 框架</span>
          <span className="text-xs text-slate-500 dark:text-slate-500">LangChain + OpenAI Compatible</span>
        </div>
      </div>

      {/* 数据隐私 */}
      <div>
        <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200 mb-3">数据隐私</h3>
        <div className="space-y-2">
          <div className="flex items-start gap-3 px-4 py-3 rounded-xl bg-green-50 dark:bg-green-900/10 border border-green-200/60 dark:border-green-800/40">
            <svg className="w-4 h-4 text-green-500 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
            </svg>
            <div>
              <p className="text-sm font-medium text-green-800 dark:text-green-300">本地加密存储</p>
              <p className="text-xs text-green-700 dark:text-green-400 mt-0.5">所有 API Key 均以 AES-256-GCM 加密存储，数据目录：~/.ai-agent/</p>
            </div>
          </div>
          <div className="flex items-start gap-3 px-4 py-3 rounded-xl bg-blue-50 dark:bg-blue-900/10 border border-blue-200/60 dark:border-blue-800/40">
            <svg className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 5.636a9 9 0 010 12.728M15.536 8.464a5 5 0 010 7.072M6.343 17.657a9 9 0 010-12.728M9.172 15.536a5 5 0 010-7.072" />
            </svg>
            <div>
              <p className="text-sm font-medium text-blue-800 dark:text-blue-300">不收集任何使用数据</p>
              <p className="text-xs text-blue-700 dark:text-blue-400 mt-0.5">应用不联网，除您主动配置的 AI API 外，不与任何外部服务通信</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
