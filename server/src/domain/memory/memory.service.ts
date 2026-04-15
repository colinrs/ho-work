import { memoryRepository } from './memory.repository.js'
import {
  searchMemoryVectors,
  deleteMemoryVector,
  deleteMemoryVectorsBatch,
  isDuplicate,
} from '../../shared/vector-store/memory-store.js'
import { addMemoryVectorWithRetry } from './memory-pipeline.js'
import { db } from '../../shared/db.js'
import type { Memory, MemoryCategory, MemorySearchResult } from './memory.entity.js'

const DEFAULT_MAX_ITEMS = 10_000

function getMaxItems(): number {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = 'max_memory_items'").get() as any
  return row ? parseInt(row.value, 10) || DEFAULT_MAX_ITEMS : DEFAULT_MAX_ITEMS
}

export function isMemoryEnabled(): boolean {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = 'memory_enabled'").get() as any
  return row ? row.value === 'true' : true
}

export const memoryService = {
  /**
   * Store a new memory.
   * - Skips if memory is disabled.
   * - Checks for semantic duplicates (similarity >= 0.95) before storing.
   * - Triggers eviction if capacity is exceeded.
   */
  async store(
    content: string,
    category: MemoryCategory,
    sourceSessionId?: string,
  ): Promise<Memory | null> {
    if (!isMemoryEnabled()) return null
    if (!content.trim()) return null

    // Semantic dedup check
    const duplicate = await isDuplicate(content, 0.95)
    if (duplicate) {
      console.log('[memoryService] skipping duplicate memory')
      return null
    }

    // Write to SQLite first (gets ID)
    const record = memoryRepository.create({
      content,
      category,
      sourceSessionId: sourceSessionId ?? null,
    })

    // Write vector (fire-and-forget, don't block caller on failure)
    addMemoryVectorWithRetry(record.id, content, category).catch(() => {})

    // Enforce capacity limit asynchronously
    setImmediate(() => memoryService.evict().catch(() => {}))

    return record
  },

  /**
   * Retrieve top-k semantically relevant memories.
   * Falls back to recent memories if vector search fails or takes too long.
   */
  async retrieve(query: string, topK = 3): Promise<MemorySearchResult[]> {
    if (!isMemoryEnabled()) return []

    try {
      const vectorResults = await Promise.race([
        searchMemoryVectors(query, topK),
        new Promise<null>(resolve => setTimeout(() => resolve(null), 500)),
      ])

      if (!vectorResults) {
        // Timeout fallback: return most recent memories
        return memoryRepository.findAll({ limit: topK }).map(m => ({ ...m, score: 0 }))
      }

      // Enrich with full SQLite records (for category, dates, etc.)
      const enriched: MemorySearchResult[] = []
      const ids: string[] = []

      for (const v of vectorResults) {
        if (!v.id) continue
        const record = memoryRepository.findById(v.id)
        if (record) {
          enriched.push({ ...record, score: v.score })
          ids.push(v.id)
        }
      }

      // Update last_accessed_at
      if (ids.length > 0) {
        memoryRepository.touchAccessTime(ids)
      }

      return enriched
    } catch (err) {
      console.warn('[memoryService] retrieve failed, using fallback:', err)
      return memoryRepository.findAll({ limit: topK }).map(m => ({ ...m, score: 0 }))
    }
  },

  /** List memories with optional filters (for management UI). */
  list(opts: {
    category?: MemoryCategory
    limit?: number
    offset?: number
    search?: string
  } = {}): { items: Memory[]; total: number } {
    return {
      items: memoryRepository.findAll(opts),
      total: memoryRepository.count(opts.category),
    }
  },

  /** Delete a single memory from both SQLite and vector store. */
  async delete(id: string): Promise<boolean> {
    const record = memoryRepository.findById(id)
    if (!record) return false

    memoryRepository.delete(id)
    await deleteMemoryVector(id).catch(() => {})
    return true
  },

  /** Purge memories by date or category. Returns count deleted. */
  async purge(opts: { before?: number; category?: MemoryCategory }): Promise<number> {
    // First find IDs to delete from vector store
    const toDelete = memoryRepository.findAll({
      category: opts.category,
      limit: 10_000,
    }).filter(m => !opts.before || m.createdAt < opts.before)

    const ids = toDelete.map(m => m.id)
    const count = memoryRepository.purge(opts)

    if (ids.length > 0) {
      await deleteMemoryVectorsBatch(ids).catch(() => {})
    }

    return count
  },

  /** Evict oldest memories when count exceeds max_memory_items. */
  async evict(): Promise<number> {
    const max = getMaxItems()
    const evictedIds = memoryRepository.evictOldest(max)

    if (evictedIds.length > 0) {
      console.log(`[memoryService] evicted ${evictedIds.length} memories (limit: ${max})`)
      await deleteMemoryVectorsBatch(evictedIds).catch(() => {})
    }

    return evictedIds.length
  },

  getStats(): { total: number; byCategory: Record<MemoryCategory, number>; maxItems: number } {
    const categories: MemoryCategory[] = ['preference', 'fact', 'habit', 'task_pattern']
    const byCategory = {} as Record<MemoryCategory, number>
    for (const cat of categories) {
      byCategory[cat] = memoryRepository.count(cat)
    }
    return {
      total: memoryRepository.count(),
      byCategory,
      maxItems: getMaxItems(),
    }
  },
}
