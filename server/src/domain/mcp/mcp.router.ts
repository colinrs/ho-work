import { Router } from 'express'
import fs from 'fs'
import { mcpRepository } from './mcp.repository.js'
import { mcpService } from './mcp.service.js'

export const mcpRouter = Router()

// GET /api/mcp
mcpRouter.get('/', (_req, res) => {
  res.json({ items: mcpRepository.findAll() })
})

// POST /api/mcp/import — fixed path registered before /:id
mcpRouter.post('/import', async (req, res) => {
  const { filePath } = req.body as { filePath: string }
  if (!filePath) return res.status(400).json({ error: 'filePath 为必填项' })

  let raw: string
  try {
    raw = fs.readFileSync(filePath, 'utf8')
  } catch {
    return res.status(400).json({ error: `无法读取文件: ${filePath}` })
  }

  let def: any
  try {
    def = JSON.parse(raw)
  } catch {
    return res.status(400).json({ error: '无效的 .mcp 文件格式' })
  }

  const serverType = def.type ?? 'stdio'
  if (!def.name) return res.status(400).json({ error: '.mcp 文件缺少 name 字段' })
  if (serverType === 'stdio' && !def.command) return res.status(400).json({ error: 'stdio 类型 .mcp 文件缺少 command 字段' })
  if (serverType === 'http' && !def.url) return res.status(400).json({ error: 'http 类型 .mcp 文件缺少 url 字段' })

  const scan = mcpService.scanForDangerousOps({
    type: serverType,
    command: def.command ?? '',
    args: def.args ?? [],
    url: def.url ?? '',
  })
  const server = mcpRepository.create({
    name: def.name,
    type: serverType,
    command: def.command ?? '',
    args: def.args ?? [],
    env: def.env ?? {},
    url: def.url ?? '',
    headers: def.headers ?? {},
    enabled: false,
    status: 'stopped',
    errorMsg: null,
    discoveredTools: [],
  })

  res.status(201).json({ server, scan })
})

// POST /api/mcp
mcpRouter.post('/', (req, res) => {
  const { name, type, command, args, env, url, headers } = req.body as {
    name: string
    type?: 'stdio' | 'http'
    command?: string
    args?: string[]
    env?: Record<string, string>
    url?: string
    headers?: Record<string, string>
  }
  if (!name) return res.status(400).json({ error: 'name 为必填项' })

  const serverType = type ?? 'stdio'
  if (serverType === 'stdio' && !command) return res.status(400).json({ error: 'stdio 类型必须提供 command' })
  if (serverType === 'http' && !url) return res.status(400).json({ error: 'http 类型必须提供 url' })

  const scan = mcpService.scanForDangerousOps({
    type: serverType,
    command: command ?? '',
    args: args ?? [],
    url: url ?? '',
  })
  const server = mcpRepository.create({
    name,
    type: serverType,
    command: command ?? '',
    args: args ?? [],
    env: env ?? {},
    url: url ?? '',
    headers: headers ?? {},
    enabled: false,
    status: 'stopped',
    errorMsg: null,
    discoveredTools: [],
  })
  res.status(201).json({ server, scan })
})

// PATCH /api/mcp/:id
mcpRouter.patch('/:id', async (req, res) => {
  const { name, type, command, args, env, url, headers, enabled } = req.body as {
    name?: string
    type?: 'stdio' | 'http'
    command?: string
    args?: string[]
    env?: Record<string, string>
    url?: string
    headers?: Record<string, string>
    enabled?: boolean
  }
  const server = mcpRepository.findById(req.params.id)
  if (!server) return res.status(404).json({ error: 'MCP 服务器不存在' })

  // Step 1: apply all field updates first
  const updateFields: Parameters<typeof mcpRepository.update>[1] = {}
  if (name !== undefined)    updateFields.name = name
  if (type !== undefined)    updateFields.type = type
  if (command !== undefined) updateFields.command = command
  if (args !== undefined)    updateFields.args = args
  if (env !== undefined)     updateFields.env = env
  if (url !== undefined)     updateFields.url = url
  if (headers !== undefined) updateFields.headers = headers
  if (enabled !== undefined) updateFields.enabled = enabled

  const updated = mcpRepository.update(req.params.id, updateFields)

  // Step 2: start/stop after config is committed
  if (enabled !== undefined && enabled !== server.enabled) {
    if (enabled) {
      mcpService.startServer(req.params.id).catch(() => {})
    } else {
      await mcpService.stopServer(req.params.id)
    }
  }

  // Re-scan if command or url changed
  let scan: ReturnType<typeof mcpService.scanForDangerousOps> | undefined
  if (command !== undefined || url !== undefined) {
    const srv = updated ?? server
    scan = mcpService.scanForDangerousOps({
      type: srv.type,
      command: srv.command,
      args: srv.args,
      url: srv.url,
    })
  }

  res.json(scan ? { ...updated, scan } : updated)
})

// DELETE /api/mcp/:id
mcpRouter.delete('/:id', async (req, res) => {
  const server = mcpRepository.findById(req.params.id)
  if (!server) return res.status(404).json({ error: 'MCP 服务器不存在' })
  await mcpService.stopServer(req.params.id)
  mcpRepository.delete(req.params.id)
  res.json({ success: true })
})

// POST /api/mcp/:id/start — fixed paths registered before /:id to avoid Express shadowing
mcpRouter.post('/:id/start', async (req, res) => {
  try {
    await mcpService.startServer(req.params.id)
    res.json(mcpRepository.findById(req.params.id))
  } catch (err: any) {
    res.status(500).json({ error: err.message })
  }
})

// POST /api/mcp/:id/stop
mcpRouter.post('/:id/stop', async (req, res) => {
  await mcpService.stopServer(req.params.id)
  res.json(mcpRepository.findById(req.params.id))
})
