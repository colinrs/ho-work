export type SkillSource = 'user' | 'imported' | 'builtin'

export type SkillCategory =
  | 'file'
  | 'web'
  | 'code'
  | 'data'
  | 'writing'
  | 'travel'
  | 'other'

export interface Skill {
  id: string
  name: string
  description: string | null
  triggerCommand: string | null
  personaPrompt: string | null
  tools: string[]
  defaultParams: Record<string, unknown>
  source: SkillSource
  filePath: string | null
  createdAt: number
  updatedAt: number
  // V4.1
  category: SkillCategory | null
  tags: string[]        // always an array, never undefined
  exampleInputs: string[]  // always an array, never undefined
}
