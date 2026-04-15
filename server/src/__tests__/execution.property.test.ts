// server/src/__tests__/execution.property.test.ts
// Tests: executionRepository CRUD, cleanupStale, and executionService.cleanupStaleRecords

import { test, describe, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import os from 'os'
import path from 'path'
import fs from 'fs'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-execution-test-'))
process.env.DATA_DIR = tmpDir

const { executionRepository } = await import('../domain/execution/execution.repository.js')
const { executionService } = await import('../domain/execution/execution.service.js')
const { sessionRepository } = await import('../domain/session/session.repository.js')
const { db } = await import('../shared/db.js')

function cleanup() {
  db.exec('DELETE FROM tool_executions')
  db.exec('DELETE FROM sessions')
}

const TOOL_NAMES = ['read_file', 'write_file', 'open_url', 'web_search']

/** Create a real session and return its id (satisfies the FK constraint). */
function newSession(): string {
  return sessionRepository.create('test-session').id
}

// ─── Property 1: create round-trip ───────────────────────────────────────────
describe('Property 1 – executionRepository.create round-trip', () => {
  beforeEach(cleanup)

  test('created record is retrievable by id and by sessionId', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...TOOL_NAMES),
        fc.dictionary(fc.string({ minLength: 1, maxLength: 10 }), fc.string({ maxLength: 20 })),
        (toolName, params) => {
          cleanup()
          const sessionId = newSession()
          const parametersJson = JSON.stringify(params)
          const record = executionRepository.create({
            sessionId,
            toolName,
            parametersJson,
            resultStatus: 'running',
            errorMessage: null,
            durationMs: null,
          })

          assert.ok(record.id.length > 0)
          assert.equal(record.sessionId, sessionId)
          assert.equal(record.toolName, toolName)
          assert.equal(record.parametersJson, parametersJson)
          assert.equal(record.resultStatus, 'running')

          const fetched = executionRepository.findById(record.id)
          assert.ok(fetched !== null)
          assert.equal(fetched!.id, record.id)
          assert.equal(fetched!.resultStatus, 'running')

          const bySession = executionRepository.findBySessionId(sessionId)
          assert.ok(bySession.some(e => e.id === record.id))
        },
      ),
      { numRuns: 50 },
    )
  })
})

// ─── Property 2: updateStatus transitions ───────────────────────────────────
describe('Property 2 – updateStatus persists status transitions', () => {
  beforeEach(cleanup)

  test('status transitions from running → success/failed/aborted are persisted', () => {
    const terminalStatuses = ['success', 'failed', 'aborted'] as const
    fc.assert(
      fc.property(
        fc.constantFrom(...terminalStatuses),
        fc.nat({ max: 5000 }),
        (terminal, durationMs) => {
          cleanup()
          const sessionId = newSession()
          const record = executionRepository.create({
            sessionId,
            toolName: 'read_file',
            parametersJson: '{}',
            resultStatus: 'running',
            errorMessage: null,
            durationMs: null,
          })

          executionRepository.updateStatus(record.id, terminal, { durationMs })

          const updated = executionRepository.findById(record.id)
          assert.equal(updated!.resultStatus, terminal)
          assert.equal(updated!.durationMs, durationMs)
        },
      ),
      { numRuns: 50 },
    )
  })

  test('updateStatus with errorMessage persists the message', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 100 }),
        (errorMessage) => {
          cleanup()
          const sessionId = newSession()
          const record = executionRepository.create({
            sessionId,
            toolName: 'write_file',
            parametersJson: '{}',
            resultStatus: 'running',
            errorMessage: null,
            durationMs: null,
          })

          executionRepository.updateStatus(record.id, 'failed', { errorMessage, durationMs: 42 })

          const updated = executionRepository.findById(record.id)
          assert.equal(updated!.resultStatus, 'failed')
          assert.equal(updated!.errorMessage, errorMessage)
        },
      ),
      { numRuns: 30 },
    )
  })
})

// ─── Property 3: cleanupStale marks running/pending as aborted ───────────────
describe('Property 3 – cleanupStale marks stale records as aborted', () => {
  beforeEach(cleanup)

  test('running and pending records are aborted; success records are untouched', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 5 }),
        fc.integer({ min: 1, max: 5 }),
        fc.integer({ min: 1, max: 5 }),
        (runningCount, pendingCount, successCount) => {
          cleanup()
          const sessionId = newSession()
          const runningIds: string[] = []
          const pendingIds: string[] = []
          const successIds: string[] = []

          for (let i = 0; i < runningCount; i++) {
            const r = executionRepository.create({ sessionId, toolName: 'read_file', parametersJson: '{}', resultStatus: 'running', errorMessage: null, durationMs: null })
            runningIds.push(r.id)
          }
          for (let i = 0; i < pendingCount; i++) {
            const r = executionRepository.create({ sessionId, toolName: 'write_file', parametersJson: '{}', resultStatus: 'pending', errorMessage: null, durationMs: null })
            pendingIds.push(r.id)
          }
          for (let i = 0; i < successCount; i++) {
            const r = executionRepository.create({ sessionId, toolName: 'read_file', parametersJson: '{}', resultStatus: 'running', errorMessage: null, durationMs: null })
            executionRepository.updateStatus(r.id, 'success', { durationMs: 10 })
            successIds.push(r.id)
          }

          const changed = executionRepository.cleanupStale()
          assert.equal(changed, runningCount + pendingCount)

          for (const id of runningIds) {
            const rec = executionRepository.findById(id)
            assert.equal(rec!.resultStatus, 'aborted')
          }
          for (const id of pendingIds) {
            const rec = executionRepository.findById(id)
            assert.equal(rec!.resultStatus, 'aborted')
          }
          for (const id of successIds) {
            const rec = executionRepository.findById(id)
            assert.equal(rec!.resultStatus, 'success')
          }
        },
      ),
      { numRuns: 20 },
    )
  })

  test('cleanupStaleRecords service wrapper calls through correctly', () => {
    cleanup()
    const sessionId = newSession()
    const r1 = executionRepository.create({ sessionId, toolName: 'read_file', parametersJson: '{}', resultStatus: 'running', errorMessage: null, durationMs: null })
    const r2 = executionRepository.create({ sessionId, toolName: 'write_file', parametersJson: '{}', resultStatus: 'pending', errorMessage: null, durationMs: null })

    // Should not throw
    executionService.cleanupStaleRecords()

    assert.equal(executionRepository.findById(r1.id)!.resultStatus, 'aborted')
    assert.equal(executionRepository.findById(r2.id)!.resultStatus, 'aborted')
  })
})

// ─── Property 4: deleteBySessionId removes only the target session ────────────
describe('Property 4 – deleteBySessionId is session-scoped', () => {
  beforeEach(cleanup)

  test('deleting one session leaves other sessions intact', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 5 }),
        fc.integer({ min: 1, max: 5 }),
        (countA, countB) => {
          cleanup()
          const sessionA = newSession()
          const sessionB = newSession()
          const idsA: string[] = []
          const idsB: string[] = []

          for (let i = 0; i < countA; i++) {
            const r = executionRepository.create({ sessionId: sessionA, toolName: 'read_file', parametersJson: '{}', resultStatus: 'success', errorMessage: null, durationMs: 1 })
            idsA.push(r.id)
          }
          for (let i = 0; i < countB; i++) {
            const r = executionRepository.create({ sessionId: sessionB, toolName: 'read_file', parametersJson: '{}', resultStatus: 'success', errorMessage: null, durationMs: 1 })
            idsB.push(r.id)
          }

          executionRepository.deleteBySessionId(sessionA)

          assert.equal(executionRepository.findBySessionId(sessionA).length, 0)
          assert.equal(executionRepository.findBySessionId(sessionB).length, countB)
        },
      ),
      { numRuns: 30 },
    )
  })
})
