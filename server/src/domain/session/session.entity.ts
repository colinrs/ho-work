export interface Session {
  id: string
  title: string
  configId: string | null
  folderId: string | null
  createdAt: number
  updatedAt: number
  systemPrompt: string | null
  useRag: boolean
  lastMessagePreview: string | null
}
