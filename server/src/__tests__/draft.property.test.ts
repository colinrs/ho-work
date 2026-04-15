// Feature: session-folders-and-drafts
// Tests: Property 12 (draft round-trip), Property 13 (truncation at 50k),
//        Property 14 (delete after send), Property 15 (cross-session isolation),
//        Property 17 (discard undo window)

import { test, describe, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import os from 'os'
import path from 'path'
import fs from 'fs'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-draft-test-'))
process.env.DATA_DIR = tmpDir

const { draftService } = await import('../domain/draft/draft.service.js')
const { draftRepository } = await import('../domain/draft/draft.repository.js')
const { db } = await import('../shared/db.js')

function cleanup() {
  db.exec('DELETE FROM drafts')
}

// ─── Property 12: draft round-trip ───────────────────────────────────────────
describe('Property 12 – draft save/load round-trip', () => {
  beforeEach(cleanup)

  test('load after save returns the same content (up to 50k chars)', () => {
    fc.assert(
      fc.property(
        fc.uuid(),
        fc.string({ minLength: 0, maxLength: 1000 }),
        (sessionId, content) => {
          draftService.save(sessionId, content)
          const loaded = draftService.load(sessionId)
          assert.equal(loaded, content.slice(0, 50_000))
        },
      ),
      { numRuns: 100 },
    )
  })

  test('load on missing session returns empty string', () => {
    fc.assert(
      fc.property(fc.uuid(), (sessionId) => {
        cleanup()
        const result = draftService.load(sessionId)
        assert.equal(result, '')
      }),
      { numRuns: 50 },
    )
  })
})

// ─── Property 13: truncation at 50k ──────────────────────────────────────────
describe('Property 13 – draft truncated at 50,000 chars', () => {
  beforeEach(cleanup)

  test('content longer than 50k is truncated on save', () => {
    fc.assert(
      fc.property(
        fc.uuid(),
        fc.integer({ min: 50_001, max: 60_000 }),
        (sessionId, len) => {
          const content = 'x'.repeat(len)
          draftService.save(sessionId, content)
          const loaded = draftService.load(sessionId)
          assert.equal(loaded.length, 50_000)
          assert.equal(loaded, content.slice(0, 50_000))
        },
      ),
      { numRuns: 50 },
    )
  })

  test('content exactly 50k chars is stored without truncation', () => {
    const sessionId = 'exact-50k-' + Date.now()
    const content = 'a'.repeat(50_000)
    draftService.save(sessionId, content)
    assert.equal(draftService.load(sessionId).length, 50_000)
  })
})

// ─── Property 14: delete after send ──────────────────────────────────────────
describe('Property 14 – draft deleted after successful send', () => {
  beforeEach(cleanup)

  test('after delete, load returns empty string', () => {
    fc.assert(
      fc.property(
        fc.uuid(),
        fc.string({ minLength: 1, maxLength: 500 }),
        (sessionId, content) => {
          draftService.save(sessionId, content)
          draftService.delete(sessionId)
          assert.equal(draftService.load(sessionId), '')
        },
      ),
      { numRuns: 100 },
    )
  })

  test('delete on non-existent session is a no-op', () => {
    fc.assert(
      fc.property(fc.uuid(), (sessionId) => {
        assert.doesNotThrow(() => draftService.delete(sessionId))
      }),
      { numRuns: 50 },
    )
  })
})

// ─── Property 15: cross-session isolation ────────────────────────────────────
describe('Property 15 – drafts are isolated per session', () => {
  beforeEach(cleanup)

  test('saving draft for session A does not affect session B', () => {
    fc.assert(
      fc.property(
        fc.uuid(),
        fc.uuid(),
        fc.string({ minLength: 1, maxLength: 200 }),
        fc.string({ minLength: 1, maxLength: 200 }),
        (sessionA, sessionB, contentA, contentB) => {
          fc.pre(sessionA !== sessionB)
          draftService.save(sessionA, contentA)
          draftService.save(sessionB, contentB)
          assert.equal(draftService.load(sessionA), contentA.slice(0, 50_000))
          assert.equal(draftService.load(sessionB), contentB.slice(0, 50_000))
        },
      ),
      { numRuns: 100 },
    )
  })

  test('deleting session A draft does not affect session B', () => {
    fc.assert(
      fc.property(
        fc.uuid(),
        fc.uuid(),
        fc.string({ minLength: 1, maxLength: 200 }),
        (sessionA, sessionB, content) => {
          fc.pre(sessionA !== sessionB)
          draftService.save(sessionA, content)
          draftService.save(sessionB, content)
          draftService.delete(sessionA)
          assert.equal(draftService.load(sessionB), content.slice(0, 50_000))
        },
      ),
      { numRuns: 100 },
    )
  })
})

// ─── Property 17: discard undo window ────────────────────────────────────────
// This property tests the repository layer directly (the 5s timer lives in the
// frontend store, so we verify the SQLite record is NOT deleted until commitDiscard)
describe('Property 17 – draft discard undo window (SQLite record persists until commit)', () => {
  beforeEach(cleanup)

  test('after save, SQLite record exists and content matches', () => {
    fc.assert(
      fc.property(
        fc.uuid(),
        fc.string({ minLength: 1, maxLength: 500 }),
        (sessionId, content) => {
          draftRepository.upsert(sessionId, content.slice(0, 50_000))
          // Simulate "discardDraft" in frontend: does NOT call draftRepository.delete yet
          // The record should still be in SQLite
          const record = draftRepository.findBySessionId(sessionId)
          assert.ok(record !== null, 'Draft record should still exist before commitDiscard')
          assert.equal(record!.content, content.slice(0, 50_000))
        },
      ),
      { numRuns: 100 },
    )
  })

  test('after commitDiscard (delete), record is gone', () => {
    fc.assert(
      fc.property(
        fc.uuid(),
        fc.string({ minLength: 1, maxLength: 500 }),
        (sessionId, content) => {
          draftRepository.upsert(sessionId, content.slice(0, 50_000))
          draftRepository.delete(sessionId) // commitDiscard
          const record = draftRepository.findBySessionId(sessionId)
          assert.equal(record, null)
        },
      ),
      { numRuns: 100 },
    )
  })
})
