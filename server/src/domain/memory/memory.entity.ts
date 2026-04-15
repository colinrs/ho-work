export type MemoryCategory = 'preference' | 'fact' | 'habit' | 'task_pattern'

export interface Memory {
  id: string
  content: string
  category: MemoryCategory
  sourceSessionId: string | null
  createdAt: number
  lastAccessedAt: number
  vectorStatus: 'ok' | 'pending'
}

export interface MemorySearchResult extends Memory {
  score: number
}
