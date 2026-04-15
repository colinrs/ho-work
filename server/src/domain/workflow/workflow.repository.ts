import { randomUUID } from 'crypto'
import { db } from '../../shared/db.js'
import type {
  Workflow,
  WorkflowStatus,
  WorkflowTemplate,
  WorkflowLog,
  WorkflowLogStatus,
} from './workflow.entity.js'

// ── Row mappers ──────────────────────────────────────────────────

const mapWorkflow = (r: any): Workflow => ({
  id: r.id,
  name: r.name,
  graphJson: r.graph_json,
  status: r.status as WorkflowStatus,
  checkpointJson: r.checkpoint_json,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

const mapTemplate = (r: any): WorkflowTemplate => ({
  id: r.id,
  name: r.name,
  description: r.description,
  graphJson: r.graph_json,
  folderId: r.folder_id,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

const mapLog = (r: any): WorkflowLog => ({
  id: r.id,
  workflowId: r.workflow_id,
  nodeId: r.node_id,
  status: r.status as WorkflowLogStatus,
  inputJson: r.input_json,
  outputJson: r.output_json,
  errorMessage: r.error_message,
  startedAt: r.started_at,
  completedAt: r.completed_at,
})

// ── Workflow CRUD ────────────────────────────────────────────────

export const workflowRepository = {
  create(params: { name: string; graphJson: string }): Workflow {
    const id = randomUUID()
    const now = Date.now()
    db.prepare(
      `INSERT INTO workflows (id, name, graph_json, status, checkpoint_json, created_at, updated_at)
       VALUES (?, ?, ?, 'idle', NULL, ?, ?)`
    ).run(id, params.name, params.graphJson, now, now)
    return workflowRepository.findById(id)!
  },

  findById(id: string): Workflow | null {
    const row = db.prepare('SELECT * FROM workflows WHERE id = ?').get(id) as any
    return row ? mapWorkflow(row) : null
  },

  findAll(limit = 50, offset = 0): Workflow[] {
    return (
      db.prepare('SELECT * FROM workflows ORDER BY created_at DESC LIMIT ? OFFSET ?')
        .all(limit, offset) as any[]
    ).map(mapWorkflow)
  },

  findByStatus(status: WorkflowStatus): Workflow[] {
    return (
      db.prepare('SELECT * FROM workflows WHERE status = ? ORDER BY created_at DESC').all(status) as any[]
    ).map(mapWorkflow)
  },

  updateStatus(id: string, status: WorkflowStatus, checkpointJson?: string | null): void {
    const now = Date.now()
    if (checkpointJson !== undefined) {
      db.prepare('UPDATE workflows SET status = ?, checkpoint_json = ?, updated_at = ? WHERE id = ?')
        .run(status, checkpointJson, now, id)
    } else {
      db.prepare('UPDATE workflows SET status = ?, updated_at = ? WHERE id = ?')
        .run(status, now, id)
    }
  },

  delete(id: string): void {
    db.prepare('DELETE FROM workflows WHERE id = ?').run(id)
  },

  /** Mark any workflows stuck in running/paused state as failed (called once on server start). */
  cleanupStale(): number {
    const info = db.prepare(
      `UPDATE workflows SET status = 'failed', updated_at = ? WHERE status IN ('running', 'paused')`
    ).run(Date.now())
    return info.changes
  },

  // ── Logs ──────────────────────────────────────────────────────

  createLog(params: Omit<WorkflowLog, 'id' | 'completedAt'>): WorkflowLog {
    const id = randomUUID()
    db.prepare(
      `INSERT INTO workflow_logs
         (id, workflow_id, node_id, status, input_json, output_json, error_message, started_at, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`
    ).run(
      id,
      params.workflowId,
      params.nodeId,
      params.status,
      params.inputJson,
      params.outputJson,
      params.errorMessage,
      params.startedAt,
    )
    return { id, completedAt: null, ...params }
  },

  updateLog(
    id: string,
    fields: {
      status?: WorkflowLogStatus
      outputJson?: string | null
      errorMessage?: string | null
      completedAt?: number
    },
  ): void {
    const sets: string[] = []
    const params: any[] = []

    if (fields.status !== undefined) { sets.push('status = ?'); params.push(fields.status) }
    if (fields.outputJson !== undefined) { sets.push('output_json = ?'); params.push(fields.outputJson) }
    if (fields.errorMessage !== undefined) { sets.push('error_message = ?'); params.push(fields.errorMessage) }
    if (fields.completedAt !== undefined) { sets.push('completed_at = ?'); params.push(fields.completedAt) }
    if (sets.length === 0) return

    params.push(id)
    db.prepare(`UPDATE workflow_logs SET ${sets.join(', ')} WHERE id = ?`).run(...params)
  },

  findLogsByWorkflowId(workflowId: string): WorkflowLog[] {
    return (
      db.prepare('SELECT * FROM workflow_logs WHERE workflow_id = ? ORDER BY started_at').all(workflowId) as any[]
    ).map(mapLog)
  },

  // ── Templates ─────────────────────────────────────────────────

  createTemplate(params: { name: string; description?: string; graphJson: string; folderId?: string }): WorkflowTemplate {
    const id = randomUUID()
    const now = Date.now()
    db.prepare(
      `INSERT INTO workflow_templates (id, name, description, graph_json, folder_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(id, params.name, params.description ?? null, params.graphJson, params.folderId ?? null, now, now)
    return workflowRepository.findTemplateById(id)!
  },

  findTemplateById(id: string): WorkflowTemplate | null {
    const row = db.prepare('SELECT * FROM workflow_templates WHERE id = ?').get(id) as any
    return row ? mapTemplate(row) : null
  },

  findAllTemplates(): WorkflowTemplate[] {
    return (
      db.prepare('SELECT * FROM workflow_templates ORDER BY created_at DESC').all() as any[]
    ).map(mapTemplate)
  },

  deleteTemplate(id: string): void {
    db.prepare('DELETE FROM workflow_templates WHERE id = ?').run(id)
  },
}
