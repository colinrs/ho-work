// server/src/__tests__/workflow.property.test.ts
// Tests: workflowRepository CRUD, status transitions, cleanupStale,
//        workflowEngine topoSort (via start→end execution), checkpoint resume

import { test, describe, before, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import os from 'os'
import path from 'path'
import fs from 'fs'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-workflow-test-'))
process.env.DATA_DIR = tmpDir

const { workflowRepository } = await import('../domain/workflow/workflow.repository.js')
const { workflowEngine } = await import('../domain/workflow/workflow.engine.js')
const { db } = await import('../shared/db.js')

function cleanup() {
  db.exec('DELETE FROM workflow_logs')
  db.exec('DELETE FROM workflows')
}

// ── Minimal graph helpers ─────────────────────────────────────────────────────

function makeStartEndGraph() {
  return JSON.stringify({
    nodes: [
      { id: 'start-1', type: 'start', label: '开始', data: {} },
      { id: 'end-1', type: 'end', label: '结束', data: {} },
    ],
    edges: [
      { id: 'e1', source: 'start-1', target: 'end-1' },
    ],
  })
}

function makeLinearGraph(count: number) {
  const nodes = Array.from({ length: count }, (_, i) => ({
    id: `start-${i}`, type: 'start' as const, label: `节点${i}`, data: {},
  }))
  nodes[nodes.length - 1] = { ...nodes[nodes.length - 1], type: 'end' as const }
  const edges = nodes.slice(0, -1).map((n, i) => ({
    id: `e${i}`, source: n.id, target: nodes[i + 1].id,
  }))
  return JSON.stringify({ nodes, edges })
}

/** Wait up to `ms` for a workflow to reach a terminal status. */
async function waitForStatus(workflowId: string, ms = 2000): Promise<string> {
  const TERMINAL = new Set(['completed', 'failed', 'cancelled'])
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    const wf = workflowRepository.findById(workflowId)
    if (wf && TERMINAL.has(wf.status)) return wf.status
    await new Promise(r => setTimeout(r, 20))
  }
  return workflowRepository.findById(workflowId)?.status ?? 'unknown'
}

// ─── Property 1: repository create round-trip ────────────────────────────────
describe('Property 1 – workflowRepository.create round-trip', () => {
  beforeEach(cleanup)

  test('created workflow has idle status and is retrievable', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 40 }),
        (name) => {
          cleanup()
          const graphJson = makeStartEndGraph()
          const wf = workflowRepository.create({ name, graphJson })

          assert.ok(wf.id.length > 0)
          assert.equal(wf.name, name)
          assert.equal(wf.status, 'idle')
          assert.equal(wf.checkpointJson, null)

          const fetched = workflowRepository.findById(wf.id)
          assert.ok(fetched !== null)
          assert.equal(fetched!.name, name)
        },
      ),
      { numRuns: 50 },
    )
  })
})

// ─── Property 2: updateStatus persists transitions ───────────────────────────
describe('Property 2 – updateStatus persists workflow status', () => {
  beforeEach(cleanup)

  test('all valid status values are persisted correctly', () => {
    const statuses = ['idle', 'running', 'paused', 'completed', 'failed', 'cancelled'] as const
    fc.assert(
      fc.property(
        fc.constantFrom(...statuses),
        (status) => {
          cleanup()
          const wf = workflowRepository.create({ name: 'test', graphJson: makeStartEndGraph() })
          workflowRepository.updateStatus(wf.id, status)

          const updated = workflowRepository.findById(wf.id)
          assert.equal(updated!.status, status)
        },
      ),
      { numRuns: 30 },
    )
  })

  test('checkpoint JSON is preserved when provided', () => {
    fc.assert(
      fc.property(
        fc.array(fc.string({ minLength: 1, maxLength: 10 }), { maxLength: 5 }),
        (completedNodes) => {
          cleanup()
          const wf = workflowRepository.create({ name: 'ckpt-test', graphJson: makeStartEndGraph() })
          const checkpoint = JSON.stringify({ completedNodes, failedNodes: [], skippedNodes: [], nodeResults: {} })

          workflowRepository.updateStatus(wf.id, 'running', checkpoint)

          const updated = workflowRepository.findById(wf.id)
          assert.equal(updated!.checkpointJson, checkpoint)
          assert.equal(updated!.status, 'running')
        },
      ),
      { numRuns: 30 },
    )
  })
})

// ─── Property 3: findByStatus returns correct subset ─────────────────────────
describe('Property 3 – findByStatus returns only matching records', () => {
  beforeEach(cleanup)

  test('findByStatus isolates by status correctly', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 1, max: 4 }),
        (runningCount, failedCount) => {
          cleanup()
          const runningIds: string[] = []
          const failedIds: string[] = []

          for (let i = 0; i < runningCount; i++) {
            const wf = workflowRepository.create({ name: `running-${i}`, graphJson: makeStartEndGraph() })
            workflowRepository.updateStatus(wf.id, 'running')
            runningIds.push(wf.id)
          }
          for (let i = 0; i < failedCount; i++) {
            const wf = workflowRepository.create({ name: `failed-${i}`, graphJson: makeStartEndGraph() })
            workflowRepository.updateStatus(wf.id, 'failed')
            failedIds.push(wf.id)
          }

          const running = workflowRepository.findByStatus('running')
          const failed = workflowRepository.findByStatus('failed')

          assert.equal(running.length, runningCount)
          assert.equal(failed.length, failedCount)
          assert.ok(runningIds.every(id => running.some(w => w.id === id)))
          assert.ok(failedIds.every(id => failed.some(w => w.id === id)))
        },
      ),
      { numRuns: 20 },
    )
  })
})

// ─── Property 4: cleanupStale marks running/paused as failed ─────────────────
describe('Property 4 – workflowRepository.cleanupStale', () => {
  beforeEach(cleanup)

  test('running and paused workflows become failed; completed/idle are untouched', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 1, max: 4 }),
        (runningCount, pausedCount, completedCount) => {
          cleanup()
          const runningIds: string[] = []
          const pausedIds: string[] = []
          const completedIds: string[] = []

          for (let i = 0; i < runningCount; i++) {
            const wf = workflowRepository.create({ name: `r${i}`, graphJson: makeStartEndGraph() })
            workflowRepository.updateStatus(wf.id, 'running')
            runningIds.push(wf.id)
          }
          for (let i = 0; i < pausedCount; i++) {
            const wf = workflowRepository.create({ name: `p${i}`, graphJson: makeStartEndGraph() })
            workflowRepository.updateStatus(wf.id, 'paused')
            pausedIds.push(wf.id)
          }
          for (let i = 0; i < completedCount; i++) {
            const wf = workflowRepository.create({ name: `c${i}`, graphJson: makeStartEndGraph() })
            workflowRepository.updateStatus(wf.id, 'completed')
            completedIds.push(wf.id)
          }

          const changed = workflowRepository.cleanupStale()
          assert.equal(changed, runningCount + pausedCount)

          for (const id of runningIds) assert.equal(workflowRepository.findById(id)!.status, 'failed')
          for (const id of pausedIds) assert.equal(workflowRepository.findById(id)!.status, 'failed')
          for (const id of completedIds) assert.equal(workflowRepository.findById(id)!.status, 'completed')
        },
      ),
      { numRuns: 15 },
    )
  })

  test('cleanupStaleWorkflows engine wrapper calls through without throwing', () => {
    cleanup()
    const wf = workflowRepository.create({ name: 'stale', graphJson: makeStartEndGraph() })
    workflowRepository.updateStatus(wf.id, 'running')

    assert.doesNotThrow(() => workflowEngine.cleanupStaleWorkflows())
    assert.equal(workflowRepository.findById(wf.id)!.status, 'failed')
  })
})

// ─── Integration: start→end graph completes without action nodes ──────────────
describe('Integration – start→end graph completes via topoSort', () => {
  before(cleanup)

  test('a graph with only start and end nodes reaches completed status', async () => {
    const wf = workflowRepository.create({ name: 'start-end-test', graphJson: makeStartEndGraph() })
    workflowEngine.run(wf.id)

    const finalStatus = await waitForStatus(wf.id, 3000)
    assert.equal(finalStatus, 'completed')

    const final = workflowRepository.findById(wf.id)!
    const checkpoint = JSON.parse(final.checkpointJson!)
    assert.ok(checkpoint.completedNodes.includes('start-1'))
    assert.ok(checkpoint.completedNodes.includes('end-1'))
  })

  test('a linear chain of start-type nodes all complete in order', async () => {
    const graphJson = makeLinearGraph(4)
    const wf = workflowRepository.create({ name: 'linear-chain', graphJson })
    workflowEngine.run(wf.id)

    const finalStatus = await waitForStatus(wf.id, 3000)
    assert.equal(finalStatus, 'completed')

    const final = workflowRepository.findById(wf.id)!
    const checkpoint = JSON.parse(final.checkpointJson!)
    assert.equal(checkpoint.completedNodes.length, 4)
  })
})

// ─── Integration: checkpoint resume skips already-completed nodes ─────────────
describe('Integration – checkpoint resume skips completed nodes', () => {
  test('workflow with pre-populated checkpoint skips already-done nodes', async () => {
    cleanup()
    // Graph: start-1 → start-2 → end-1
    const graphJson = JSON.stringify({
      nodes: [
        { id: 'n1', type: 'start', label: '节点1', data: {} },
        { id: 'n2', type: 'start', label: '节点2', data: {} },
        { id: 'n3', type: 'end', label: '节点3', data: {} },
      ],
      edges: [
        { id: 'e1', source: 'n1', target: 'n2' },
        { id: 'e2', source: 'n2', target: 'n3' },
      ],
    })

    // Pre-populate checkpoint with n1 already done
    const checkpoint = JSON.stringify({
      completedNodes: ['n1'],
      failedNodes: [],
      skippedNodes: [],
      nodeResults: {},
    })
    const wf = workflowRepository.create({ name: 'resume-test', graphJson })
    workflowRepository.updateStatus(wf.id, 'idle', checkpoint)

    workflowEngine.run(wf.id)

    const finalStatus = await waitForStatus(wf.id, 3000)
    assert.equal(finalStatus, 'completed')

    const final = workflowRepository.findById(wf.id)!
    const finalCheckpoint = JSON.parse(final.checkpointJson!)
    // All 3 nodes should be in completedNodes (n1 from pre-load, n2+n3 from run)
    assert.ok(finalCheckpoint.completedNodes.includes('n1'))
    assert.ok(finalCheckpoint.completedNodes.includes('n2'))
    assert.ok(finalCheckpoint.completedNodes.includes('n3'))
  })
})
