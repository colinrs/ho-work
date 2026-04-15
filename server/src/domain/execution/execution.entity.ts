export type ExecutionStatus = 'pending' | 'confirmed' | 'running' | 'success' | 'failed' | 'aborted'

export interface ToolExecution {
  id: string
  sessionId: string
  toolName: string
  parametersJson: string
  resultStatus: ExecutionStatus
  errorMessage: string | null
  durationMs: number | null
  createdAt: number
}
