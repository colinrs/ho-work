export type McpStatus = 'stopped' | 'starting' | 'running' | 'error'
export type McpTransportType = 'stdio' | 'http'

export interface McpServer {
  id: string
  name: string
  type: McpTransportType
  // stdio-specific
  command: string
  args: string[]
  env: Record<string, string>
  // http-specific
  url: string
  headers: Record<string, string>
  // shared
  enabled: boolean
  status: McpStatus
  errorMsg: string | null
  discoveredTools: McpToolDef[]
  createdAt: number
  updatedAt: number
}

export interface McpToolDef {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}
