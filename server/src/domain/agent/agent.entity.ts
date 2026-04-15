export interface Agent {
  id: string
  name: string
  personaPrompt: string
  tools: string[]       // tool name list
  isBuiltin: boolean
  createdAt: number
  updatedAt: number
}
