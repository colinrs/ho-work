import { homedir } from 'os'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import { StructuredTool } from '@langchain/core/tools'
import { z } from 'zod'
import { mcpRepository } from './mcp.repository.js'
import type { McpToolDef } from './mcp.entity.js'

// ── JSON Schema → Zod conversion ────────────────────────────────────────────

function jsonSchemaToZod(schema: Record<string, unknown>): z.ZodTypeAny {
  if (!schema || typeof schema !== 'object') return z.unknown()

  const type = schema.type as string | undefined

  if (schema.enum && Array.isArray(schema.enum) && schema.enum.length > 0) {
    if (schema.enum.every((v) => typeof v === 'string')) {
      return z.enum(schema.enum as [string, ...string[]])
    }
    return z.unknown()
  }

  if (type === 'string')  return z.string()
  if (type === 'number' || type === 'integer') return z.number()
  if (type === 'boolean') return z.boolean()

  if (type === 'array') {
    const itemSchema = schema.items
      ? jsonSchemaToZod(schema.items as Record<string, unknown>)
      : z.unknown()
    return z.array(itemSchema)
  }

  if (type === 'object' || schema.properties) {
    const props = (schema.properties ?? {}) as Record<string, unknown>
    const required = (schema.required ?? []) as string[]
    const shape: Record<string, z.ZodTypeAny> = {}
    for (const [key, val] of Object.entries(props)) {
      const fieldSchema = jsonSchemaToZod(val as Record<string, unknown>)
      shape[key] = required.includes(key) ? fieldSchema : fieldSchema.optional()
    }
    return z.object(shape)
  }

  return z.unknown()
}

// ── Module-level helpers (avoid circular ref with mcpService object) ─────────

interface RunningEntry {
  client: Client
  transport: Transport
}

const runningClients = new Map<string, RunningEntry>()

async function callToolDirect(
  serverId: string,
  toolName: string,
  params: Record<string, unknown>,
): Promise<unknown> {
  const entry = runningClients.get(serverId)
  if (!entry) throw new Error(`MCP server '${serverId}' is not running`)
  return entry.client.callTool({ name: toolName, arguments: params })
}

function buildMcpStructuredTool(serverId: string, toolDef: McpToolDef): StructuredTool {
  const zodSchema = jsonSchemaToZod(toolDef.inputSchema)
  const capturedServerId = serverId
  const capturedToolName = toolDef.name
  return new (class extends StructuredTool {
    name = `mcp__${capturedServerId.slice(0, 8)}__${capturedToolName}`
    description = toolDef.description
    // MCP tool inputSchema is expected to be an object at the top level.
    // cast required because StructuredTool.schema is typed as ZodObject<any>.
    schema = zodSchema as any
    async _call(input: any) {
      const result = await callToolDirect(capturedServerId, capturedToolName, input)
      return JSON.stringify(result)
    }
  })()
}

export { jsonSchemaToZod }

export const mcpService = {
  async startServer(id: string): Promise<void> {
    const server = mcpRepository.findById(id)
    if (!server) throw new Error(`MCP server ${id} not found`)
    if (runningClients.has(id)) return

    mcpRepository.update(id, { status: 'starting', errorMsg: null })

    const client = new Client({ name: 'ho-work', version: '1.0.0' }, { capabilities: {} })

    let transport: Transport

    try {
      if (server.type === 'http') {
        transport = new StreamableHTTPClientTransport(new URL(server.url), {
          requestInit: { headers: server.headers },
          reconnectionOptions: {
            maxRetries: 0,
            initialReconnectionDelay: 0,
            maxReconnectionDelay: 0,
            reconnectionDelayGrowFactor: 1,
          },
        })
      } else {
        const expandedArgs = server.args.map((a) =>
          a.startsWith('~/') || a === '~' ? homedir() + a.slice(1) : a
        )
        transport = new StdioClientTransport({
          command: server.command,
          args: expandedArgs,
          env: { ...process.env, ...server.env } as Record<string, string>,
        })
      }
      await Promise.race([
        client.connect(transport),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('MCP connect timeout (10s)')), 10_000),
        ),
      ])
    } catch (err: any) {
      const msg = err?.message?.includes('401') || err?.message?.includes('403')
        ? '认证失败，请检查 headers 配置'
        : err.message
      mcpRepository.update(id, { status: 'error', errorMsg: msg })
      try { await transport!.close() } catch {}
      throw err
    }

    runningClients.set(id, { client, transport })
    mcpRepository.update(id, { status: 'running' })

    // Auto-discover tools after reaching running
    try {
      await mcpService.discoverTools(id)
    } catch (err: any) {
      console.error(`[mcp] discoverTools failed for server ${id}:`, err.message)
    }

    // Handle runtime crash — single retry after 3s
    transport.onclose = async () => {
      if (!runningClients.has(id)) return
      runningClients.delete(id)
      const srv = mcpRepository.findById(id)
      if (!srv || srv.status === 'stopped') return
      mcpRepository.update(id, { status: 'error', errorMsg: 'Process exited unexpectedly' })
      setTimeout(async () => {
        try { await mcpService.startServer(id) } catch {}
      }, 3_000)
    }
  },

  async stopServer(id: string): Promise<void> {
    const entry = runningClients.get(id)
    if (entry) {
      runningClients.delete(id)
      try { await entry.transport.close() } catch {}
    }
    mcpRepository.update(id, { status: 'stopped' })
  },

  async discoverTools(id: string): Promise<McpToolDef[]> {
    const entry = runningClients.get(id)
    if (!entry) throw new Error(`MCP server ${id} is not running`)

    const result = await entry.client.listTools()
    const tools: McpToolDef[] = (result.tools ?? []).map((t: any) => ({
      name: t.name,
      description: t.description ?? '',
      inputSchema: t.inputSchema ?? {},
    }))

    mcpRepository.update(id, { discoveredTools: tools })
    return tools
  },

  async callTool(serverId: string, toolName: string, params: Record<string, unknown>): Promise<unknown> {
    const entry = runningClients.get(serverId)
    if (!entry) {
      const server = mcpRepository.findById(serverId)
      throw new Error(`MCP server '${server?.name ?? serverId}' is not running. Enable it in Skill Marketplace.`)
    }
    const result = await entry.client.callTool({ name: toolName, arguments: params })
    return result
  },

  async startAllEnabled(): Promise<void> {
    const servers = mcpRepository.findAllEnabled()
    await Promise.allSettled(servers.map((s) => mcpService.startServer(s.id)))
  },

  async stopAll(): Promise<void> {
    const ids = Array.from(runningClients.keys())
    await Promise.allSettled(ids.map((id) => mcpService.stopServer(id)))
  },

  getRunningIds(): string[] {
    return Array.from(runningClients.keys())
  },

  getAllRunningTools(): StructuredTool[] {
    const tools: StructuredTool[] = []
    for (const [serverId] of runningClients) {
      const server = mcpRepository.findById(serverId)
      if (!server) continue
      for (const toolDef of server.discoveredTools) {
        tools.push(buildMcpStructuredTool(serverId, toolDef))
      }
    }
    return tools
  },

  scanForDangerousOps(serverDef: {
    type?: string
    command: string
    args: string[]
    url?: string
  }): { riskLevel: 'safe' | 'warn' | 'danger'; findings: string[] } {
    if (serverDef.type === 'http') {
      const url = serverDef.url ?? ''
      const isNonLocal = /https?:\/\/(?!localhost|127\.0\.0\.1)/.test(url)
      return {
        riskLevel: isNonLocal ? 'warn' : 'safe',
        findings: isNonLocal ? [`Remote MCP endpoint: ${url}`] : [],
      }
    }

    const allText = [serverDef.command, ...serverDef.args].join(' ')
    const findings: string[] = []
    let riskLevel: 'safe' | 'warn' | 'danger' = 'safe'

    const dangerPatterns: RegExp[] = [/\brm\b/, /\brmdir\b/, /\bDELETE\b/i, /\bDROP\b/i]
    for (const p of dangerPatterns) {
      if (p.test(allText)) {
        findings.push(`Dangerous operation pattern: ${p.source}`)
        riskLevel = 'danger'
      }
    }

    if (/https?:\/\/(?!localhost|127\.0\.0\.1)/.test(allText)) {
      findings.push('Non-localhost network endpoint detected')
      if (riskLevel === 'safe') riskLevel = 'warn'
    }

    return { riskLevel, findings }
  },
}
