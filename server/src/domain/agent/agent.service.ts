import { agentRepository } from './agent.repository.js'
import { fileSystemService } from '../file-system/file-system.service.js'
import { browserService } from '../browser/browser.service.js'
import { webSearchService } from '../web-search/web-search.service.js'
import type { Agent } from './agent.entity.js'
import type { StructuredTool } from '@langchain/core/tools'

// ── Tool instance registry ───────────────────────────────────────

/** Mapping from tool name → StructuredTool instance factory */
function getAllAvailableTools(sessionId = '__agent__'): Map<string, StructuredTool> {
  const tools = new Map<string, StructuredTool>()

  const allTools = [
    ...fileSystemService.getTools(),
    ...browserService.getTools(sessionId),
    ...webSearchService.getTools(),
  ]

  for (const tool of allTools) {
    tools.set(tool.name, tool)
  }

  return tools
}

// ── Agent Service ────────────────────────────────────────────────

export const agentService = {
  findAll(): Agent[] {
    return agentRepository.findAll()
  },

  findById(id: string): Agent | null {
    return agentRepository.findById(id)
  },

  create(params: Omit<Agent, 'id' | 'createdAt' | 'updatedAt' | 'isBuiltin'>): Agent {
    return agentRepository.create({ ...params, isBuiltin: false })
  },

  update(id: string, params: Partial<Pick<Agent, 'name' | 'personaPrompt' | 'tools'>>): Agent | null {
    return agentRepository.update(id, params)
  },

  delete(id: string): boolean {
    return agentRepository.delete(id)
  },

  /**
   * Get LangChain StructuredTool instances for a given agent.
   * Filters the global tool registry by the agent's tools list.
   */
  getToolInstances(agentId: string, sessionId = '__agent__'): StructuredTool[] {
    const agent = agentRepository.findById(agentId)
    if (!agent) return []

    const available = getAllAvailableTools(sessionId)
    return agent.tools
      .map(name => available.get(name))
      .filter((t): t is StructuredTool => t !== undefined)
  },

  /**
   * Execute a task using a specific agent.
   * Returns the agent's response text.
   * Phase 1: placeholder — full LangGraph routing wired in Task #8.
   */
  async executeTask(
    agentId: string,
    task: string,
    sessionId = '__agent__',
  ): Promise<{ success: boolean; result: string }> {
    const agent = agentRepository.findById(agentId)
    if (!agent) {
      return { success: false, result: `Agent "${agentId}" 不存在` }
    }

    // Phase 1 placeholder
    // In Task #8 this will call the actual LLM with agent's personaPrompt + tools
    return {
      success: true,
      result: `[${agent.name}] 收到任务: "${task}"（Phase 1 占位）`,
    }
  },
}
