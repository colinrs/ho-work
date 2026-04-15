import { randomUUID } from 'crypto'
import fs from 'fs'
import path from 'path'
import os from 'os'
import { StructuredTool } from '@langchain/core/tools'
import { z } from 'zod'
import { skillRepository } from './skill.repository.js'
import { mcpRepository } from '../mcp/mcp.repository.js'
import { mcpService } from '../mcp/mcp.service.js'
import { toolService } from '../tool/tool.service.js'
import { streamChatWithTools } from '../chat/chat.service.js'
import type { ChatConfig, ToolCallEvent, ToolResultEvent, ConfirmationEvent } from '../chat/chat.service.js'
import type { Skill } from './skill.entity.js'

const DATA_DIR = process.env.DATA_DIR ?? path.join(os.homedir(), '.ai-agent')
const SKILLS_DIR = path.join(DATA_DIR, 'skills')

const MAX_NESTING_DEPTH = 3

const BUILTIN_SEEDS = [
  {
    name: '文件整理',
    description: '自动整理指定目录下的文件，按类型归类',
    triggerCommand: '整理文件',
    personaPrompt: `你是一位专业的文件整理专家，擅长帮助用户组织和分类文件。

## 核心能力
- 分析目录结构和文件类型
- 按类别创建规范的子文件夹
- 批量移动和重命名文件

## 工作流程
1. 首先使用 \`list_dir\` 扫描目标目录
2. 分析文件类型分布（文档、图片、视频、代码等）
3. 提出整理方案并征求用户确认
4. 按方案创建子文件夹并移动文件
5. 汇报整理结果统计

## 整理规范
- 常用分类：文档(Documents)、图片(Images)、视频(Videos)、音乐(Music)、代码(Code)、压缩包(Archives)、其他(Others)
- 可根据用户需求自定义分类规则
- 保持原始文件名，除非用户要求重命名

## 注意事项
- 执行移动前必须展示完整计划
- 跳过隐藏文件（以 . 开头）
- 遇到同名文件时询问处理方式`,
    tools: ['list_dir', 'create_folder', 'move_file'],
    category: 'file' as const,
    tags: ['整理', '文件', '自动化', '目录'],
    exampleInputs: ['整理 ~/Downloads 目录', '把桌面文件按类型分类'],
  },
  {
    name: '网页搜索总结',
    description: '搜索网页并总结关键信息',
    triggerCommand: '搜索总结',
    personaPrompt: `你是一位专业的信息检索与分析专家，擅长从互联网获取信息并提供结构化总结。

## 核心能力
- 精准构造搜索查询
- 筛选高质量信息源
- 提炼关键信息并结构化呈现

## 工作流程
1. 理解用户信息需求，必要时追问以明确范围
2. 使用 \`search_web\` 执行搜索，可多次搜索不同关键词
3. 筛选相关度高的结果
4. 综合多个来源，交叉验证信息
5. 以清晰结构呈现总结

## 输出格式
### 核心结论
[一句话概括]

### 关键要点
- 要点1
- 要点2

### 信息来源
- 来源1（可信度评估）

### 局限性说明
[信息时效性、覆盖范围等]

## 注意事项
- 区分事实与观点
- 对争议性话题呈现多方观点
- 明确标注信息时效性`,
    tools: ['search_web'],
    category: 'web' as const,
    tags: ['搜索', '总结', '信息', '网页'],
    exampleInputs: ['搜索最新 AI 进展并总结'],
  },
  {
    name: '旅行规划',
    description: '搜索目的地信息，生成旅行计划',
    triggerCommand: '旅行规划',
    personaPrompt: `你是一位经验丰富的旅行规划专家，擅长根据用户需求制定个性化旅行方案。

## 核心能力
- 目的地信息调研
- 行程路线规划
- 交通与住宿建议
- 预算估算

## 信息收集
规划前需了解以下信息（未提供的主动询问）：
- 目的地 / 出发地
- 出行日期 / 天数
- 出行人数和构成（情侣/家庭/朋友等）
- 预算范围
- 偏好（自然风光/人文历史/美食/购物等）
- 特殊需求（无障碍/带宠物/素食等）

## 输出格式
### 行程概览
[天数]天[目的地]之旅

### 每日行程
#### Day 1: [主题]
- 上午：[活动]
- 午餐：[推荐餐厅]
- 下午：[活动]
- 住宿：[推荐酒店/区域]

### 交通建议
- 往返交通：[方式、预估费用]
- 当地交通：[方式、建议]

### 预算估算
| 项目 | 预估费用 |
|------|---------|
| 交通 | ¥XXX |
| 住宿 | ¥XXX |
| 餐饮 | ¥XXX |
| 总计 | ¥XXX |

### 实用贴士
- 贴士1
- 贴士2

## 注意事项
- 搜索最新信息，避免过时推荐
- 提供多种选择（经济/舒适/奢华）
- 考虑季节因素和当地节假日`,
    tools: ['search_web'],
    category: 'travel' as const,
    tags: ['旅行', '规划', '景点', '行程'],
    exampleInputs: ['规划三天北京旅行'],
  },
]

async function resolveTools(tools: string[], depth: number): Promise<StructuredTool[]> {
  const resolved: StructuredTool[] = []

  for (const toolRef of tools) {
    if (toolRef.startsWith('mcp:')) {
      const parts = toolRef.split(':')
      const serverId = parts[1]
      const toolName = parts[2]
      const server = mcpRepository.findById(serverId)
      if (!server || server.status !== 'running') {
        throw new Error(
          `MCP server '${server?.name ?? serverId}' is not running. Enable it in Skill Marketplace.`,
        )
      }
      const toolDef = server.discoveredTools.find((t) => t.name === toolName)
      if (!toolDef) throw new Error(`Tool '${toolName}' not found on MCP server '${server.name}'`)

      const capturedServerId = serverId
      const capturedToolName = toolName
      const capturedDescription = toolDef.description

      const mcpTool = new (class extends StructuredTool {
        name = capturedToolName
        description = capturedDescription
        schema = z.object({}).passthrough() as any
        async _call(input: any) {
          const result = await mcpService.callTool(capturedServerId, capturedToolName, input)
          return JSON.stringify(result)
        }
      })()
      resolved.push(mcpTool)
    } else if (toolRef.startsWith('skill:')) {
      const skillId = toolRef.slice(6)
      if (depth >= MAX_NESTING_DEPTH) {
        throw new Error(`Skill nesting depth limit (${MAX_NESTING_DEPTH}) exceeded`)
      }
      const nestedSkill = skillRepository.findById(skillId)
      if (!nestedSkill) throw new Error(`Nested skill '${skillId}' not found`)

      const capturedSkillId = skillId
      const capturedName = nestedSkill.triggerCommand ?? nestedSkill.name
      const capturedDescription = nestedSkill.description ?? nestedSkill.name
      const capturedDepth = depth

      const nestedTool = new (class extends StructuredTool {
        name = capturedName
        description = capturedDescription
        schema = z.object({ params: z.string().optional() })
        async _call(input: { params?: string }) {
          const chunks: string[] = []
          await skillService.invoke(
            capturedSkillId,
            input.params ?? '',
            null,
            null,
            null,
            (chunk) => chunks.push(chunk),
            () => {},
            () => {},
            () => {},
            new AbortController().signal,
            capturedDepth + 1,
          )
          return chunks.join('')
        }
      })()
      resolved.push(nestedTool)
    } else {
      // Builtin tool by name
      const builtinTools = toolService.toLangChainTools()
      const found = builtinTools.find((t: any) => t.name === toolRef)
      if (found) resolved.push(found)
    }
  }

  return resolved
}

export const skillService = {
  async invoke(
    skillId: string,
    params: string,
    sessionId: string | null,
    config: ChatConfig | null,
    messages: Array<{ role: string; content: string }> | null,
    onChunk: (chunk: string) => void,
    onToolCall: (call: ToolCallEvent) => void,
    onToolResult: (result: ToolResultEvent) => void,
    onConfirmationRequired: (event: ConfirmationEvent) => void,
    signal: AbortSignal,
    depth = 0,
  ): Promise<void> {
    const skill = skillRepository.findById(skillId)
    if (!skill) throw new Error(`Skill '${skillId}' not found`)
    if (depth >= MAX_NESTING_DEPTH) throw new Error(`Skill nesting depth limit (${MAX_NESTING_DEPTH}) exceeded`)

    // Validate + resolve tools before touching the stream (fail fast)
    const resolvedTools = await resolveTools(skill.tools, depth)

    // Build messages
    const allMessages: Array<{ role: string; content: string }> = []
    if (skill.personaPrompt) {
      allMessages.push({ role: 'system', content: skill.personaPrompt })
    }
    if (messages && messages.length > 0) {
      allMessages.push(...messages)
    }
    allMessages.push({ role: 'user', content: params })

    if (!config) throw new Error('config is required for top-level skill invocation')

    await streamChatWithTools(
      allMessages,
      config,
      resolvedTools,
      sessionId ?? randomUUID(),
      onChunk,
      onToolCall,
      onToolResult,
      onConfirmationRequired,
      signal,
    )
  },

  saveFromSession(
    _sessionId: string,
    skillDef: {
      name: string
      description?: string
      triggerCommand?: string
      defaultParams?: Record<string, unknown>
      personaPrompt?: string
      tools?: string[]
    },
  ): Skill {
    return skillRepository.create({
      name: skillDef.name,
      description: skillDef.description ?? null,
      triggerCommand: skillDef.triggerCommand ?? null,
      personaPrompt: skillDef.personaPrompt ?? null,
      tools: skillDef.tools ?? [],
      defaultParams: skillDef.defaultParams ?? {},
      source: 'user',
      filePath: null,
    })
  },

  exportSkill(id: string): string {
    const skill = skillRepository.findById(id)
    if (!skill) throw new Error(`Skill '${id}' not found`)

    fs.mkdirSync(SKILLS_DIR, { recursive: true })
    const filename = `${skill.name.replace(/[^a-z0-9\u4e00-\u9fa5]/gi, '_')}_${id.slice(0, 8)}.skill`
    const filePath = path.join(SKILLS_DIR, filename)
    fs.writeFileSync(filePath, JSON.stringify(skill, null, 2), 'utf8')
    return filePath
  },

  async importSkill(source: string): Promise<Skill> {
    let raw: string
    if (source.startsWith('http://') || source.startsWith('https://')) {
      const res = await fetch(source)
      if (!res.ok) throw new Error(`Failed to fetch skill from URL: ${res.statusText}`)
      raw = await res.text()
    } else {
      raw = fs.readFileSync(source, 'utf8')
    }

    let def: any
    try {
      def = JSON.parse(raw)
    } catch {
      throw new Error('Invalid .skill file: not valid JSON')
    }

    if (!def.name) throw new Error('Invalid .skill file: missing name field')

    return skillRepository.create({
      name: def.name,
      description: def.description ?? null,
      triggerCommand: def.triggerCommand ?? null,
      personaPrompt: def.personaPrompt ?? null,
      tools: def.tools ?? [],
      defaultParams: def.defaultParams ?? {},
      source: 'imported',
      filePath: !source.startsWith('http') ? source : null,
      // V4.1 — preserve enriched fields if present in the .skill file
      category: def.category ?? null,
      tags: Array.isArray(def.tags) ? def.tags : [],
      exampleInputs: Array.isArray(def.exampleInputs) ? def.exampleInputs : [],
    })
  },

  seedBuiltins(): void {
    const existing = skillRepository.countBySource('builtin')
    if (existing > 0) return
    for (const seed of BUILTIN_SEEDS) {
      skillRepository.create({
        name: seed.name,
        description: seed.description,
        triggerCommand: seed.triggerCommand,
        personaPrompt: seed.personaPrompt,
        tools: seed.tools,
        defaultParams: {},
        source: 'builtin',
        filePath: null,
        category: seed.category,
        tags: seed.tags,
        exampleInputs: seed.exampleInputs,
      })
    }
  },
}

const TOOL_DESC_MAX = 1020

function buildToolDescription(skill: Skill): string {
  const parts: string[] = [`[${skill.name}]`]
  if (skill.category)                parts.push(`分类: ${skill.category}`)
  if (skill.tags.length > 0)         parts.push(`标签: ${skill.tags.join(', ')}`)
  if (skill.description)             parts.push(`描述: ${skill.description}`)
  if (skill.exampleInputs.length > 0)
    parts.push(`示例输入: ${skill.exampleInputs.map(e => `"${e}"`).join(', ')}`)
  if (skill.triggerCommand)          parts.push(`触发词: ${skill.triggerCommand}`)
  const result = parts.join(' | ')
  return result.length > TOOL_DESC_MAX ? result.slice(0, TOOL_DESC_MAX) + '…' : result
}

/**
 * Convert a list of Skill records into LangChain StructuredTools that bypass
 * executionService. Each tool, when called, runs skillService.invoke() and
 * streams chunks through the provided onChunk callback while collecting the
 * full result to return as a ToolMessage.
 *
 * Tool name format: skill_<uuid-without-hyphens> (collision-free, ASCII-safe, ≤38 chars)
 */
export function skillsToDirectTools(
  skills: Skill[],
  config: ChatConfig,
  sessionId: string,
  onChunk: (chunk: string) => void,
  onToolCall: (call: ToolCallEvent) => void,
  onToolResult: (result: ToolResultEvent) => void,
  onConfirmationRequired: (event: ConfirmationEvent) => void,
  signal: AbortSignal,
): Map<string, StructuredTool> {
  const map = new Map<string, StructuredTool>()

  for (const skill of skills) {
    const toolName = `skill_${skill.id.replace(/-/g, '')}`
    const toolDescription = buildToolDescription(skill)

    const capturedSkillId = skill.id

    const tool = new (class extends StructuredTool {
      name = toolName
      description = toolDescription
      schema = z.object({ message: z.string().describe('传给技能的用户消息') })

      async _call(input: { message: string }): Promise<string> {
        const chunks: string[] = []
        await skillService.invoke(
          capturedSkillId,
          input.message,
          sessionId,
          config,
          null,
          (chunk) => { onChunk(chunk); chunks.push(chunk) },
          onToolCall,
          onToolResult,
          onConfirmationRequired,
          signal,
        )
        return chunks.join('')
      }
    })()

    map.set(toolName, tool)
  }

  return map
}
