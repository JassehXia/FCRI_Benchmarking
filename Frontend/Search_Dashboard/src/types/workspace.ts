import type { ComponentType } from 'react'

export type WindowId =
  | 'insights'
  | 'winloss'
  | 'pricetier'
  | 'specsheet'
  | 'table'
  | 'raw'
  | 'builder'
  | 'graphdashboard'
  | 'database'
  | 'verbatims'

export interface WindowConfig {
  // Insights presets
  maker?: string
  model?: string
  segment?: string
  year?: string
  // Win / Loss presets
  targetModelPattern?: string
  compModelPattern?: string
  // Graph presets
  graphX?: string
  graphY?: string
  graphKind?: 'bar' | 'line' | 'pie'
  graphSort?: 'alphabetical-asc' | 'alphabetical-desc' | 'value-asc' | 'value-desc'
  graphCars?: string[]
  graphSessionId?: number
  // Data Table & Raw Data presets
  manufacturer?: string
  feature?: string
  searchTerm?: string
  // Verbatims presets
  topic?: string
  sentiment?: string
}

export type TabItem = {
  id: WindowId
  title: string
  Icon: ComponentType<{ className?: string }>
  shortcut?: string
  description?: string
  badge?: string
  presetConfig?: WindowConfig
}

export type SplitMode = 'none' | 'horizontal' | 'vertical'

export type ActivityId = 'chat' | 'filters' | 'explorer' | 'evidence'

export type BottomPanelTab = 'evidence' | 'health' | 'terminal'
