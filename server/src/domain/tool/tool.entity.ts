export type ToolSensitivity = 'read' | 'write' | 'execute'

export interface Tool {
  id: string
  name: string
  description: string
  schemaJson: string
  isBuiltin: boolean
  sensitivity: ToolSensitivity
  createdAt: number
}
