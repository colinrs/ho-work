import { db } from '../../shared/db.js'

export const settingRepository = {
  get(key: string): string | null {
    const row: any = db.prepare('SELECT value FROM app_settings WHERE key=?').get(key)
    return row?.value ?? null
  },

  set(key: string, value: string): void {
    db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)').run(key, value)
  },

  getMany(keys: string[]): Record<string, string | null> {
    if (keys.length === 0) return {}
    const placeholders = keys.map(() => '?').join(',')
    const rows: { key: string; value: string }[] = db
      .prepare(`SELECT key, value FROM app_settings WHERE key IN (${placeholders})`)
      .all(...keys) as { key: string; value: string }[]
    const result: Record<string, string | null> = {}
    for (const k of keys) result[k] = null
    for (const row of rows) result[row.key] = row.value
    return result
  },
}
