import { messageRepository, PaginatedMessages } from './message.repository.js'
import type { Message, MessageRole } from './message.entity.js'

export const messageService = {
  getBySession(sessionId: string): Message[] {
    return messageRepository.findBySession(sessionId)
  },

  getBySessionPaginated(sessionId: string, limit?: number, beforeId?: string): PaginatedMessages {
    return messageRepository.findBySessionPaginated(sessionId, limit, beforeId)
  },

  create(sessionId: string, role: MessageRole, content: string, isError = false): Message {
    return messageRepository.create(sessionId, role, content, isError)
  },

  deleteFrom(sessionId: string, messageId: string): void {
    const messages = messageRepository.findBySession(sessionId)
    const msg = messages.find((m) => m.id === messageId)
    if (msg) messageRepository.deleteFrom(sessionId, msg.createdAt)
  },
}
