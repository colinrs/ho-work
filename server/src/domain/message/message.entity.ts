export type MessageRole = 'user' | 'assistant' | 'system'

export interface Message {
  id: string
  sessionId: string
  role: MessageRole
  content: string
  createdAt: number
  isError: boolean
  rating?: 1 | -1 | null
}
