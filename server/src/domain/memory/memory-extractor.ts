import { HumanMessage, SystemMessage } from '@langchain/core/messages'
import { z } from 'zod'
import { createDefaultLlm } from '../../shared/llm.js'
import { workflowRepository } from '../workflow/workflow.repository.js'
import { memoryService } from './memory.service.js'
import type { MemoryCategory } from './memory.entity.js'

// ── Schema for LLM extraction output ─────────────────────────────

const memoryItemSchema = z.object({
  content: z.string().max(200).describe('记忆内容，简洁描述（最多200字）'),
  category: z.enum(['preference', 'fact', 'habit', 'task_pattern'])
    .describe('记忆分类：preference=用户偏好, fact=客观事实, habit=行为习惯, task_pattern=任务规律'),
})

const extractionSchema = z.object({
  memories: z.array(memoryItemSchema).max(5).describe('从执行日志中提取的关键记忆（最多5条）'),
})

// ── Helpers ──────────────────────────────────────────────────────

const EXTRACTION_PROMPT = `你是一个记忆提取专家。从工作流执行日志中提取有价值的记忆，用于未来规划时参考。

提取规则：
1. preference：用户明确表达的偏好（如"每次都在早上9点"、"偏好使用Notion"）
2. fact：工作流揭示的客观事实（如"用户的工作目录是~/Desktop"）
3. habit：用户的行为习惯（如"通常会总结成bullet points"）
4. task_pattern：任务模式规律（如"财经类任务通常需要搜索多个来源"）

不要提取：
- 临时性信息
- 过于具体的一次性数据
- 已经众所周知的常识`

// ── Extractor ────────────────────────────────────────────────────

export const memoryExtractor = {
  /**
   * Extract memories from a completed workflow and store them.
   * Called asynchronously after workflow completion — must not throw.
   */
  async extractAndStore(workflowId: string, sourceSessionId?: string): Promise<void> {
    try {
      const llm = createDefaultLlm({ maxTokens: 1024, temperature: 0.2 })
      if (!llm) return

      // Gather workflow execution summary
      const workflow = workflowRepository.findById(workflowId)
      if (!workflow) return

      const logs = workflowRepository.findLogsByWorkflowId(workflowId)
      if (logs.length === 0) return

      // Build a concise summary of the execution
      const logSummary = logs
        .filter(l => l.status === 'completed')
        .map(l => {
          const input = l.inputJson ? JSON.parse(l.inputJson) : {}
          const output = l.outputJson ? String(JSON.parse(l.outputJson)).slice(0, 300) : ''
          return `节点 "${l.nodeId}"：输入=${JSON.stringify(input).slice(0, 100)}，输出=${output}`
        })
        .join('\n')

      if (!logSummary.trim()) return

      const extractorLlm = llm.withStructuredOutput(extractionSchema)
      const result = await extractorLlm.invoke([
        new SystemMessage(EXTRACTION_PROMPT),
        new HumanMessage(
          `工作流名称：${workflow.name}\n\n执行日志摘要：\n${logSummary}`
        ),
      ])

      // Store each extracted memory
      for (const item of result.memories) {
        if (!item.content.trim()) continue
        await memoryService.store(
          item.content,
          item.category as MemoryCategory,
          sourceSessionId,
        ).catch(err => {
          console.warn('[memoryExtractor] store failed:', err)
        })
      }

      if (result.memories.length > 0) {
        console.log(`[memoryExtractor] extracted ${result.memories.length} memories from workflow ${workflowId}`)
      }
    } catch (err) {
      // Never throw — extraction is best-effort
      console.warn('[memoryExtractor] extraction failed:', err)
    }
  },
}
