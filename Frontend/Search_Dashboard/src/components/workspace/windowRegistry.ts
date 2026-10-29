import { BarChart3, Binary, Columns2, Database, DollarSign, FileText, LineChart, MessageSquareQuote, Rows2, Sheet, Table2, Trophy } from 'lucide-react'
import type { TabItem } from '../../types/workspace'

export const ALL_WINDOWS: TabItem[] = [
  {
    id: 'insights',
    title: 'Executive Overview',
    Icon: BarChart3,
    shortcut: 'Ctrl+1',
    description: 'C-Suite intelligence & market adoption curves',
    badge: 'Industry Benchmark',
    presetConfig: { maker: '', year: '2025' },
  },
  {
    id: 'winloss',
    title: 'Win / Loss Benchmark',
    Icon: Trophy,
    shortcut: 'Ctrl+2',
    description: 'CR-V Sport Touring vs RAV4 Limited head-to-head scorecard',
    badge: 'CR-V vs RAV4',
    presetConfig: { targetModelPattern: 'cr-v', compModelPattern: 'rav4' },
  },
  {
    id: 'pricetier',
    title: 'Price Tier Matrix',
    Icon: DollarSign,
    shortcut: 'Ctrl+3',
    description: 'Feature penetration across MSRP brackets ($30k-$65k+)',
    badge: 'All Segments',
    presetConfig: { maker: '' },
  },
  {
    id: 'specsheet',
    title: 'Trim Spec Deep Dive',
    Icon: FileText,
    shortcut: 'Ctrl+4',
    description: 'Granular trim-by-trim seat adjustment specs & power tiers',
    badge: 'Honda CR-V',
    presetConfig: { maker: 'Honda', model: 'CR-V' },
  },
  {
    id: 'table',
    title: 'Data Matrix',
    Icon: Table2,
    shortcut: 'Ctrl+5',
    description: 'Compare all seating features side by side with dealer audit quotes',
    badge: 'Full Spec Sheet',
    presetConfig: { manufacturer: 'Toyota', feature: '' },
  },
  {
    id: 'raw',
    title: 'Raw Data Explorer',
    Icon: Database,
    shortcut: 'Ctrl+8',
    description: 'Inspect live Supabase 2025_data records, JSON, and CSV export',
    badge: 'Supabase Live',
    presetConfig: { searchTerm: '' },
  },
  {
    id: 'builder',
    title: 'Graph Studio',
    Icon: LineChart,
    shortcut: 'Ctrl+6',
    description: 'Side-by-side vehicle comparison: CR-V vs RAV4 vs Forester vs Tucson',
    badge: '4-Car Shootout',
    presetConfig: {
      graphX: 'model',
      graphY: 'msrp',
      graphKind: 'bar',
      graphSort: 'value-desc',
      graphCars: ['CR-V', 'RAV4', 'Forester', 'Tucson'],
    },
  },
  {
    id: 'graphdashboard',
    title: 'Data Isolation',
    Icon: LineChart,
    shortcut: 'Ctrl+9',
    description: 'Focus on parts of the data as sub data sets, compare them, and graph the results',
    badge: 'Sub Data Sets',
  },
  {
    id: 'database',
    title: 'Database',
    Icon: Sheet,
    description: 'Spreadsheet of every collected record; create sections to build graphs',
    badge: 'All Records',
  },
  {
    id: 'verbatims',
    title: 'Voice of Customer',
    Icon: MessageSquareQuote,
    shortcut: 'Ctrl+7',
    description: 'Driver seat complaints, cushion firmness, and ergonomic feedback',
    badge: 'Pain Points',
    presetConfig: { sentiment: 'negative', topic: 'cushion' },
  },
]

export interface PresetLaunchCard {
  id: WindowId
  title: string
  subtitle: string
  badge: string
  tagColor: string
  Icon: TabItem['Icon']
  preset: import('../../types/workspace').WindowConfig
}

export const PRESET_LAUNCH_CARDS: PresetLaunchCard[] = [
  {
    id: 'winloss',
    title: 'CR-V vs RAV4 Win / Loss Benchmark',
    subtitle: 'Evaluate 22 seating features head-to-head between CR-V Sport Touring and RAV4 Limited.',
    badge: 'Head-to-Head',
    tagColor: 'bg-amber-500/10 text-amber-400 border-amber-500/30',
    Icon: Trophy,
    preset: { targetModelPattern: 'cr-v', compModelPattern: 'rav4' },
  },
  {
    id: 'builder',
    title: '4-Way Compact SUV Shootout',
    subtitle: 'Graph MSRP vs seat feature richness across CR-V, RAV4, Forester, and Tucson.',
    badge: 'Graph Studio',
    tagColor: 'bg-blue-500/10 text-blue-400 border-blue-500/30',
    Icon: LineChart,
    preset: {
      graphX: 'model',
      graphY: 'msrp',
      graphKind: 'bar',
      graphSort: 'value-desc',
      graphCars: ['CR-V', 'RAV4', 'Forester', 'Tucson'],
    },
  },
  {
    id: 'pricetier',
    title: 'Price Tier Penetration Matrix',
    subtitle: 'Feature adoption curves across entry (<$30k), volume, and luxury ($65k+) brackets.',
    badge: 'Pricing Intelligence',
    tagColor: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
    Icon: DollarSign,
    preset: { maker: '' },
  },
  {
    id: 'specsheet',
    title: 'Honda CR-V Seating Spec Deep Dive',
    subtitle: 'Inspect lumbar, power slide, cushion tilt, and thermal specs on CR-V trims.',
    badge: 'Deep Dive',
    tagColor: 'bg-purple-500/10 text-purple-400 border-purple-500/30',
    Icon: FileText,
    preset: { maker: 'Honda', model: 'CR-V' },
  },
  {
    id: 'table',
    title: 'Toyota Seating Features Audit Grid',
    subtitle: 'Browse Toyota trim matrix with official manufacturer brochures and audit proof quotes.',
    badge: 'Audit Citations',
    tagColor: 'bg-indigo-500/10 text-indigo-400 border-indigo-500/30',
    Icon: Table2,
    preset: { manufacturer: 'Toyota' },
  },
  {
    id: 'verbatims',
    title: 'Seat Cushion Pain Points & Complaints',
    subtitle: 'Review driver feedback on seat numbness, thigh support deficit, and bolster fatigue.',
    badge: 'Driver Voice',
    tagColor: 'bg-rose-500/10 text-rose-400 border-rose-500/30',
    Icon: MessageSquareQuote,
    preset: { sentiment: 'negative', topic: 'cushion' },
  },
  {
    id: 'insights',
    title: 'Executive Market Overview',
    subtitle: 'Comprehensive 6-chart deck covering thermal penetration, trim walk, and adoption.',
    badge: 'C-Suite Deck',
    tagColor: 'bg-sky-500/10 text-sky-400 border-sky-500/30',
    Icon: BarChart3,
    preset: { year: '2025' },
  },
  {
    id: 'raw',
    title: 'Supabase 2025_data Records Explorer',
    subtitle: 'Direct tabular query interface to all 710+ extracted vehicle records with JSON inspection.',
    badge: 'Live Data',
    tagColor: 'bg-teal-500/10 text-teal-400 border-teal-500/30',
    Icon: Database,
    preset: { searchTerm: '' },
  },
]

export const MENUS = ['File', 'View', 'Terminal', 'Help'] as const
export type MenuName = typeof MENUS[number]
