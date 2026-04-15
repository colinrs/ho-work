import { db } from '../../shared/db.js'

export interface SearchResult {
  sessionId: string
  sessionTitle: string
  messageId: string | null
  messagePreview: string | null
  messageCreatedAt: number | null
  folderName: string | null
  matchType: 'title' | 'message'
}

/** 运行时探测 FTS5 是否可用 */
function isFts5Available(): boolean {
  try {
    db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS _fts5_probe USING fts5(x)")
    db.exec("DROP TABLE IF EXISTS _fts5_probe")
    // 确认 messages_fts 表存在
    const tbl = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='messages_fts'").get()
    return !!tbl
  } catch {
    return false
  }
}

/** FTS5 全文检索 */
function searchFts5(query: string, folderId?: string): SearchResult[] {
  // FTS5 查询：转义特殊字符，使用前缀匹配
  const ftsQuery = query.replace(/['"*]/g, ' ').trim() + '*'

  const sql = `
    SELECT
      s.id          AS sessionId,
      s.title       AS sessionTitle,
      m.id          AS messageId,
      m.content     AS messagePreview,
      m.created_at  AS messageCreatedAt,
      f.name        AS folderName,
      'message'     AS matchType
    FROM messages_fts fts
    JOIN messages m ON m.rowid = fts.rowid
    JOIN sessions s ON s.id = m.session_id
    LEFT JOIN folders f ON f.id = s.folder_id
    WHERE messages_fts MATCH ?
      ${folderId ? 'AND s.folder_id = ?' : ''}
    ORDER BY rank
    LIMIT 50
  `

  const rows = folderId
    ? (db.prepare(sql).all(ftsQuery, folderId) as any[])
    : (db.prepare(sql).all(ftsQuery) as any[])

  // 同时搜索会话标题（LIKE，FTS5 只索引消息内容）
  const titleResults = searchTitles(query, folderId)

  return dedup([...titleResults, ...rows.map(mapRow)])
}

/** LIKE 回退查询 */
function searchLike(query: string, folderId?: string): SearchResult[] {
  const pattern = `%${query}%`

  const msgSql = `
    SELECT
      s.id          AS sessionId,
      s.title       AS sessionTitle,
      m.id          AS messageId,
      m.content     AS messagePreview,
      m.created_at  AS messageCreatedAt,
      f.name        AS folderName,
      'message'     AS matchType
    FROM messages m
    JOIN sessions s ON s.id = m.session_id
    LEFT JOIN folders f ON f.id = s.folder_id
    WHERE m.content LIKE ? COLLATE NOCASE
      ${folderId ? 'AND s.folder_id = ?' : ''}
    ORDER BY m.created_at DESC
    LIMIT 50
  `

  const rows = folderId
    ? (db.prepare(msgSql).all(pattern, folderId) as any[])
    : (db.prepare(msgSql).all(pattern) as any[])

  const titleResults = searchTitles(query, folderId)
  return dedup([...titleResults, ...rows.map(mapRow)])
}

/** 搜索会话标题（两种模式共用） */
function searchTitles(query: string, folderId?: string): SearchResult[] {
  const pattern = `%${query}%`
  const sql = `
    SELECT
      s.id          AS sessionId,
      s.title       AS sessionTitle,
      NULL          AS messageId,
      NULL          AS messagePreview,
      NULL          AS messageCreatedAt,
      f.name        AS folderName,
      'title'       AS matchType
    FROM sessions s
    LEFT JOIN folders f ON f.id = s.folder_id
    WHERE s.title LIKE ? COLLATE NOCASE
      ${folderId ? 'AND s.folder_id = ?' : ''}
    ORDER BY s.updated_at DESC
    LIMIT 20
  `
  const rows = folderId
    ? (db.prepare(sql).all(pattern, folderId) as any[])
    : (db.prepare(sql).all(pattern) as any[])

  return rows.map(mapRow)
}

function mapRow(r: any): SearchResult {
  return {
    sessionId: r.sessionId,
    sessionTitle: r.sessionTitle,
    messageId: r.messageId ?? null,
    messagePreview: r.messagePreview ? r.messagePreview.slice(0, 200) : null,
    messageCreatedAt: r.messageCreatedAt ?? null,
    folderName: r.folderName ?? null,
    matchType: r.matchType as 'title' | 'message',
  }
}

/** 按 sessionId+messageId 去重，保留首次出现 */
function dedup(results: SearchResult[]): SearchResult[] {
  const seen = new Set<string>()
  return results.filter((r) => {
    const key = `${r.sessionId}:${r.messageId ?? ''}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export const searchService = {
  search(query: string, folderId?: string): SearchResult[] | { error: string } {
    if (query.length < 2) return { error: 'query too short' }
    return isFts5Available()
      ? searchFts5(query, folderId)
      : searchLike(query, folderId)
  },
}
