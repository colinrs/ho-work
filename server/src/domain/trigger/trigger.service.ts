import * as nodeCron from 'node-cron'
import chokidar, { type FSWatcher } from 'chokidar'
import { ChatOpenAI } from '@langchain/openai'
import { HumanMessage, SystemMessage } from '@langchain/core/messages'
import { z } from 'zod'
import { triggerRepository } from './trigger.repository.js'
import { workflowRepository } from '../workflow/workflow.repository.js'
import { workflowEngine } from '../workflow/workflow.engine.js'
import { configRepository } from '../config/config.repository.js'
import type { Trigger, CronConfig, FileEventConfig } from './trigger.entity.js'

// ── In-memory state ──────────────────────────────────────────────

const activeCronJobs = new Map<string, nodeCron.ScheduledTask>()
const activeWatchers = new Map<string, FSWatcher>()

/** Per-trigger cooldown lock: prevent re-trigger within 60s */
const cooldowns = new Map<string, number>()
const COOLDOWN_MS = 60_000

// ── NL → Cron parsing ────────────────────────────────────────────

const cronSchema = z.object({
  expression: z.string().describe('标准 cron 表达式，5个字段（分 时 日 月 周）'),
  description: z.string().describe('该 cron 表达式的中文描述'),
})

async function parseCronFromNL(input: string): Promise<{ expression: string; description: string }> {
  const configs = configRepository.findAll()
  const cfg = configs.find(c => c.isDefault) ?? configs[0]
  if (!cfg) throw new Error('没有可用的模型配置')

  const llm = new ChatOpenAI({
    openAIApiKey: cfg.apiKey,
    configuration: { baseURL: cfg.baseUrl },
    modelName: cfg.model,
    maxTokens: 200,
    temperature: 0,
  })

  const parser = llm.withStructuredOutput(cronSchema)
  const result = await parser.invoke([
    new SystemMessage(
      '将用户描述的定时周期转换为标准 cron 表达式（5字段格式：分 时 日 月 周）。' +
      '例如："每周一上午9点" → "0 9 * * 1"，"每天下午3点" → "0 15 * * *"'
    ),
    new HumanMessage(input),
  ])

  return result
}

// ── Trigger execution ────────────────────────────────────────────

async function fireTrigger(trigger: Trigger): Promise<void> {
  // Cooldown check
  const lastFired = cooldowns.get(trigger.id) ?? 0
  if (Date.now() - lastFired < COOLDOWN_MS) {
    console.log(`[trigger] ${trigger.id} on cooldown, skipping`)
    return
  }
  cooldowns.set(trigger.id, Date.now())

  console.log(`[trigger] firing trigger "${trigger.name}" (${trigger.id})`)

  if (!trigger.workflowTemplateId) {
    console.warn(`[trigger] ${trigger.id} has no workflowTemplateId, skipping`)
    return
  }

  const template = workflowRepository.findTemplateById(trigger.workflowTemplateId)
  if (!template) {
    console.warn(`[trigger] template ${trigger.workflowTemplateId} not found`)
    return
  }

  // Create a new workflow instance from the template
  const workflow = workflowRepository.create({
    name: `${template.name} [触发器: ${trigger.name}]`,
    graphJson: template.graphJson,
  })

  workflowEngine.run(workflow.id)
}

function computeNextRunAt(cronExpression: string): number | null {
  try {
    // Calculate approximate next run by checking the next minute boundary
    // node-cron doesn't expose next-run calculation, so we approximate
    const now = new Date()
    const parts = cronExpression.split(' ')
    if (parts.length < 5) return null

    // Simple approximation: add 1 minute for frequent schedules, otherwise 1 hour
    const minutePart = parts[0]
    if (minutePart === '*') {
      return now.getTime() + 60_000 // every minute
    }
    return now.getTime() + 3600_000 // rough estimate
  } catch {
    return null
  }
}

// ── TriggerService ───────────────────────────────────────────────

export const triggerService = {
  parseCronFromNL,

  /** Start a single trigger */
  start(trigger: Trigger): void {
    this.stop(trigger.id)

    if (!trigger.enabled) return

    if (trigger.type === 'cron') {
      const config = trigger.config as CronConfig
      if (!nodeCron.validate(config.expression)) {
        console.error(`[trigger] invalid cron expression: ${config.expression}`)
        return
      }

      const job = nodeCron.schedule(
        config.expression,
        async () => {
          await fireTrigger(trigger)
          const nextAt = computeNextRunAt(config.expression)
          triggerRepository.recordRun(trigger.id, nextAt)
        },
        { timezone: config.timezone },
      )

      activeCronJobs.set(trigger.id, job)

      // Update next_run_at
      const nextAt = computeNextRunAt(config.expression)
      triggerRepository.recordRun(trigger.id, nextAt)

      console.log(`[trigger] cron started: "${trigger.name}" (${config.expression})`)
    } else if (trigger.type === 'file_event') {
      const config = trigger.config as FileEventConfig
      const debounceMs = config.debounce ?? 2000

      const watcher = chokidar.watch(config.watchPath, {
        persistent: true,
        ignoreInitial: true,
        awaitWriteFinish: { stabilityThreshold: debounceMs, pollInterval: 200 },
      })

      const handler = (filePath: string) => {
        // Apply glob pattern filter if specified
        if (config.pattern) {
          const { minimatch } = require('minimatch')
          if (!minimatch(filePath, config.pattern)) return
        }

        fireTrigger(trigger).then(() => {
          triggerRepository.recordRun(trigger.id, null)
        }).catch(err => {
          console.error(`[trigger] file event handler failed:`, err)
        })
      }

      if (config.events.includes('add')) watcher.on('add', handler)
      if (config.events.includes('change')) watcher.on('change', handler)
      if (config.events.includes('unlink')) watcher.on('unlink', handler)

      activeWatchers.set(trigger.id, watcher)
      console.log(`[trigger] file watcher started: "${trigger.name}" (${config.watchPath})`)
    }
  },

  /** Stop a single trigger */
  stop(triggerId: string): void {
    const cronJob = activeCronJobs.get(triggerId)
    if (cronJob) {
      cronJob.stop()
      activeCronJobs.delete(triggerId)
    }

    const watcher = activeWatchers.get(triggerId)
    if (watcher) {
      watcher.close().catch(() => {})
      activeWatchers.delete(triggerId)
    }
  },

  /** Start all enabled triggers (called on server startup) */
  startAll(): void {
    const triggers = triggerRepository.findEnabled()
    for (const trigger of triggers) {
      this.start(trigger)
    }
    console.log(`[trigger] started ${triggers.length} trigger(s)`)
  },

  /** Immediately fire a trigger (for testing) */
  async test(triggerId: string): Promise<void> {
    const trigger = triggerRepository.findById(triggerId)
    if (!trigger) throw new Error('触发器不存在')
    cooldowns.delete(triggerId) // bypass cooldown for test
    await fireTrigger(trigger)
  },

  /** Get triggers that fired during downtime */
  getMissedTriggers(): Trigger[] {
    return triggerRepository.findMissed()
  },

  isActive(triggerId: string): boolean {
    return activeCronJobs.has(triggerId) || activeWatchers.has(triggerId)
  },
}
