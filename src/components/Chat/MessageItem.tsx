import { useState } from 'react'
import ReactMarkdown from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import remarkGfm from 'remark-gfm'
import { Message } from '../../types'
import { CitationBlock } from './CitationBlock'
import { useSessionStore } from '../../stores/sessionStore'
import { parseSegments } from './ThinkingBlock'

interface Props {
  message: Message
  onRegenerate?: () => void
}

export function MessageItem({ message, onRegenerate }: Props) {
  const [copied, setCopied] = useState(false)
  const [memoriesExpanded, setMemoriesExpanded] = useState(false)
  const isUser = message.role === 'user'
  const citations = useSessionStore((s) => s.citations[message.id])
  const usedMemories = useSessionStore((s) => s.usedMemories[message.id])
  const rateMessage = useSessionStore((s) => s.rateMessage)

  const segments = parseSegments(message.content)
  // Strip thinking blocks; only show text segments
  const displayContent = segments.filter((s) => s.type === 'text').map((s) => s.content).join('\n\n').trim() || message.content

  const copy = () => {
    navigator.clipboard.writeText(displayContent)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const formatTime = (timestamp: number) => {
    const date = new Date(timestamp)
    return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  }

  return (
    <div className={`group flex gap-3 ${isUser ? 'flex-row-reverse' : 'flex-row'} animate-in fade-in slide-in-from-bottom-2 duration-300`}>
      {/* Avatar */}
      <div
        className={`flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold mt-1 transition-transform duration-200 group-hover:scale-105 ${
          isUser
            ? 'bg-gradient-to-br from-primary-400 to-primary-500 text-white shadow-sm'
            : message.isError
            ? 'bg-red-100 dark:bg-red-900/30 text-red-500'
            : 'bg-gradient-to-br from-surface-100 to-surface-200 dark:from-slate-700 dark:to-slate-800 text-slate-500 dark:text-slate-300 shadow-sm'
        }`}
      >
        {isUser ? (
          <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
            <path d="M12 12c2.7 0 4.8-2.1 4.8-4.8S14.7 2.4 12 2.4 7.2 4.5 7.2 7.2 9.3 12 12 12zm0 2.4c-3.2 0-9.6 1.6-9.6 4.8v2.4h19.2v-2.4c0-3.2-6.4-4.8-9.6-4.8z"/>
          </svg>
        ) : (
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z" />
          </svg>
        )}
      </div>

      {/* Content */}
      <div className={`flex flex-col ${isUser ? 'items-end max-w-[70%]' : 'items-start max-w-[75%]'}`}>
        {/* Label + Timestamp */}
        <div className={`flex items-center gap-2 mb-1.5 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}>
          {!isUser && !message.isError && (
            <span className="text-xs font-medium text-slate-400 dark:text-slate-500">AI</span>
          )}
          <span className="text-[10px] text-slate-300 dark:text-slate-600">
            {formatTime(message.createdAt)}
          </span>
        </div>

        {/* Message Bubble */}
        <div
          className={`relative px-4 py-3 text-[15px] leading-relaxed transition-all duration-200 ${
            isUser
              ? 'bg-gradient-to-br from-primary-400 to-primary-500 text-white rounded-2xl rounded-tr-md shadow-md hover:shadow-lg'
              : message.isError
              ? 'bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 border border-red-200/60 dark:border-red-800/40 rounded-2xl rounded-tl-md'
              : 'bg-white dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 rounded-2xl rounded-tl-md shadow-soft border border-slate-100/80 dark:border-slate-700/50'
          }`}
        >
          {/* Tail decoration for user bubble */}
          {isUser && (
            <div className="absolute top-0 -right-1.5 w-3 h-3 bg-primary-400 rounded-br-lg" style={{ clipPath: 'polygon(100% 0, 0 0, 100% 100%)' }} />
          )}
          
          {/* Tail decoration for assistant bubble */}
          {!isUser && !message.isError && (
            <div className="absolute top-0 -left-1.5 w-3 h-3 bg-white dark:bg-slate-800 rounded-bl-lg" style={{ clipPath: 'polygon(0 0, 100% 0, 0 100%)' }} />
          )}

          {isUser ? (
            <div>
              {message.attachments && message.attachments.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {message.attachments.map((att, i) => (
                    <span key={i} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs bg-white/20 text-white/90">
                      {att.type === 'image' ? (
                        <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                        </svg>
                      ) : (
                        <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                        </svg>
                      )}
                      <span className="max-w-[150px] truncate">{att.name}</span>
                    </span>
                  ))}
                </div>
              )}
              <p className="whitespace-pre-wrap">{message.content}</p>
            </div>
          ) : (
            <div className="prose prose-sm dark:prose-invert max-w-none prose-slate prose-p:mb-2 prose-p:last:mb-0 prose-headings:font-semibold prose-code:text-primary-600 dark:prose-code:text-primary-400 prose-table:w-full overflow-x-auto">
              <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>
                {displayContent}
              </ReactMarkdown>
            </div>
          )}
        </div>

        {/* Actions Row */}
        <div className={`flex items-center gap-1 mt-2 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}>
          {/* Copy button */}
          {!isUser && (
            <button
              onClick={copy}
              aria-label={copied ? '已复制' : '复制消息'}
              className={`flex items-center gap-1.5 px-2 py-1 text-xs rounded-md transition-all duration-200 cursor-pointer opacity-0 group-hover:opacity-100 focus:opacity-100 ${
                copied
                  ? 'bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400'
                  : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {copied ? (
                <>
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                  <span>已复制</span>
                </>
              ) : (
                <>
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                  </svg>
                  <span>复制</span>
                </>
              )}
            </button>
          )}

          {/* Regenerate button for assistant messages */}
          {!isUser && !message.isError && onRegenerate && (
            <button
              onClick={onRegenerate}
              aria-label="重新生成"
              className="flex items-center gap-1.5 px-2 py-1 text-xs rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all duration-200 cursor-pointer opacity-0 group-hover:opacity-100 focus:opacity-100"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
              <span>重新生成</span>
            </button>
          )}

          {/* Thumbs up/down feedback buttons for assistant messages */}
          {message.role === 'assistant' && !message.isError && (
            <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
              <button
                onClick={() => rateMessage(message.id, 1)}
                className={`p-1 rounded text-xs ${message.rating === 1 ? 'text-green-500' : 'text-gray-400 hover:text-green-500'}`}
                title="Helpful"
                aria-label="Mark as helpful"
              >
                👍
              </button>
              <button
                onClick={() => rateMessage(message.id, -1)}
                className={`p-1 rounded text-xs ${message.rating === -1 ? 'text-red-500' : 'text-gray-400 hover:text-red-500'}`}
                title="Not helpful"
                aria-label="Mark as not helpful"
              >
                👎
              </button>
            </div>
          )}
        </div>

        {/* Citations */}
        {!isUser && citations && citations.length > 0 && (
          <div className="w-full mt-3 animate-in fade-in slide-in-from-bottom-1 duration-200">
            <CitationBlock citations={citations} />
          </div>
        )}

        {/* Memory Usage Tags */}
        {!isUser && usedMemories && usedMemories.length > 0 && (
          <div className="mt-2">
            <button
              onClick={() => setMemoriesExpanded(e => !e)}
              aria-expanded={memoriesExpanded}
              aria-controls="memories-list"
              className="flex items-center gap-1 text-xs text-slate-400 dark:text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
            >
              <span>使用了 {usedMemories.length} 条记忆</span>
              <svg
                className={`w-3 h-3 transition-transform duration-150 ${memoriesExpanded ? 'rotate-180' : ''}`}
                fill="none" stroke="currentColor" viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
            {memoriesExpanded && (
              <ul id="memories-list" className="mt-1 space-y-0.5 pl-2 border-l-2 border-slate-200 dark:border-slate-700">
                {usedMemories.map(m => (
                  <li key={m.id} className="text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-medium">[{m.category}]</span>{' '}{m.content}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
