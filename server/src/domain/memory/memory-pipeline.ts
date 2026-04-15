import { messageRepository } from '../message/message.repository.js'
import { memoryRepository } from './memory.repository.js'
import { memoryService, isMemoryEnabled } from './memory.service.js'
import {
  searchMemoryVectors,
  deleteMemoryVector,
  addMemoryVector,
} from '../../shared/vector-store/memory-store.js'
import { createDefaultLlm } from '../../shared/llm.js'
import { SystemMessage, HumanMessage } from '@langchain/core/messages'
import { z } from 'zod'
import type { Memory, MemoryCategory } from './memory.entity.js'

// ── Schemas ──────────────────────────────────────────────────────

const extractionSchema = z.object({
  memories: z.array(z.object({
    content: z.string().max(200),
    category: z.enum(['preference', 'fact', 'habit', 'task_pattern']),
  })).max(5),
})

const conflictSchema = z.object({
  action: z.enum(['update', 'keep_both']),
  updatedContent: z.string().max(200).optional(),
})

// ── Prompts ───────────────────────────────────────────────────────

const EXTRACTION_PROMPT = `你是一个记忆提取专家。从对话记录中提取有价值的记忆，用于未来交互时参考。

提取规则：
1. preference：用户明确表达的偏好（如"偏好使用 TypeScript"）
2. fact：对话揭示的客观事实（如"用户的工作目录是~/Desktop"）
3. habit：用户的行为习惯（如"通常会总结成 bullet points"）
4. task_pattern：任务模式规律（如"技术类问题通常需要代码示例"）

不要提取：临时性信息、过于具体的一次性数据、已知常识`

const CONFLICT_PROMPT = `你是记忆管理员。判断两条记忆是否冲突，给出处理建议。

- 若新记忆使旧记忆过时或矛盾，返回 { "action": "update", "updatedContent": "<合并后的准确表述，最多200字>" }
- 若两条记忆可以并存，返回 { "action": "keep_both" }`


// ── Vector retry helper ────────────────────────────────────────────────────────

/**
 * Attempt to add a memory to the vector store, retrying on transient failures.
 * Delays: 500 ms, 1 s, 2 s. On final failure, marks the DB record as 'pending'
 * so startup re-sync can recover it. Always call fire-and-forget (do not await).
 */
export async function addMemoryVectorWithRetry(
  id: string,
  content: string,
  category: MemoryCategory,
  maxAttempts = 3,
): Promise<void> {
  const delays = [500, 1000, 2000]
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      await addMemoryVector(id, content, category)
      memoryRepository.setVectorStatus(id, 'ok')
      return
    } catch (err) {
      if (attempt < maxAttempts - 1) {
        await new Promise<void>(resolve => setTimeout(resolve, delays[Math.min(attempt, delays.length - 1)]))
      } else {
        console.warn('[memoryPipeline] vector indexing failed after', maxAttempts, 'attempts for memory', id, err)
        memoryRepository.setVectorStatus(id, 'pending')
      }
    }
  }
}

// ── Pipeline ──────────────────────────────────────────────────────

export const memoryPipeline = {
  /**
   * Check if session has reached N assistant-message pairs; if so, extract memories.
   * "1 pair" = 1 assistant message (system/user not counted).
   * If session is deleted, findBySession returns [] → pairs=0 → silent return.
   * Fire-and-forget: all exceptions are caught and logged, never propagated.
   */
  async maybeExtract(sessionId: string, everyN: number): Promise<void> {
    if (!isMemoryEnabled()) return
    try {
      const allMessages = messageRepository.findBySession(sessionId)
      // B3: exclude error messages — they are counted in allMessages but never trigger
      // maybeExtract (trigger guard uses !isError), so they must not count here either
      const validAssistants = allMessages.filter(m => m.role === 'assistant' && !m.isError)
      const pairs = validAssistants.length
      if (pairs === 0 || pairs % everyN !== 0) return
      // B4: anchor window to the (everyN)th-from-last valid assistant, then walk back
      // to include the user message that opened that round. This correctly handles
      // unequal user/assistant ratios (tool confirmations) and interleaved errors.
      const cutoffAssistant = validAssistants[validAssistants.length - everyN]
      const cutoffIdx = cutoffAssistant ? allMessages.findIndex(m => m.id === cutoffAssistant.id) : 0
      let windowStart = cutoffIdx
      while (windowStart > 0 && allMessages[windowStart - 1].role !== 'assistant') {
        windowStart--
      }
      const recent = allMessages.slice(windowStart).filter(m => !m.isError)
      await memoryPipeline.extractFromMessages(recent, sessionId)
    } catch (err) {
      console.warn('[memoryPipeline] maybeExtract failed:', err)
    }
  },

  /** Extract memories from a message list and store them. Used by maybeExtract and tests. */
  async extractFromMessages(
    messages: Array<{ role: string; content: string }>,
    sessionId: string,
  ): Promise<void> {
    const llm = createDefaultLlm({ maxTokens: 512, temperature: 0.1 })
    if (!llm) return
    const summary = messages
      .map(m => `${m.role === 'user' ? '用户' : 'AI'}：${m.content.slice(0, 200)}`)
      .join('\n')
    const extractorLlm = llm.withStructuredOutput(extractionSchema)
    const result = await extractorLlm.invoke([
      new SystemMessage(EXTRACTION_PROMPT),
      new HumanMessage(`对话记录：\n${summary}`),
    ])
    for (const item of result.memories) {
      if (!item.content.trim()) continue
      await memoryPipeline.storeWithConflictCheck(
        item.content,
        item.category as MemoryCategory,
        sessionId,
      ).catch(err => console.warn('[memoryPipeline] storeWithConflictCheck failed:', err))
    }
  },

  /**
   * Store with conflict check. Used by extractFromMessages and directly by chat.router.
   * score >= 0.95  → skip (near-duplicate)
   * 0.7 <= score < 0.95 → LLM conflict resolution
   * score < 0.7   → direct insert
   */
  async storeWithConflictCheck(
    content: string,
    category: MemoryCategory,
    sourceSessionId?: string,
  ): Promise<Memory | null> {
    if (!isMemoryEnabled()) return null
    if (!content.trim()) return null
    const topResults = await searchMemoryVectors(content, 1).catch(() => [])
    const top = topResults[0]

    if (!top || top.score < 0.7) {
      // No similar memory found — insert directly (dedup check already done above)
      const record = memoryRepository.create({ content, category, sourceSessionId: sourceSessionId ?? null })
      addMemoryVectorWithRetry(record.id, content, category).catch(() => {})
      setImmediate(() => memoryService.evict().catch(() => {}))
      return record
    }
    if (top.score >= 0.95) {
      return null
    }

    const resolution = await memoryPipeline.resolveConflict(top.content, content)
    if (resolution.action === 'update') {
      const updated = memoryRepository.update(top.id, resolution.updatedContent)
      await deleteMemoryVector(top.id).catch(() => {})
      addMemoryVectorWithRetry(top.id, resolution.updatedContent, category).catch(() => {})
      return updated
    }
    // keep_both: insert as new memory (dedup check already done above)
    const record = memoryRepository.create({ content, category, sourceSessionId: sourceSessionId ?? null })
    addMemoryVectorWithRetry(record.id, content, category).catch(() => {})
    setImmediate(() => memoryService.evict().catch(() => {}))
    return record
  },

  /**
   * LLM conflict arbiter. 3s timeout; any failure returns keep_both.
   * Promise.race timeout resolves null; withStructuredOutput never returns null (only throws).
   * So null can only come from timeout → safe to check with !result.
   */
  async resolveConflict(
    oldContent: string,
    newContent: string,
  ): Promise<{ action: 'update'; updatedContent: string } | { action: 'keep_both' }> {
    try {
      const llm = createDefaultLlm({ maxTokens: 512, temperature: 0.1 })
      if (!llm) return { action: 'keep_both' }
      const conflictLlm = llm.withStructuredOutput(conflictSchema)
      const result = await Promise.race([
        conflictLlm.invoke([
          new SystemMessage(CONFLICT_PROMPT),
          new HumanMessage(`旧记忆：${oldContent}\n新记忆：${newContent}`),
        ]),
        new Promise<null>(resolve => setTimeout(() => resolve(null), 3000)),
      ])
      if (!result) return { action: 'keep_both' }
      if (result.action === 'update' && result.updatedContent?.trim()) {
        return { action: 'update', updatedContent: result.updatedContent }
      }
      return { action: 'keep_both' }
    } catch {
      return { action: 'keep_both' }
    }
  },
}
