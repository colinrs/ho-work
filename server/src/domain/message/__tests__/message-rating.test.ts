import { test } from 'node:test'
import assert from 'node:assert'
import os from 'os'
import path from 'path'
import fs from 'fs'

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-message-rating-test-'))
process.env.DATA_DIR = tmpDir

const { messageRepository } = await import('../message.repository.js')
const { sessionRepository } = await import('../../session/session.repository.js')
const { db } = await import('../../../shared/db.js')

function cleanup() {
  db.exec('DELETE FROM messages')
  db.exec('DELETE FROM sessions')
}

test('updateRating persists 1 (thumbs up) to database', () => {
  cleanup()
  const session = sessionRepository.create('test-session')
  const message = messageRepository.create(session.id, 'assistant', 'Hello!')

  messageRepository.updateRating(message.id, 1)

  const fetched = messageRepository.findById(message.id)
  assert.ok(fetched !== undefined)
  assert.strictEqual(fetched!.rating, 1)
})

test('updateRating persists -1 (thumbs down) to database', () => {
  cleanup()
  const session = sessionRepository.create('test-session')
  const message = messageRepository.create(session.id, 'assistant', 'Hello!')

  messageRepository.updateRating(message.id, -1)

  const fetched = messageRepository.findById(message.id)
  assert.ok(fetched !== undefined)
  assert.strictEqual(fetched!.rating, -1)
})
