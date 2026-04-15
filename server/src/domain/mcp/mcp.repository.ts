import { randomUUID } from 'crypto'
import { db } from '../../shared/db.js'
import type { McpServer, McpStatus, McpTransportType } from './mcp.entity.js'

const mapRow = (r: any): McpServer => ({
  id: r.id,
  name: r.name,
  type: (r.type ?? 'stdio') as McpTransportType,
  command: r.command,
  args: JSON.parse(r.args ?? '[]'),
  env: JSON.parse(r.env ?? '{}'),
  url: r.url ?? '',
  headers: JSON.parse(r.headers ?? '{}'),
  enabled: r.enabled === 1,
  status: r.status as McpStatus,
  errorMsg: r.error_msg ?? null,
  discoveredTools: JSON.parse(r.discovered_tools ?? '[]'),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

export const mcpRepository = {
  findAll(): McpServer[] {
    return (db.prepare('SELECT * FROM mcp_servers ORDER BY created_at ASC').all() as any[]).map(mapRow)
  },

  findById(id: string): McpServer | null {
    const row = db.prepare('SELECT * FROM mcp_servers WHERE id = ?').get(id) as any
    return row ? mapRow(row) : null
  },

  findAllEnabled(): McpServer[] {
    return (db.prepare('SELECT * FROM mcp_servers WHERE enabled = 1').all() as any[]).map(mapRow)
  },

  create(params: Omit<McpServer, 'id' | 'createdAt' | 'updatedAt' | 'type' | 'url' | 'headers'> & {
    type?: McpTransportType
    url?: string
    headers?: Record<string, string>
  }): McpServer {
    const id = randomUUID()
    const now = Date.now()
    db.prepare(
      `INSERT INTO mcp_servers
         (id, name, type, command, args, env, url, headers, enabled, status, error_msg, discovered_tools, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      params.name,
      params.type ?? 'stdio',
      params.command,
      JSON.stringify(params.args),
      JSON.stringify(params.env),
      params.url ?? '',
      JSON.stringify(params.headers ?? {}),
      params.enabled ? 1 : 0,
      params.status,
      params.errorMsg,
      JSON.stringify(params.discoveredTools),
      now,
      now,
    )
    return mcpRepository.findById(id)!
  },

  update(
    id: string,
    params: Partial<Pick<McpServer, 'name' | 'type' | 'command' | 'args' | 'env' | 'url' | 'headers' | 'enabled' | 'status' | 'errorMsg' | 'discoveredTools'>>,
  ): McpServer | null {
    const now = Date.now()
    const sets: string[] = ['updated_at = ?']
    const values: any[] = [now]

    if (params.name !== undefined)            { sets.push('name = ?');            values.push(params.name) }
    if (params.type !== undefined)            { sets.push('type = ?');            values.push(params.type) }
    if (params.command !== undefined)         { sets.push('command = ?');         values.push(params.command) }
    if (params.args !== undefined)            { sets.push('args = ?');            values.push(JSON.stringify(params.args)) }
    if (params.env !== undefined)             { sets.push('env = ?');             values.push(JSON.stringify(params.env)) }
    if (params.url !== undefined)             { sets.push('url = ?');             values.push(params.url) }
    if (params.headers !== undefined)         { sets.push('headers = ?');         values.push(JSON.stringify(params.headers)) }
    if (params.enabled !== undefined)         { sets.push('enabled = ?');         values.push(params.enabled ? 1 : 0) }
    if (params.status !== undefined)          { sets.push('status = ?');          values.push(params.status) }
    if (params.errorMsg !== undefined)        { sets.push('error_msg = ?');       values.push(params.errorMsg) }
    if (params.discoveredTools !== undefined) { sets.push('discovered_tools = ?');values.push(JSON.stringify(params.discoveredTools)) }

    values.push(id)
    db.prepare(`UPDATE mcp_servers SET ${sets.join(', ')} WHERE id = ?`).run(...values)
    return mcpRepository.findById(id)
  },

  delete(id: string): boolean {
    const result = db.prepare('DELETE FROM mcp_servers WHERE id = ?').run(id)
    return result.changes > 0
  },
}
