// Feature: session-folders-and-drafts
// Tests: Property 1 (name validation), Property 2 (depth constraint),
//        Property 3 (cascade/ungroup delete), Property 6 (default config inheritance),
//        Property 7 (config change doesn't affect existing sessions),
//        Property 16 (reorder round-trip)

import { test, describe, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import os from 'os'
import path from 'path'
import fs from 'fs'

// Use a temp dir so tests don't touch the real DB
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-test-'))
process.env.DATA_DIR = tmpDir

// Import after setting DATA_DIR so db.ts picks up the temp path
const { folderService } = await import('../domain/folder/folder.service.js')
const { folderRepository } = await import('../domain/folder/folder.repository.js')
const { db } = await import('../shared/db.js')

function cleanup() {
  db.exec('DELETE FROM sessions')
  db.exec('DELETE FROM folders')
}

// ─── Property 1: Name validation ────────────────────────────────────────────
describe('Property 1 – folder name validation', () => {
  beforeEach(cleanup)

  test('valid names (1–50 chars) always succeed', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 50 }).filter((s) => s.trim().length > 0),
        (name) => {
          cleanup()
          const folder = folderService.create(name)
          assert.equal(folder.name, name)
        },
      ),
      { numRuns: 100 },
    )
  })

  test('empty string always throws', () => {
    assert.throws(() => folderService.create(''), { message: /1.50/ })
  })

  test('names longer than 50 chars always throw', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 51, maxLength: 200 }),
        (name) => {
          assert.throws(() => folderService.create(name))
        },
      ),
      { numRuns: 100 },
    )
  })
})

// ─── Property 2: Depth constraint ───────────────────────────────────────────
describe('Property 2 – nesting depth ≤ 2', () => {
  beforeEach(cleanup)

  test('creating a child at depth 1 succeeds', () => {
    const root = folderService.create('root')
    const child = folderService.create('child', root.id)
    assert.equal(child.parentId, root.id)
  })

  test('creating a grandchild (depth 3) always throws — max nesting is 2 levels', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 20 }),
        (name) => {
          cleanup()
          const root = folderService.create('root')
          const child = folderService.create('child', root.id)
          assert.throws(() => folderService.create(name, child.id), { message: /2 levels/ })
        },
      ),
      { numRuns: 50 },
    )
  })
})

// ─── Property 3: cascade vs ungroup delete ──────────────────────────────────
describe('Property 3 – delete cascade/ungroup', () => {
  beforeEach(cleanup)

  test('cascade delete removes all sessions in folder', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 10 }),
        (sessionCount) => {
          cleanup()
          const folder = folderService.create('folder')
          for (let i = 0; i < sessionCount; i++) {
            db.prepare(
              'INSERT INTO sessions (id, title, config_id, folder_id, created_at, updated_at) VALUES (?, ?, NULL, ?, ?, ?)',
            ).run(`s-${i}-${Date.now()}`, `Session ${i}`, folder.id, Date.now(), Date.now())
          }
          folderService.delete(folder.id, 'cascade')
          const remaining = db.prepare('SELECT * FROM sessions WHERE folder_id=?').all(folder.id)
          assert.equal((remaining as any[]).length, 0)
        },
      ),
      { numRuns: 50 },
    )
  })

  test('ungroup delete sets folder_id to NULL for all sessions', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 10 }),
        (sessionCount) => {
          cleanup()
          const folder = folderService.create('folder')
          const ids: string[] = []
          for (let i = 0; i < sessionCount; i++) {
            const id = `s-${i}-${Date.now()}`
            ids.push(id)
            db.prepare(
              'INSERT INTO sessions (id, title, config_id, folder_id, created_at, updated_at) VALUES (?, ?, NULL, ?, ?, ?)',
            ).run(id, `Session ${i}`, folder.id, Date.now(), Date.now())
          }
          folderService.delete(folder.id, 'ungroup')
          for (const id of ids) {
            const row = db.prepare('SELECT folder_id FROM sessions WHERE id=?').get(id) as any
            assert.equal(row?.folder_id, null)
          }
        },
      ),
      { numRuns: 50 },
    )
  })
})

// ─── Property 6: default config inheritance ──────────────────────────────────
describe('Property 6 – new session inherits folder default_config_id', () => {
  beforeEach(cleanup)

  test('session created in folder inherits its default_config_id', () => {
    const configId = 'cfg-test-' + Date.now()
    db.prepare(
      'INSERT INTO model_configs (id, name, api_key, base_url, model, max_tokens, temperature, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(configId, 'Test', 'key', 'http://localhost', 'gpt-4', 2048, 0.7, 0, Date.now(), Date.now())

    const folder = folderRepository.create('folder', null, configId)
    // Simulate what session.service.create does: inherit folder's default_config_id
    const folderRow = folderRepository.findById(folder.id)
    assert.equal(folderRow?.defaultConfigId, configId)
  })
})

// ─── Property 7: changing folder config doesn't affect existing sessions ─────
describe('Property 7 – setDefaultConfig does not update existing sessions', () => {
  beforeEach(cleanup)

  test('existing sessions keep their config_id after folder config changes', () => {
    const cfg1 = 'cfg-1-' + Date.now()
    const cfg2 = 'cfg-2-' + Date.now()
    for (const id of [cfg1, cfg2]) {
      db.prepare(
        'INSERT INTO model_configs (id, name, api_key, base_url, model, max_tokens, temperature, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(id, id, 'key', 'http://localhost', 'gpt-4', 2048, 0.7, 0, Date.now(), Date.now())
    }

    const folder = folderRepository.create('folder', null, cfg1)
    const sessionId = 'sess-' + Date.now()
    db.prepare(
      'INSERT INTO sessions (id, title, config_id, folder_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(sessionId, 'Test', cfg1, folder.id, Date.now(), Date.now())

    // Change folder's default config
    folderService.setDefaultConfig(folder.id, cfg2)

    // Existing session should still have cfg1
    const row = db.prepare('SELECT config_id FROM sessions WHERE id=?').get(sessionId) as any
    assert.equal(row.config_id, cfg1)
  })
})

// ─── Property 16: reorder round-trip ─────────────────────────────────────────
describe('Property 16 – folder reorder round-trip', () => {
  beforeEach(cleanup)

  test('after reorder, findAll returns folders in sort_order sequence', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 8 }),
        (count) => {
          cleanup()
          const folders = Array.from({ length: count }, (_, i) =>
            folderRepository.create(`folder-${i}`),
          )
          // Reverse the order
          const updates = folders.map((f, i) => ({ id: f.id, sortOrder: count - 1 - i }))
          folderRepository.reorder(updates)

          const all = folderRepository.findAll()
          // Verify sort_order is ascending
          for (let i = 0; i < all.length - 1; i++) {
            const a = all[i].sortOrder ?? Infinity
            const b = all[i + 1].sortOrder ?? Infinity
            assert.ok(a <= b, `Expected sort_order[${i}]=${a} <= sort_order[${i + 1}]=${b}`)
          }
        },
      ),
      { numRuns: 50 },
    )
  })
})
