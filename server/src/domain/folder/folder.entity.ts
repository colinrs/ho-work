export interface Folder {
  id: string
  name: string
  parentId: string | null
  icon: string | null
  defaultConfigId: string | null
  defaultSystemPrompt: string | null
  sortOrder: number | null
  createdAt: number
  updatedAt: number
}
