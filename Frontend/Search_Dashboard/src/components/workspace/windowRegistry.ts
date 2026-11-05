import { BarChart3, Binary, Columns2, Database, DollarSign, Image, LineChart, MessageSquareQuote, Rows2, Trophy } from 'lucide-react'
import type { TabItem, WindowId } from '../../types/workspace'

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
    title: 'Feature Entry Prices',
    Icon: DollarSign,
    shortcut: 'Ctrl+3',
    description: 'Cheapest trim with each seat feature: standard, power, or option',
    badge: 'All Segments',
    presetConfig: { maker: '' },
  },
  {
    id: 'raw',
    title: 'Database',
    Icon: Database,
    shortcut: 'Ctrl+8',
    description: 'Every collected record, all years: search, filter, edit, export, and graph',
    badge: 'All Records',
    presetConfig: { searchTerm: '' },
  },
  {
    id: 'graphdashboard',
    title: 'Graphs',
    Icon: LineChart,
    shortcut: 'Ctrl+9',
    description: 'Build graphs from parts of the data and compare them',
    badge: 'Graphs',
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
  {
    id: 'pictures',
    title: 'Feature Pictures',
    Icon: Image,
    description: 'Every seat feature picture found so far, by picture group',
    badge: 'Pictures',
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
    id: 'pricetier',
    title: 'Feature Entry Prices',
    subtitle: 'The cheapest trim that has each seat feature standard, as power, or as an option.',
    badge: 'Pricing Intelligence',
    tagColor: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
    Icon: DollarSign,
    preset: { maker: '' },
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
    title: 'FCRI Database',
    subtitle: 'Every collected vehicle record across all years, for searching, inspection and editing.',
    badge: 'Live Data',
    tagColor: 'bg-teal-500/10 text-teal-400 border-teal-500/30',
    Icon: Database,
    preset: { searchTerm: '' },
  },
]

export const MENUS = ['View'] as const
export type MenuName = typeof MENUS[number]
