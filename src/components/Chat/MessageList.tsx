import React, { useEffect, useRef, useCallback } from 'react'
import { Message } from '../../types'
import { MessageItem } from './MessageItem'
import { StreamingMessage } from './StreamingMessage'
import { useSessionStore } from '../../stores/sessionStore'
import { useSearchStore } from '../../stores/searchStore'

interface Props {
  messages: Message[]
  isStreaming: boolean
  streamingContent: string
  containerRef: React.RefObject<HTMLDivElement | null>
  onSendMessage?: (text: string) => void
  onRegenerateMessage?: (assistantMsgId: string, userContent: string) => void
}

export function MessageList({ messages, isStreaming, streamingContent, containerRef, onSendMessage, onRegenerateMessage }: Props) {
  const bottomRef = useRef<HTMLDivElement>(null)
  const ragTimeoutWarning = useSessionStore((s) => s.ragTimeoutWarning)
  const activeSessionId = useSessionStore((s) => s.activeSessionId)
  const messageHasMore = useSessionStore((s) => s.messageHasMore)
  const isLoadingMoreMap = useSessionStore((s) => s.isLoadingMore)
  const loadMoreMessages = useSessionStore((s) => s.loadMoreMessages)
  const { highlightedMessageId } = useSearchStore()
  const highlightedRef = useRef<HTMLDivElement>(null)

  const hasMore = activeSessionId ? messageHasMore[activeSessionId] ?? false : false
  const isLoadingMore = activeSessionId ? isLoadingMoreMap[activeSessionId] ?? false : false

  const handleScroll = useCallback(async () => {
    if (!containerRef.current || !activeSessionId || isLoadingMore || !hasMore) return
    
    const { scrollTop, scrollHeight } = containerRef.current
    if (scrollTop < 100) {
      const prevScrollHeight = scrollHeight
      await loadMoreMessages(activeSessionId)
      if (containerRef.current) {
        const newScrollHeight = containerRef.current.scrollHeight
        containerRef.current.scrollTop = newScrollHeight - prevScrollHeight
      }
    }
  }, [activeSessionId, isLoadingMore, hasMore, loadMoreMessages, containerRef])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    
    container.addEventListener('scroll', handleScroll)
    return () => container.removeEventListener('scroll', handleScroll)
  }, [containerRef, handleScroll])

  // New message added: jump instantly (avoid smooth scroll on every char)
  const prevMsgCountRef = useRef(messages.length)
  useEffect(() => {
    if (messages.length !== prevMsgCountRef.current) {
      prevMsgCountRef.current = messages.length
      bottomRef.current?.scrollIntoView({ behavior: 'auto' })
    }
  }, [messages.length])

  // During streaming: throttle smooth scroll to at most once per 200ms
  const scrollThrottleRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (!streamingContent) return
    if (scrollThrottleRef.current) return
    scrollThrottleRef.current = setTimeout(() => {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
      scrollThrottleRef.current = null
    }, 200)
  }, [streamingContent])

  useEffect(() => {
    if (!highlightedMessageId) return
    const timer = setTimeout(() => {
      highlightedRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 100)
    return () => clearTimeout(timer)
  }, [highlightedMessageId])

  // Empty state - new conversation
  if (messages.length === 0 && !isStreaming) {
    return (
      <div className="flex-1 flex items-center justify-center px-6">
        <div className="text-center space-y-6 max-w-md">
          {/* Animated icon */}
          <div className="relative w-24 h-24 mx-auto">
            {/* Background glow */}
            <div className="absolute inset-0 bg-primary-400/20 rounded-full blur-2xl motion-safe:animate-pulse" />
            {/* Icon container */}
            <div className="relative w-full h-full rounded-full bg-gradient-to-br from-surface-50 to-surface-100 dark:from-slate-800 dark:to-slate-900 flex items-center justify-center shadow-soft border border-slate-100/50 dark:border-slate-700/50">
              <svg className="w-12 h-12 text-primary-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
              </svg>
            </div>
          </div>
          
          {/* Title and subtitle */}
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
            {[
              '帮我写一份周报',
              '解释这段代码',
              '推荐几本好书',
            ].map((suggestion, i) => (
              <button
                key={i}
                onClick={() => onSendMessage?.(suggestion)}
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
    <div 
      ref={containerRef} 
      className="flex-1 overflow-y-auto px-6 py-6 scroll-smooth"
    >
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Load More Indicator */}
        {hasMore && (
          <div className="flex justify-center py-2">
            {isLoadingMore ? (
              <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                <span>加载更多消息...</span>
              </div>
            ) : (
              <button
                onClick={() => activeSessionId && loadMoreMessages(activeSessionId)}
                className="text-sm text-slate-500 dark:text-slate-400 hover:text-primary-500 dark:hover:text-primary-400 transition-colors"
              >
                ↑ 加载更早的消息
              </button>
            )}
          </div>
        )}

        {messages.map((msg, index) => {
          const precedingUserMsg = msg.role === 'assistant'
            ? [...messages].slice(0, index).reverse().find((m) => m.role === 'user')
            : undefined
          const handleRegenerate = onRegenerateMessage && !isStreaming && precedingUserMsg
            ? () => onRegenerateMessage(msg.id, precedingUserMsg.content)
            : undefined

          return (
            <div
              key={msg.id}
              ref={msg.id === highlightedMessageId ? highlightedRef : undefined}
              className={`transition-all duration-500 ${
                msg.id === highlightedMessageId
                  ? 'rounded-2xl ring-2 ring-primary-400/40 ring-offset-4 ring-offset-surface-50 dark:ring-offset-slate-900'
                  : ''
              }`}
              style={{ animationDelay: `${index * 50}ms` }}
            >
              <MessageItem message={msg} onRegenerate={handleRegenerate} />
            </div>
          )
        })}

        {/* RAG Timeout Warning */}
        {isStreaming && ragTimeoutWarning && (
          <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200/60 dark:border-amber-700/40 text-xs text-amber-700 dark:text-amber-400 animate-in fade-in slide-in-from-bottom-2 duration-300">
            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <span>知识库查询超时，已跳过知识库内容</span>
          </div>
        )}

        {/* Streaming Message */}
        {isStreaming && (
          <div className="animate-in fade-in slide-in-from-bottom-2 duration-300">
            <StreamingMessage content={streamingContent} />
          </div>
        )}
      </div>
      
      {/* Scroll anchor */}
      <div ref={bottomRef} className="h-4" />
    </div>
  )
}
