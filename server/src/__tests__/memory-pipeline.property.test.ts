// server/src/__tests__/memory-pipeline.property.test.ts
// Tests: memory.repository.update, memoryPipeline.storeWithConflictCheck routing

import { test, describe, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import { randomUUID } from 'crypto'
import os from 'os'
import path from 'path'
import fs from 'fs'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-memory-pipeline-test-'))
process.env.DATA_DIR = tmpDir

const { memoryRepository } = await import('../domain/memory/memory.repository.js')
const { db } = await import('../shared/db.js')

function cleanup() {
  db.exec('DELETE FROM memories')
}

// ─── Property 1: update round-trip ──────────────────────────────────────────
describe('Property 1 – memory update round-trip', () => {
  beforeEach(cleanup)

  test('update overwrites content and advances last_accessed_at', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 100 }),
        fc.string({ minLength: 1, maxLength: 100 }),
        (original, updated) => {
          const record = memoryRepository.create({
            content: original,
            category: 'fact',
            sourceSessionId: null,
          })
          const before = record.lastAccessedAt

          const result = memoryRepository.update(record.id, updated)

          assert.equal(result.id, record.id)
          assert.equal(result.content, updated)
          assert.ok(result.lastAccessedAt >= before)

          // Verify persisted
          const fetched = memoryRepository.findById(record.id)
          assert.equal(fetched?.content, updated)
        },
      ),
      { numRuns: 50 },
    )
  })
})

// Import pipeline — will fail until file exists
const { memoryPipeline } = await import('../domain/memory/memory-pipeline.js')

// ─── Shared helpers for timestamp-safe message/session insertion ─────────────

function createTestSession(id: string): void {
  const t = Date.now()
  db.prepare(
    'INSERT INTO sessions (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)',
  ).run(id, 'test session', t, t)
}

function insertMsg(
  sessionId: string,
  role: 'user' | 'assistant',
  content: string,
  createdAt: number,
  isError = false,
): string {
  const id = randomUUID()
  db.prepare(
    'INSERT INTO messages (id, session_id, role, content, created_at, is_error) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(id, sessionId, role, content, createdAt, isError ? 1 : 0)
  return id
}

function cleanupSessionTests(): void {
  cleanup()
  db.exec('DELETE FROM messages')
  db.exec('DELETE FROM sessions')
}

// ─── Property 2: storeWithConflictCheck inserts when no similar memory ────────
describe('Property 2 – storeWithConflictCheck inserts novel content', () => {
  beforeEach(cleanup)

  test('unique content is always inserted (score < 0.7 branch)', async () => {
    // We cannot easily mock vector search in property tests,
    // so we test the pure repository side: after storing, findById works.
    // When vector store is uninitialized in test env, searchMemoryVectors returns []
    // so top is undefined → score < 0.7 path → memoryService.store() is called
    const result = await memoryPipeline.storeWithConflictCheck(
      'unique content xyz 123 abc',
      'fact',
      'test-session',
    )
    assert.ok(result !== null)
    assert.equal(result!.category, 'fact')
    assert.equal(result!.content, 'unique content xyz 123 abc')
  })
})

// ─── Property 3: Bug B3 — error messages excluded from pair count ────────────
describe('Property 3 – error messages are excluded from pair count', () => {
  beforeEach(cleanupSessionTests)

  test('extraction does not fire when only error messages push total to everyN', async () => {
    const sid = randomUUID()
    createTestSession(sid)
    const everyN = 8
    const t = Date.now()

    // 6 normal exchanges
    for (let i = 0; i < 6; i++) {
      insertMsg(sid, 'user', `u${i}`, t + i * 10)
      insertMsg(sid, 'assistant', `a${i}`, t + i * 10 + 5)
    }
    // 2 error assistant messages — push the raw assistant count to 8
    insertMsg(sid, 'user', 'ue1', t + 100)
    insertMsg(sid, 'assistant', 'error1', t + 105, true)
    insertMsg(sid, 'user', 'ue2', t + 110)
    insertMsg(sid, 'assistant', 'error2', t + 115, true)

    // Total assistant messages = 8, but only 6 are valid (non-error).
    // 6 % 8 !== 0 → extraction must NOT fire.
    let extracted = false
    const original = memoryPipeline.extractFromMessages
    memoryPipeline.extractFromMessages = async () => { extracted = true }
    try {
      await memoryPipeline.maybeExtract(sid, everyN)
    } finally {
      memoryPipeline.extractFromMessages = original
    }

    assert.equal(extracted, false, 'must not extract when valid pairs < everyN')
  })

  test('extraction fires when valid (non-error) assistant count reaches everyN', async () => {
    const sid = randomUUID()
    createTestSession(sid)
    const everyN = 4
    const t = Date.now()

    // 2 error messages interleaved before the 4 valid ones
    insertMsg(sid, 'user', 'ue1', t + 0)
    insertMsg(sid, 'assistant', 'err1', t + 1, true)
    insertMsg(sid, 'user', 'ue2', t + 2)
    insertMsg(sid, 'assistant', 'err2', t + 3, true)

    // 4 valid exchanges
    for (let i = 0; i < 4; i++) {
      insertMsg(sid, 'user', `u${i}`, t + 10 + i * 10)
      insertMsg(sid, 'assistant', `a${i}`, t + 15 + i * 10)
    }

    // valid pairs = 4, 4 % 4 === 0 → extraction MUST fire
    let extracted = false
    const original = memoryPipeline.extractFromMessages
    memoryPipeline.extractFromMessages = async () => { extracted = true }
    try {
      await memoryPipeline.maybeExtract(sid, everyN)
    } finally {
      memoryPipeline.extractFromMessages = original
    }

    assert.equal(extracted, true, 'must extract when valid pairs === everyN')
  })
})

// ─── Property 4: Bug B4 — recent window is anchored to assistant position ─────
describe('Property 4 – recent window excludes prior rounds and error messages', () => {
  beforeEach(cleanupSessionTests)

  test('captures exactly the last everyN rounds, not more', async () => {
    const sid = randomUUID()
    createTestSession(sid)
    const everyN = 4
    const t = Date.now()

    // 8 valid exchanges — first 4 are "old", last 4 are "new"
    for (let i = 0; i < 8; i++) {
      insertMsg(sid, 'user', `user-${i}`, t + i * 20)
      insertMsg(sid, 'assistant', `asst-${i}`, t + i * 20 + 10)
    }

    // At pairs=8 with everyN=4: recent must start from user-4, not user-0
    let capturedContents: string[] = []
    const original = memoryPipeline.extractFromMessages
    memoryPipeline.extractFromMessages = async (msgs) => {
      capturedContents = msgs.map(m => m.content)
    }
    try {
      await memoryPipeline.maybeExtract(sid, everyN)
    } finally {
      memoryPipeline.extractFromMessages = original
    }

    // Should contain the last 4 rounds (user-4..asst-7) = 8 messages
    assert.equal(capturedContents.length, 8, 'should capture exactly everyN*2 messages')
    assert.ok(capturedContents.includes('user-4'), 'should include start of new window')
    assert.ok(capturedContents.includes('asst-7'), 'should include last message')
    assert.ok(!capturedContents.includes('user-0'), 'must not include messages from prior window')
    assert.ok(!capturedContents.includes('asst-3'), 'must not include last message of prior window')
  })

  test('second extraction fire does not include messages from prior window', async () => {
    const sid = randomUUID()
    createTestSession(sid)
    const everyN = 4
    const t = Date.now()

    // 12 valid exchanges: rounds 0-7 form the first window, rounds 8-11 form the second
    for (let i = 0; i < 12; i++) {
      insertMsg(sid, 'user', `user-${i}`, t + i * 20)
      insertMsg(sid, 'assistant', `asst-${i}`, t + i * 20 + 10)
    }

    // pairs=12, everyN=4: window should be [user-8..asst-11], NOT [user-0..asst-3]
    let capturedContents: string[] = []
    const original = memoryPipeline.extractFromMessages
    memoryPipeline.extractFromMessages = async (msgs) => {
      capturedContents = msgs.map(m => m.content)
    }
    try {
      await memoryPipeline.maybeExtract(sid, everyN)
    } finally {
      memoryPipeline.extractFromMessages = original
    }

    assert.equal(capturedContents.length, 8, 'second window should contain exactly everyN*2 messages')
    assert.ok(capturedContents.includes('user-8'), 'second window must start at round 8')
    assert.ok(capturedContents.includes('asst-11'), 'second window must end at last message')
    assert.ok(!capturedContents.includes('user-0'), 'must not include messages from first window')
    assert.ok(!capturedContents.includes('asst-7'), 'must not include last message of first window')
  })

  test('error messages are excluded from the recent slice', async () => {
    const sid = randomUUID()
    createTestSession(sid)
    const everyN = 2
    const t = Date.now()

    // Exchange 0: normal
    insertMsg(sid, 'user', 'user-0', t + 0)
    insertMsg(sid, 'assistant', 'asst-0', t + 5)
    // Error interleaved
    insertMsg(sid, 'user', 'user-err', t + 10)
    insertMsg(sid, 'assistant', 'asst-err', t + 15, true)
    // Exchange 1: normal
    insertMsg(sid, 'user', 'user-1', t + 20)
    insertMsg(sid, 'assistant', 'asst-1', t + 25)

    // valid pairs = 2, everyN = 2 → extraction fires
    let capturedContents: string[] = []
    const original = memoryPipeline.extractFromMessages
    memoryPipeline.extractFromMessages = async (msgs) => {
      capturedContents = msgs.map(m => m.content)
    }
    try {
      await memoryPipeline.maybeExtract(sid, everyN)
    } finally {
      memoryPipeline.extractFromMessages = original
    }

    assert.ok(!capturedContents.includes('asst-err'), 'error messages must not be in recent slice')
    assert.ok(capturedContents.includes('user-0'), 'first user message should be included')
    assert.ok(capturedContents.includes('asst-1'), 'last assistant should be included')
  })
})

const { addMemoryVectorWithRetry } = await import('../domain/memory/memory-pipeline.js')

// ─── Property 5: C3 — vector_status column tracks sync state ─────────────────
describe('Property 5 – vector_status column tracks sync state', () => {
  beforeEach(cleanup)

  test('new memories default to vector_status = ok', () => {
    const record = memoryRepository.create({
      content: 'test content for vector status',
      category: 'fact',
      sourceSessionId: null,
    })
    const row = db.prepare('SELECT vector_status FROM memories WHERE id = ?').get(record.id) as any
    assert.equal(row.vector_status, 'ok')
  })

  test('setVectorStatus marks pending; findPendingVectorSync returns only pending records', () => {
    const r1 = memoryRepository.create({ content: 'memory 1', category: 'fact', sourceSessionId: null })
    const r2 = memoryRepository.create({ content: 'memory 2', category: 'fact', sourceSessionId: null })

    memoryRepository.setVectorStatus(r1.id, 'pending')

    const pending = memoryRepository.findPendingVectorSync()
    assert.equal(pending.length, 1)
    assert.equal(pending[0].id, r1.id)

    memoryRepository.setVectorStatus(r1.id, 'ok')

    const pendingAfterFix = memoryRepository.findPendingVectorSync()
    assert.equal(pendingAfterFix.length, 0)
  })
})

// ─── Property 6: addMemoryVectorWithRetry marks pending on all-attempt failure ─
describe('Property 6 – addMemoryVectorWithRetry marks pending on failure', () => {
  beforeEach(cleanup)

  test('marks memory as pending when addMemoryVector fails all attempts', async () => {
    const record = memoryRepository.create({
      content: 'test retry content',
      category: 'fact',
      sourceSessionId: null,
    })
    // In test env, addMemoryVector throws (no vector store initialized).
    // Use maxAttempts=1 to keep the test fast.
    await addMemoryVectorWithRetry(record.id, record.content, record.category, 1)
    const row = db.prepare('SELECT vector_status FROM memories WHERE id = ?').get(record.id) as any
    // addMemoryVector throws in the test environment (no vector store initialized),
    // so addMemoryVectorWithRetry exhausts its attempt and marks the record pending.
    assert.equal(row.vector_status, 'pending')
  })
})
