export type WorkflowStatus = 'idle' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled'
export type WorkflowNodeType = 'start' | 'action' | 'decision' | 'end'
export type WorkflowLogStatus = 'running' | 'completed' | 'failed' | 'skipped'

export interface WorkflowNode {
  id: string
  type: WorkflowNodeType
  label: string
  data: {
    agentType?: string       // which specialist agent handles this node
    tool?: string            // specific tool name (optional)
    params?: Record<string, unknown>
    condition?: string       // for decision nodes
    timeout?: number         // ms, default 30000
    retryCount?: number      // default 2
  }
}

export interface WorkflowEdge {
  id: string
  source: string
  target: string
  label?: string             // branch label for decision nodes
}

export interface WorkflowGraph {
  nodes: WorkflowNode[]
  edges: WorkflowEdge[]
}

export interface WorkflowCheckpoint {
  completedNodes: string[]
  failedNodes: string[]
  skippedNodes: string[]
  nodeResults: Record<string, unknown>
}

export interface Workflow {
  id: string
  name: string
  graphJson: string
  status: WorkflowStatus
  checkpointJson: string | null
  createdAt: number
  updatedAt: number
}

export interface WorkflowTemplate {
  id: string
  name: string
  description: string | null
  graphJson: string
  folderId: string | null
  createdAt: number
  updatedAt: number
}

export interface WorkflowLog {
  id: string
  workflowId: string
  nodeId: string
  status: WorkflowLogStatus
  inputJson: string | null
  outputJson: string | null
  errorMessage: string | null
  startedAt: number
  completedAt: number | null
}

export type WorkflowControlAction = 'run' | 'pause' | 'resume' | 'cancel' | 'skip' | 'retry'
