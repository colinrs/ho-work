import { createTransport } from 'nodemailer'
import { settingRepository } from '../setting/setting.repository.js'

// ── Types ─────────────────────────────────────────────────────────

export interface WorkflowNotification {
  workflowId: string
  workflowName: string
  status: 'completed' | 'failed'
  nodeCount?: number
  errorMessage?: string
}

// ── In-memory SSE clients registry ───────────────────────────────

type SSEClient = (data: object) => void

const sseClients = new Set<SSEClient>()

export function registerNotificationClient(send: SSEClient): () => void {
  sseClients.add(send)
  return () => sseClients.delete(send)
}

function broadcastSSE(data: object): void {
  for (const client of sseClients) {
    try { client(data) } catch { /* ignore disconnected client */ }
  }
}

// ── Core notification logic ───────────────────────────────────────

async function getEmailConfig(): Promise<{
  to: string
  host: string
  port: number
  user: string
  pass: string
} | null> {
  try {
    const keys = ['notification_email', 'smtp_host', 'smtp_port', 'smtp_user', 'smtp_pass']
    const values: Record<string, string> = {}
    for (const key of keys) {
      const row = settingRepository.get(key)
      if (row) values[key] = row
    }
    const { notification_email, smtp_host, smtp_port, smtp_user, smtp_pass } = values
    if (!notification_email || !smtp_host || !smtp_user || !smtp_pass) return null
    return {
      to: notification_email,
      host: smtp_host,
      port: parseInt(smtp_port ?? '587', 10),
      user: smtp_user,
      pass: smtp_pass,
    }
  } catch {
    return null
  }
}

async function sendEmail(cfg: NonNullable<Awaited<ReturnType<typeof getEmailConfig>>>, notification: WorkflowNotification): Promise<void> {
  const transporter = createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.port === 465,
    auth: { user: cfg.user, pass: cfg.pass },
  })

  const isCompleted = notification.status === 'completed'
  const subject = isCompleted
    ? `✅ 工作流完成：${notification.workflowName}`
    : `❌ 工作流失败：${notification.workflowName}`

  const html = isCompleted
    ? `<p>工作流 <strong>${notification.workflowName}</strong> 已成功完成。</p>
       <p>完成节点数：${notification.nodeCount ?? '—'}</p>`
    : `<p>工作流 <strong>${notification.workflowName}</strong> 执行失败。</p>
       <p>错误信息：${notification.errorMessage ?? '未知错误'}</p>`

  await transporter.sendMail({
    from: cfg.user,
    to: cfg.to,
    subject,
    html,
  })
}

// ── Public API ────────────────────────────────────────────────────

export const notificationService = {
  async notify(notification: WorkflowNotification): Promise<void> {
    // 1. Push to SSE clients (frontend browser notification)
    broadcastSSE({
      type: 'workflow_notification',
      ...notification,
    })

    // 2. Send email if configured (best-effort)
    const emailCfg = await getEmailConfig()
    if (emailCfg) {
      sendEmail(emailCfg, notification).catch((err) => {
        console.warn('[notification] email send failed:', err.message)
      })
    }
  },
}
