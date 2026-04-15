import { randomUUID } from 'crypto'
import { db } from '../../shared/db.js'
import type { KnowledgeDoc, KnowledgeDocStatus } from './knowledge.entity.js'

const mapRow = (r: any): KnowledgeDoc => ({
  id: r.id,
  filename: r.filename,
  filePath: r.file_path,
  fileSize: r.file_size,
  chunkCount: r.chunk_count,
  status: r.status as KnowledgeDocStatus,
  embeddingModel: r.embedding_model,
  errorMessage: r.error_message ?? null,
  lastUsedAt: r.last_used_at ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

export const knowledgeRepository = {
  findAll(): KnowledgeDoc[] {
    return (db.prepare(
      "SELECT * FROM knowledge_docs WHERE status != 'deleted' ORDER BY created_at DESC"
    ).all() as any[]).map(mapRow)
  },

  findById(id: string): KnowledgeDoc | null {
    const row = db.prepare('SELECT * FROM knowledge_docs WHERE id=?').get(id) as any
    return row ? mapRow(row) : null
  },

  create(doc: Omit<KnowledgeDoc, 'id' | 'updatedAt'>): KnowledgeDoc {
    const id = randomUUID()
    const now = Date.now()
    db.prepare(`
      INSERT INTO knowledge_docs
        (id, filename, file_path, file_size, chunk_count, status, embedding_model, error_message, last_used_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      doc.filename,
      doc.filePath,
      doc.fileSize,
      doc.chunkCount,
      doc.status,
      doc.embeddingModel,
      doc.errorMessage,
      doc.lastUsedAt,
      doc.createdAt,
      now,
    )
    return { ...doc, id, updatedAt: now }
  },

  updateStatus(
    id: string,
    status: KnowledgeDocStatus,
    extra?: { chunkCount?: number; errorMessage?: string | null },
  ): void {
    const now = Date.now()
    db.prepare(`
      UPDATE knowledge_docs
      SET status=?, chunk_count=COALESCE(?, chunk_count), error_message=?, updated_at=?
      WHERE id=?
    `).run(
      status,
      extra?.chunkCount ?? null,
      extra?.errorMessage ?? null,
      now,
      id,
    )
  },

  updateLastUsed(id: string): void {
    db.prepare('UPDATE knowledge_docs SET last_used_at=? WHERE id=?').run(Date.now(), id)
  },

  delete(id: string): void {
    db.prepare('DELETE FROM knowledge_docs WHERE id=?').run(id)
  },
}
