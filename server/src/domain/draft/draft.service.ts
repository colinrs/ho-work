import { draftRepository } from './draft.repository.js'

const MAX_DRAFT_LENGTH = 50_000

export const draftService = {
  load(sessionId: string): string {
    const draft = draftRepository.findBySessionId(sessionId)
    return draft ? draft.content : ''
  },

  save(sessionId: string, content: string): void {
    const truncated = content.slice(0, MAX_DRAFT_LENGTH)
    draftRepository.upsert(sessionId, truncated)
  },

  delete(sessionId: string): void {
    draftRepository.delete(sessionId)
  },
}
