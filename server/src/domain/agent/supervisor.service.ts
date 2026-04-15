import { ChatOpenAI } from '@langchain/openai'
import { HumanMessage, AIMessage, SystemMessage, ToolMessage, BaseMessage } from '@langchain/core/messages'
import { z } from 'zod'
import { requireDefaultLlm } from '../../shared/llm.js'
import { agentRepository } from './agent.repository.js'
import { agentService } from './agent.service.js'
import type { Agent } from './agent.entity.js'
import type { WorkflowNode } from '../workflow/workflow.entity.js'

// ── Types ────────────────────────────────────────────────────────

export interface SupervisorEvent {
  type: 'agent_assign' | 'agent_start' | 'agent_result' | 'agent_failed'
  agentId?: string
  agentName?: string
  task?: string
  result?: string
  error?: string
  nodeId?: string
}

export interface SupervisorOptions {
  sessionId?: string
  onEvent?: (event: SupervisorEvent) => void
  signal?: AbortSignal
}

// ── Dynamic routing schema and prompt ───────────────────────────

function buildRouteSchema(agentIds: string[]) {
  const choices = [...agentIds, 'FINISH'] as [string, ...string[]]
  return z.object({
    nextAgent: z.enum(choices)
      .describe('下一步应该交给哪个 Agent 处理，或者 FINISH 表示任务完成'),
    taskForAgent: z.string().describe('给该 Agent 的具体任务描述'),
    reasoning: z.string().describe('选择该 Agent 的原因'),
  })
}

function buildSupervisorPrompt(agents: Agent[], maxRounds: number): string {
  const agentList = agents
    .map(a => `- ${a.id}：${a.personaPrompt.slice(0, 80).replace(/\n/g, ' ')}`)
    .join('\n')
  return `你是一个多 Agent 系统的任务主管（Supervisor）。你的职责是分析任务、分配工作给合适的专家 Agent，并根据执行结果决定下一步行动。

## 可用专家 Agent

${agentList}

## 决策框架

分配任务时，按以下顺序考虑：

1. **任务匹配**：哪个 Agent 的专长最符合当前任务需求？
2. **依赖关系**：当前任务是否依赖其他任务的输出？
3. **执行效率**：是否有更简单的方式完成相同目标？

## 工作规则

1. **单一分配**：每轮只分配给一个 Agent
2. **结果导向**：根据上一轮执行结果决定下一步
3. **任务完成**：当原始任务目标已达成时，选择 \`FINISH\`
4. **轮次限制**：最多 ${maxRounds} 轮，超过则强制 \`FINISH\`

## 输出要求

每次决策必须提供：
- \`nextAgent\`：下一个执行的 Agent ID，或 \`FINISH\`
- \`taskForAgent\`：给该 Agent 的具体、可执行的任务描述
- \`reasoning\`：选择该 Agent 的原因（一句话）

## 异常处理

- Agent 执行失败：分析失败原因，决定是换 Agent 重试还是调整任务
- 信息不足：可分配信息收集任务，再进行主任务
- 死循环风险：若连续两轮结果无进展，考虑 \`FINISH\` 并汇报原因`
}

/** Run a specialist agent on a specific task using its bound tools */
async function runSpecialist(
  agentId: string,
  task: string,
  llm: ChatOpenAI,
  sessionId: string,
): Promise<{ success: boolean; result: string }> {
  const agent = agentRepository.findById(agentId)
  if (!agent) return { success: false, result: `Agent ${agentId} 不存在` }

  const tools = agentService.getToolInstances(agentId, sessionId)

  // No tools (e.g., summary agent) — pure LLM completion
  if (tools.length === 0) {
    const response = await llm.invoke([
      new SystemMessage(agent.personaPrompt),
      new HumanMessage(task),
    ])
    return { success: true, result: String(response.content) }
  }

  // Tool-calling loop (max 5 iterations)
  const boundLlm = llm.bindTools(tools)
  const messages: BaseMessage[] = [
    new SystemMessage(agent.personaPrompt),
    new HumanMessage(task),
  ]

  const MAX_ITERATIONS = 5
  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const response = await boundLlm.invoke(messages) as AIMessage
    messages.push(response)

    const toolCalls = response.tool_calls ?? []
    if (toolCalls.length === 0) {
      return { success: true, result: String(response.content) }
    }

    // Execute each tool call
    for (const tc of toolCalls) {
      const tool = tools.find(t => t.name === tc.name)
      if (!tool) {
        messages.push(new ToolMessage({
          tool_call_id: tc.id ?? '',
          content: `工具 "${tc.name}" 不存在`,
        }))
        continue
      }
      try {
        const result = await tool.invoke(tc.args ?? {})
        messages.push(new ToolMessage({
          tool_call_id: tc.id ?? '',
          content: typeof result === 'string' ? result : JSON.stringify(result),
        }))
      } catch (err: any) {
        messages.push(new ToolMessage({
          tool_call_id: tc.id ?? '',
          content: `工具执行失败: ${err?.message ?? String(err)}`,
        }))
      }
    }
  }

  // Max iterations reached — return last message content
  const last = messages.at(-1)
  return {
    success: true,
    result: last instanceof AIMessage ? String(last.content) : '任务已处理，达到最大迭代次数',
  }
}

// ── Supervisor Service ───────────────────────────────────────────

export const supervisorService = {
  /**
   * Execute a workflow action node using the Supervisor → Specialist pattern.
   * Emits events for real-time team collaboration log.
   */
  async execute(
    node: WorkflowNode,
    opts: SupervisorOptions = {},
  ): Promise<{ success: boolean; result: string; error?: string }> {
    const { sessionId = '__supervisor__', onEvent, signal } = opts

    let llm: ChatOpenAI
    try {
      llm = requireDefaultLlm({ temperature: 0.1 })
    } catch (err: any) {
      return { success: false, result: '', error: err.message }
    }

    // Load agents dynamically — schema and prompt built from live registry
    const agents = agentRepository.findAll()
    if (agents.length === 0) {
      return { success: false, result: '', error: '没有可用的 Agent' }
    }

    const MAX_ROUNDS = 10
    const routeSchema = buildRouteSchema(agents.map(a => a.id))
    const supervisorPrompt = buildSupervisorPrompt(agents, MAX_ROUNDS)

    // Build task description from node
    const taskDescription = node.data.tool
      ? `${node.label}（使用工具 ${node.data.tool}，参数：${JSON.stringify(node.data.params ?? {})}）`
      : node.label

    const conversationHistory: string[] = []
    const supervisorLlm = llm.withStructuredOutput(routeSchema)

    for (let round = 0; round < MAX_ROUNDS; round++) {
      if (signal?.aborted) {
        return { success: false, result: '', error: 'aborted' }
      }

      // Supervisor decides next action
      const supervisorInput = [
        new SystemMessage(supervisorPrompt),
        new HumanMessage(
          `原始任务: ${taskDescription}\n\n执行历史:\n${
            conversationHistory.length > 0 ? conversationHistory.join('\n') : '（尚无）'
          }\n\n请决定下一步。`
        ),
      ]

      let route: z.infer<typeof routeSchema>
      try {
        route = await supervisorLlm.invoke(supervisorInput)
      } catch (err: any) {
        return { success: false, result: '', error: `Supervisor 调用失败: ${err.message}` }
      }

      if (route.nextAgent === 'FINISH') {
        const finalResult = conversationHistory.at(-1) ?? '任务完成'
        return { success: true, result: finalResult }
      }

      // Assign task to specialist
      const agentId = route.nextAgent
      const agent = agentRepository.findById(agentId)

      onEvent?.({
        type: 'agent_assign',
        agentId,
        agentName: agent?.name ?? agentId,
        task: route.taskForAgent,
        nodeId: node.id,
      })

      onEvent?.({
        type: 'agent_start',
        agentId,
        agentName: agent?.name ?? agentId,
        nodeId: node.id,
      })

      // Run specialist
      let agentResult: { success: boolean; result: string }
      try {
        agentResult = await runSpecialist(agentId, route.taskForAgent, llm, sessionId)
      } catch (err: any) {
        agentResult = { success: false, result: `执行失败: ${err.message}` }
      }

      if (agentResult.success) {
        onEvent?.({
          type: 'agent_result',
          agentId,
          agentName: agent?.name ?? agentId,
          result: agentResult.result,
          nodeId: node.id,
        })
        conversationHistory.push(`[${agent?.name ?? agentId}] ${agentResult.result}`)
      } else {
        onEvent?.({
          type: 'agent_failed',
          agentId,
          agentName: agent?.name ?? agentId,
          error: agentResult.result,
          nodeId: node.id,
        })

        // On failure, give supervisor a chance to retry with different agent
        conversationHistory.push(`[${agent?.name ?? agentId}] 执行失败: ${agentResult.result}`)
      }
    }

    // MAX_ROUNDS exceeded
    return {
      success: false,
      result: '',
      error: `超过最大轮次 (${MAX_ROUNDS})`,
    }
  },
}
