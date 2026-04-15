import { randomUUID } from 'crypto'
import { db } from '../../shared/db.js'
import type { ToolExecution, ExecutionStatus } from './execution.entity.js'

const mapRow = (r: any): ToolExecution => ({
  id: r.id,
  sessionId: r.session_id,
  toolName: r.tool_name,
  parametersJson: r.parameters_json,
  resultStatus: r.result_status as ExecutionStatus,
  errorMessage: r.error_message,
  durationMs: r.duration_ms,
  createdAt: r.created_at,
})

export const executionRepository = {
  create(exec: Omit<ToolExecution, 'id' | 'createdAt'>): ToolExecution {
    const id = randomUUID()
    const createdAt = Date.now()
    db.prepare(
      `INSERT INTO tool_executions (id, session_id, tool_name, parameters_json, result_status, error_message, duration_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, exec.sessionId, exec.toolName, exec.parametersJson, exec.resultStatus, exec.errorMessage, exec.durationMs, createdAt)
    return { id, createdAt, ...exec }
  },

  updateStatus(id: string, status: ExecutionStatus, fields?: { errorMessage?: string; durationMs?: number }): void {
    const sets = ['result_status = ?']
    const params: any[] = [status]

    if (fields?.errorMessage !== undefined) {
      sets.push('error_message = ?')
      params.push(fields.errorMessage)
    }
    if (fields?.durationMs !== undefined) {
      sets.push('duration_ms = ?')
      params.push(fields.durationMs)
    }

    params.push(id)
    db.prepare(`UPDATE tool_executions SET ${sets.join(', ')} WHERE id = ?`).run(...params)
  },

  findBySessionId(sessionId: string): ToolExecution[] {
    return (db.prepare('SELECT * FROM tool_executions WHERE session_id = ? ORDER BY created_at').all(sessionId) as any[]).map(mapRow)
  },

  deleteBySessionId(sessionId: string): void {
    db.prepare('DELETE FROM tool_executions WHERE session_id = ?').run(sessionId)
  },
  findById(id: string): ToolExecution | null {
    const row = db.prepare('SELECT * FROM tool_executions WHERE id = ?').get(id) as any
    return row ? mapRow(row) : null
  },

  /** Mark any records stuck in running/pending state as aborted (called once on server start). */
  cleanupStale(): number {
    const info = db.prepare(
      `UPDATE tool_executions SET result_status = 'aborted', error_message = 'Server restarted'
       WHERE result_status IN ('running', 'pending')`
    ).run()
    return info.changes
  },
}
