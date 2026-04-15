// 'deleted' reserved for future soft-delete / audit trail
export type KnowledgeDocStatus = 'pending' | 'indexing' | 'indexed' | 'failed' | 'deleted'

export interface KnowledgeDoc {
  id: string
  filename: string
  filePath: string
  fileSize: number
  chunkCount: number
  status: KnowledgeDocStatus
  embeddingModel: string
  errorMessage: string | null
  lastUsedAt: number | null
  createdAt: number
  updatedAt: number
}
