import { ChatOpenAI } from '@langchain/openai'
import { HumanMessage, SystemMessage } from '@langchain/core/messages'
import { z } from 'zod'
import { configRepository } from '../config/config.repository.js'
import { memoryService } from '../memory/memory.service.js'
import type { WorkflowGraph } from './workflow.entity.js'

// ── Zod schemas for structured output ────────────────────────────

const claritySchema = z.object({
  isClear: z.boolean().describe('目标是否足够清晰、具体，可以直接规划'),
  questions: z.array(z.string().max(100)).max(3).describe('如果不够清晰，列出需要用户补充的问题（最多3个）'),
})

const nodeDataSchema = z.object({
  agentType: z.string().optional().describe('处理该节点的 Agent 类型：search / file / browser / summary'),
  tool: z.string().optional().describe('具体工具名称（可选）'),
  params: z.record(z.unknown()).optional().describe('工具参数（可选）'),
  condition: z.string().optional().describe('decision 节点的判断条件'),
  timeout: z.number().optional().describe('超时时间（毫秒）'),
})

const nodeSchema = z.object({
  id: z.string().describe('节点唯一 ID，如 n1、n2'),
  type: z.enum(['start', 'action', 'decision', 'end']).describe('节点类型'),
  label: z.string().describe('节点显示名称'),
  data: nodeDataSchema,
})

const edgeSchema = z.object({
  id: z.string().describe('边唯一 ID，如 e1、e2'),
  source: z.string().describe('起始节点 ID'),
  target: z.string().describe('目标节点 ID'),
  label: z.string().optional().describe('分支标签，用于 decision 节点'),
})

const dagSchema = z.object({
  nodes: z.array(nodeSchema).min(2).describe('工作流节点列表，必须含 start 和 end 节点'),
  edges: z.array(edgeSchema).describe('节点连线列表'),
})

// ── Helpers ──────────────────────────────────────────────────────

function getDefaultLlm(): ChatOpenAI {
  const configs = configRepository.findAll()
  const cfg = configs.find(c => c.isDefault) ?? configs[0]
  if (!cfg) throw new Error('没有可用的模型配置，请先在设置中添加 API Key')

  return new ChatOpenAI({
    openAIApiKey: cfg.apiKey,
    configuration: { baseURL: cfg.baseUrl },
    modelName: cfg.model,
    maxTokens: cfg.maxTokens,
    temperature: 0.3, // lower temperature for structured planning
  })
}

function validateDag(graph: WorkflowGraph): string | null {
  const { nodes, edges } = graph
  if (nodes.length < 2) return '工作流至少需要 2 个节点'

  const nodeIds = new Set(nodes.map(n => n.id))
  const hasStart = nodes.some(n => n.type === 'start')
  const hasEnd = nodes.some(n => n.type === 'end')

  if (!hasStart) return '工作流必须包含 start 节点'
  if (!hasEnd) return '工作流必须包含 end 节点'

  // Check for duplicate IDs
  if (nodeIds.size !== nodes.length) return '存在重复的节点 ID'

  // Check all edge source/target reference existing nodes
  for (const edge of edges) {
    if (!nodeIds.has(edge.source)) return `边 ${edge.id} 的 source 节点 "${edge.source}" 不存在`
    if (!nodeIds.has(edge.target)) return `边 ${edge.id} 的 target 节点 "${edge.target}" 不存在`
  }

  return null
}

// ── Planner callbacks ─────────────────────────────────────────────

export interface PlannerCallbacks {
  onThinking: (step: string, detail?: string) => void
  onClarificationRequired: (questions: string[]) => void
  onDone: (dag: WorkflowGraph, name: string) => void
  onError: (message: string) => void
}

// ── Task Planner ─────────────────────────────────────────────────

const SYSTEM_PROMPT = `你是一个专业的任务规划 AI，负责将用户的目标分解为可执行的工作流 DAG。

工作流节点规则：
- start 节点：工作流入口，只能有一个
- action 节点：具体执行步骤，指定 agentType（search/file/browser/summary）
- decision 节点：条件判断，用于分支逻辑
- end 节点：工作流结束，只能有一个

agentType 选择指南：
- search：需要网络搜索信息时
- file：需要读写本地文件时
- browser：需要打开网页、提取网页内容、填写表单时
- summary：需要总结、整合信息时

要求：
1. 节点 ID 使用 n1、n2...格式
2. 边 ID 使用 e1、e2...格式
3. 步骤要具体、可执行，不要过于宏观
4. 复杂目标最多拆分为 8 个 action 节点
5. 每个 action 节点的 label 要简洁（10字以内）`

export const taskPlannerService = {
  async plan(
    userGoal: string,
    callbacks: PlannerCallbacks,
    signal?: AbortSignal,
  ): Promise<void> {
    if (signal?.aborted) return

    let llm: ChatOpenAI
    try {
      llm = getDefaultLlm()
    } catch (err: any) {
      callbacks.onError(err.message)
      return
    }

    // ── Step 0: Retrieve relevant memories ───────────────────────
    let memoryContext = ''
    try {
      const memories = await Promise.race([
        memoryService.retrieve(userGoal, 3),
        new Promise<null>(resolve => setTimeout(() => resolve(null), 500)),
      ])
      if (memories && memories.length > 0) {
        memoryContext = '\n\n【相关记忆】\n' +
          memories.map((m, i) => `${i + 1}. [${m.category}] ${m.content}`).join('\n')
        callbacks.onThinking('加载历史记忆', `找到 ${memories.length} 条相关记忆`)
      }
    } catch {
      // Memory retrieval is best-effort
    }

    // ── Step 1: Check clarity ────────────────────────────────────
    callbacks.onThinking('检查目标清晰度')

    try {
      const clarityLlm = llm.withStructuredOutput(claritySchema)
      const clarityResult = await clarityLlm.invoke([
        new SystemMessage('判断用户的目标是否足够清晰和具体，可以直接规划为工作流。如果模糊，给出 2-3 个澄清问题。'),
        new HumanMessage(`用户目标：${userGoal}`),
      ])

      if (!clarityResult.isClear && clarityResult.questions.length > 0) {
        callbacks.onClarificationRequired(clarityResult.questions)
        return
      }
    } catch (err: any) {
      // Clarity check failure is non-blocking — proceed with generation
      console.warn('[taskPlanner] clarity check failed, proceeding:', err.message)
    }

    if (signal?.aborted) return

    // ── Step 2: Generate DAG ─────────────────────────────────────
    callbacks.onThinking('生成工作流 DAG', '正在将目标分解为可执行步骤...')

    let dag: WorkflowGraph | null = null
    let lastError: string | null = null

    // Retry up to 2 times if validation fails
    for (let attempt = 0; attempt < 2; attempt++) {
      if (signal?.aborted) return

      try {
        const plannerLlm = llm.withStructuredOutput(dagSchema)
        const systemWithMemory = memoryContext
        ? SYSTEM_PROMPT + memoryContext
        : SYSTEM_PROMPT

      const result = await plannerLlm.invoke([
          new SystemMessage(systemWithMemory),
          new HumanMessage(
            attempt === 0
              ? `请为以下目标生成工作流 DAG：\n\n${userGoal}`
              : `请重新生成，上次失败原因：${lastError}\n\n目标：${userGoal}`,
          ),
        ])

        // Validate the generated DAG
        const validationError = validateDag(result as WorkflowGraph)
        if (validationError) {
          lastError = validationError
          console.warn(`[taskPlanner] dag validation failed (attempt ${attempt + 1}): ${validationError}`)
          continue
        }

        dag = result as WorkflowGraph
        break
      } catch (err: any) {
        lastError = err.message
        console.warn(`[taskPlanner] generation failed (attempt ${attempt + 1}):`, err.message)
      }
    }

    if (!dag) {
      callbacks.onError(`工作流生成失败：${lastError ?? '未知错误'}`)
      return
    }

    // ── Step 3: Deliver result ───────────────────────────────────
    callbacks.onThinking('规划完成', `共 ${dag.nodes.length} 个节点`)

    // Derive a name from the goal (first 20 chars)
    const name = userGoal.slice(0, 20) + (userGoal.length > 20 ? '...' : '')
    callbacks.onDone(dag, name)
  },
}
