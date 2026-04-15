export type TriggerType = 'cron' | 'file_event'

export interface CronConfig {
  expression: string       // e.g. "0 9 * * 1"
  timezone?: string        // e.g. "Asia/Shanghai"
}

export interface FileEventConfig {
  watchPath: string
  events: Array<'add' | 'change' | 'unlink'>
  pattern?: string         // glob filter, e.g. "*.pdf"
  debounce?: number        // ms, default 2000
}

export interface Trigger {
  id: string
  name: string
  type: TriggerType
  config: CronConfig | FileEventConfig
  workflowTemplateId: string | null
  enabled: boolean
  lastRunAt: number | null
  nextRunAt: number | null
  createdAt: number
  updatedAt: number
}
