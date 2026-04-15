import express from 'express'
import cors from 'cors'
import { sessionsRouter } from './domain/session/session.router.js'
import { messagesRouter } from './domain/message/message.router.js'
import { configsRouter } from './domain/config/config.router.js'
import { chatRouter } from './domain/chat/chat.router.js'
import { settingsRouter } from './domain/setting/setting.router.js'
import { dataRouter } from './domain/data/data.router.js'
import { knowledgeRouter } from './domain/knowledge/knowledge.router.js'
import { knowledgeService } from './domain/knowledge/knowledge.service.js'
import { webSearchService } from './domain/web-search/web-search.service.js'
import { foldersRouter } from './domain/folder/folder.router.js'
import { draftsRouter } from './domain/draft/draft.router.js'
import { searchRouter } from './domain/search/search.router.js'
import { toolRouter } from './domain/tool/tool.router.js'
import { toolService } from './domain/tool/tool.service.js'
import { executionRouter } from './domain/execution/execution.router.js'
import { sandboxRouter } from './domain/sandbox/sandbox.router.js'
import { subscriptionRouter } from './domain/subscription/subscription.router.js'
import { memoriesRouter } from './domain/memory/memory.router.js'
import { workflowsRouter } from './domain/workflow/workflow.router.js'
import { workflowEngine } from './domain/workflow/workflow.engine.js'
import { agentsRouter } from './domain/agent/agent.router.js'
import { triggersRouter } from './domain/trigger/trigger.router.js'
import { triggerService } from './domain/trigger/trigger.service.js'
import { mcpRouter } from './domain/mcp/mcp.router.js'
import { mcpService } from './domain/mcp/mcp.service.js'
import { skillsRouter } from './domain/skill/skill.router.js'
import { skillService } from './domain/skill/skill.service.js'
import { executionService } from './domain/execution/execution.service.js'
import { systemPromptRouter } from './domain/system-prompt/system-prompt.router.js'
import { memoryRepository } from './domain/memory/memory.repository.js'
import { addMemoryVectorWithRetry } from './domain/memory/memory-pipeline.js'

const app = express()
const PORT = Number(process.env.PORT ?? 3001)

app.use(cors({ origin: ['tauri://localhost', 'http://tauri.localhost', 'http://localhost:1420'] }))
app.use(express.json({ limit: '20mb' }))

app.use('/api/sessions', sessionsRouter)
app.use('/api/messages', messagesRouter)
app.use('/api/configs', configsRouter)
app.use('/api/chat', chatRouter)
app.use('/api/settings', settingsRouter)
app.use('/api/data', dataRouter)
app.use('/api/knowledge', knowledgeRouter)
app.use('/api/folders', foldersRouter)
app.use('/api/drafts', draftsRouter)
app.use('/api/search', searchRouter)
app.use('/api/tools', toolRouter)
app.use('/api/executions', executionRouter)
app.use('/api/sandbox', sandboxRouter)
app.use('/api/subscription', subscriptionRouter)
app.use('/api/memories', memoriesRouter)
app.use('/api/workflows', workflowsRouter)
app.use('/api/agents', agentsRouter)
app.use('/api/triggers', triggersRouter)
app.use('/api/mcp', mcpRouter)
app.use('/api/skills', skillsRouter)
app.use('/api/system-prompt', systemPromptRouter)

app.get('/health', (_req, res) => res.json({ ok: true }))

async function syncPendingMemoryVectors(): Promise<void> {
  try {
    const pending = memoryRepository.findPendingVectorSync()
    if (pending.length === 0) return
    console.log(`[memory] re-syncing ${pending.length} pending vector(s)`)
    for (const m of pending) {
      await addMemoryVectorWithRetry(m.id, m.content, m.category, 1).catch(() => {})
    }
  } catch (err) {
    console.warn('[memory] syncPendingMemoryVectors failed:', err)
  }
}

app.listen(PORT, '127.0.0.1', () => {
  console.log(`AI Agent server running on http://127.0.0.1:${PORT}`)
  // Clean up execution records left running/pending from a previous server process
  executionService.cleanupStaleRecords()
  // Clean up workflow records left running/paused from a previous server process
  workflowEngine.cleanupStaleWorkflows()
  // Clean up orphan vectors left by previous delete bugs
  knowledgeService.purgeOrphanVectors()
  // Seed builtin tools into the registry
  toolService.seedBuiltinTools()
  // Prune any stale search cache entries from previous runs
  webSearchService.purgeExpiredCache()
  // Start all enabled triggers (cron + file watchers)
  triggerService.startAll()
  // Start all enabled MCP servers
  mcpService.startAllEnabled()
  // Seed builtin Skills on first run
  skillService.seedBuiltins()
  // Re-index memories whose vector sync failed during the previous run
  syncPendingMemoryVectors()
})

process.on('SIGINT', async () => {
  await mcpService.stopAll()
  process.exit(0)
})
process.on('SIGTERM', async () => {
  await mcpService.stopAll()
  process.exit(0)
})
