// Feature: session-folders-and-drafts
// Tests: Property 5 (session move updates folder_id),
//        Property 10 (migration preserves existing data),
//        Property 11 (ON DELETE SET NULL when folder deleted)

import { test, describe, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import os from 'os'
import path from 'path'
import fs from 'fs'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-session-test-'))
process.env.DATA_DIR = tmpDir

const { sessionRepository } = await import('../domain/session/session.repository.js')
const { folderRepository } = await import('../domain/folder/folder.repository.js')
const { folderService } = await import('../domain/folder/folder.service.js')
const { db } = await import('../shared/db.js')

function cleanup() {
  db.exec('DELETE FROM sessions')
  db.exec('DELETE FROM folders')
}

// ─── Property 5: session move updates folder_id ───────────────────────────────
describe('Property 5 – moveSession updates folder_id', () => {
  beforeEach(cleanup)

  test('moving session to a folder sets folder_id correctly', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 30 }),
        (title) => {
          cleanup()
          const folder = folderRepository.create('target-folder')
          const session = sessionRepository.create(title)
          assert.equal(session.folderId, null)

          sessionRepository.update(session.id, { folderId: folder.id })
          const updated = db.prepare('SELECT folder_id FROM sessions WHERE id=?').get(session.id) as any
          assert.equal(updated.folder_id, folder.id)
        },
      ),
      { numRuns: 100 },
    )
  })

  test('moving session to null (uncategorized) clears folder_id', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 30 }),
        (title) => {
          cleanup()
          const folder = folderRepository.create('folder')
          const session = sessionRepository.create(title, null, folder.id)
          assert.equal(session.folderId, folder.id)

          sessionRepository.update(session.id, { folderId: null })
          const updated = db.prepare('SELECT folder_id FROM sessions WHERE id=?').get(session.id) as any
          assert.equal(updated.folder_id, null)
        },
      ),
      { numRuns: 100 },
    )
  })
})

// ─── Property 10: migration preserves existing data ──────────────────────────
describe('Property 10 – migration preserves existing session data', () => {
  beforeEach(cleanup)

  test('sessions created before folder feature have folder_id = NULL', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 30 }),
        (title) => {
          cleanup()
          // Simulate a pre-migration session (no folder_id set)
          const session = sessionRepository.create(title)
          const row = db.prepare('SELECT * FROM sessions WHERE id=?').get(session.id) as any
          assert.equal(row.folder_id, null)
          assert.equal(row.title, title)
        },
      ),
      { numRuns: 100 },
    )
  })

  test('existing session fields (title, config_id, timestamps) are preserved after folder assignment', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 30 }),
        (title) => {
          cleanup()
          const session = sessionRepository.create(title)
          const folder = folderRepository.create('folder')
          sessionRepository.update(session.id, { folderId: folder.id })

          const row = db.prepare('SELECT * FROM sessions WHERE id=?').get(session.id) as any
          assert.equal(row.title, title)
          assert.equal(row.config_id, null)
          assert.equal(row.folder_id, folder.id)
          assert.equal(row.created_at, session.createdAt)
        },
      ),
      { numRuns: 100 },
    )
  })
})

// ─── Property 11: ON DELETE SET NULL ─────────────────────────────────────────
describe('Property 11 – deleting folder sets session.folder_id to NULL', () => {
  beforeEach(cleanup)

  test('after ungroup-delete, sessions have folder_id = NULL', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 8 }),
        (count) => {
          cleanup()
          const folder = folderRepository.create('folder')
          const sessionIds: string[] = []
          for (let i = 0; i < count; i++) {
            const s = sessionRepository.create(`session-${i}`, null, folder.id)
            sessionIds.push(s.id)
          }

          folderService.delete(folder.id, 'ungroup')

          for (const id of sessionIds) {
            const row = db.prepare('SELECT folder_id FROM sessions WHERE id=?').get(id) as any
            assert.equal(row?.folder_id, null, `Session ${id} should have folder_id=NULL after ungroup delete`)
          }
        },
      ),
      { numRuns: 50 },
    )
  })

  test('after cascade-delete, sessions are removed entirely', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 8 }),
        (count) => {
          cleanup()
          const folder = folderRepository.create('folder')
          const sessionIds: string[] = []
          for (let i = 0; i < count; i++) {
            const s = sessionRepository.create(`session-${i}`, null, folder.id)
            sessionIds.push(s.id)
          }

          folderService.delete(folder.id, 'cascade')

          for (const id of sessionIds) {
            const row = db.prepare('SELECT * FROM sessions WHERE id=?').get(id)
            assert.equal(row, undefined, `Session ${id} should be deleted after cascade delete`)
          }
        },
      ),
      { numRuns: 50 },
    )
  })
})
