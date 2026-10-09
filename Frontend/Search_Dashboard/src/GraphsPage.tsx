import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import {
  BarChart3,
  LineChart,
  PieChart,
  Bookmark,
  Printer,
  Sparkles,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Info,
  Car,
  Plus,
  X,
  Search,
  Check,
} from 'lucide-react'
import { fullLabel, isAvailable, isFeatureKey, valueText, type Row } from './features'

const ChartView = lazy(() => import('./ChartView'))

type FeatureRow = Row
type ChartKind = 'bar' | 'line' | 'pie'
type ChartSort = 'alphabetical-asc' | 'alphabetical-desc' | 'value-asc' | 'value-desc'

const FIELD_LABELS: Record<string, string> = {
  // Vehicle Identity & Dimensions
  maker: 'Make / Manufacturer',
  model: 'Model Name',
  my: 'Model Year',
  trim: 'Grade / Trim Level',
  pt: 'Powertrain (Gas, Hybrid, EV, PHEV)',
  class: 'Vehicle Class / Segment',
  msrp: 'Starting MSRP ($ USD)',
  positions: 'Seating Capacity (Positions)',
  optional_positions: 'Optional Seating Capacity',
  trim_matl: 'Seat Upholstery Material',
  total_weight: 'Total Seating Mass (kg)',
  __count: 'Vehicle / Trim Count',

  // Driver Seat Architecture (DR)
  dr_slide: 'Driver Fore/Aft Slide Adjustment',
  dr_recline: 'Driver Seatback Recline Adjustment',
  dr_height: 'Driver Vertical Height Adjustment',
  dr_tilt: 'Driver Seat Cushion Tilt',
  dr_lumbar: 'Driver Power Lumbar Support',
  dr_cush_ext: 'Driver Thigh Cushion Length Extension',
  dr_bolster_adj: 'Driver Side Bolster Adjustment',
  dr_memory: 'Driver Seat Position Memory',
  dr_memory_position_count: 'Driver Memory Presets Count',
  dr_massage: 'Driver Multi-Contour Massage',
  dr_other: 'Driver Other Seat Features',
  dr_wt: 'Driver Seat Assembly Mass (kg)',

  // Front Passenger Seat Architecture (AS)
  as_slide: 'Passenger Fore/Aft Slide Adjustment',
  as_recline: 'Passenger Seatback Recline Adjustment',
  as_height: 'Passenger Vertical Height Adjustment',
  as_tilt: 'Passenger Cushion Tilt Adjustment',
  as_lumbar: 'Passenger Power Lumbar Support',
  as_cush_ext: 'Passenger Thigh Cushion Extension',
  as_bolster_adj: 'Passenger Side Bolster Adjustment',
  as_memory: 'Passenger Seat Position Memory',
  as_memory_position_count: 'Passenger Memory Presets Count',
  as_massage: 'Passenger Multi-Contour Massage',
  as_other: 'Passenger Other Seat Features',
  as_wt: 'Passenger Seat Assembly Mass (kg)',

  // Front Row Thermal & Electronics (FR)
  fr_heat: 'Front Heated Seats (Driver & Passenger)',
  fr_avs: 'Front Ventilated / Cooled Seats',
  fr_hr_speaker: 'Headrest Integrated Audio Speakers',
  fr_haptics: 'Driver Safety Haptic Feedback',
  fr_res: 'Rear Entertainment Display System',

  // Second Row Versatility & Comfort (MID)
  mid_arrangement: '2nd Row Seating Layout (Bench vs Captains)',
  mid_option_arrangement: '2nd Row Optional Layout Arrangement',
  mid_recline: '2nd Row Multi-Stage Seatback Recline',
  mid_slide: '2nd Row Fore/Aft Slide Adjustment',
  mid_f_d: '2nd Row 60/40 Split Fold-Flat Mechanism',
  mid_walk_in: '2nd Row One-Touch Walk-In Access',
  mid_walk_in_type: '2nd Row Walk-In Mechanism Type',
  mid_row_removable: '2nd Row Removable Seating Assembly',
  mid_ctr_removable: '2nd Row Removable Center Jump Seat',
  mid_remote_fold: '2nd Row Remote Power Fold Function',
  mid_remote_raise: '2nd Row Remote Power Raise Function',
  mid_heat: '2nd Row Outboard Heated Seats',
  mid_avs: '2nd Row Outboard Ventilated Seats',
  mid_massage: '2nd Row Executive Massage Seats',
  mid_zero_g: '2nd Row Zero-Gravity Articulation',
  mid_ottoman: '2nd Row Power Leg Ottoman Rest',
  mid_other: '2nd Row Other Versatility Features',
  mid_row_wt: '2nd Row Total Assembly Mass (kg)',

  // Third Row Versatility & Comfort (RR)
  rr_arrangement: '3rd Row Seating Layout (50/50 vs 60/40)',
  rr_passengers: '3rd Row Passenger Capacity Count',
  rr_recline: '3rd Row Seatback Recline Function',
  rr_remote_fold: '3rd Row Remote Power Fold Function',
  rr_remote_raise: '3rd Row Remote Power Raise Function',
  rr_heat: '3rd Row Heated Seats',
  rr_avs: '3rd Row Ventilated Seats',
  rr_massage: '3rd Row Massage Function',
  rr_other: '3rd Row Other Features',
  rr_row_wt: '3rd Row Total Assembly Mass (kg)',
}

function getColumnLabel(key: string): string {
  if (FIELD_LABELS[key]) return FIELD_LABELS[key]
  const fl = fullLabel(key)
  if (fl && fl !== key) return fl
  return key.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
}

const X_AXIS_STATIC_GROUPS = [
  {
    group: 'Vehicle Identity & Classification',
    options: [
      { key: 'specific_car', label: 'Specific Vehicle & Trim (Individual Cars)' },
      { key: 'maker', label: 'Make / Manufacturer' },
      { key: 'model', label: 'Model Name' },
      { key: 'my', label: 'Model Year' },
      { key: 'class', label: 'Vehicle Class / Segment' },
      { key: 'pt', label: 'Powertrain (Gas, Hybrid, EV, PHEV)' },
      { key: 'trim_matl', label: 'Seat Upholstery Material' },
      { key: 'positions', label: 'Seating Capacity Count' },
    ],
  },
  {
    group: 'Driver Seat Architecture (DR)',
    options: [
      { key: 'dr_slide', label: 'Driver Fore/Aft Slide' },
      { key: 'dr_recline', label: 'Driver Seatback Recline' },
      { key: 'dr_height', label: 'Driver Vertical Height Adjust' },
      { key: 'dr_tilt', label: 'Driver Cushion Tilt' },
      { key: 'dr_lumbar', label: 'Driver Power Lumbar' },
      { key: 'dr_cush_ext', label: 'Driver Cushion Extension' },
      { key: 'dr_bolster_adj', label: 'Driver Bolster Adjustment' },
      { key: 'dr_memory', label: 'Driver Position Memory' },
      { key: 'dr_massage', label: 'Driver Massage System' },
      { key: 'dr_other', label: 'Driver Other Features' },
    ],
  },
  {
    group: 'Front Passenger Architecture (AS)',
    options: [
      { key: 'as_slide', label: 'Passenger Fore/Aft Slide' },
      { key: 'as_recline', label: 'Passenger Seatback Recline' },
      { key: 'as_height', label: 'Passenger Height Adjust' },
      { key: 'as_tilt', label: 'Passenger Cushion Tilt' },
      { key: 'as_lumbar', label: 'Passenger Power Lumbar' },
      { key: 'as_cush_ext', label: 'Passenger Cushion Extension' },
      { key: 'as_bolster_adj', label: 'Passenger Bolster Adjustment' },
      { key: 'as_memory', label: 'Passenger Position Memory' },
      { key: 'as_massage', label: 'Passenger Massage System' },
      { key: 'as_other', label: 'Passenger Other Features' },
    ],
  },
  {
    group: 'Front Row Thermal & Electronics (FR)',
    options: [
      { key: 'fr_heat', label: 'Front Heated Seats' },
      { key: 'fr_avs', label: 'Front Ventilated / Cooled Seats' },
      { key: 'fr_hr_speaker', label: 'Headrest Integrated Speakers' },
      { key: 'fr_haptics', label: 'Safety Haptic Feedback' },
      { key: 'fr_res', label: 'Rear Entertainment System' },
    ],
  },
  {
    group: '2nd Row Versatility & Comfort (MID)',
    options: [
      { key: 'mid_arrangement', label: '2nd Row Layout Arrangement' },
      { key: 'mid_recline', label: '2nd Row Multi-Stage Recline' },
      { key: 'mid_slide', label: '2nd Row Fore/Aft Slide' },
      { key: 'mid_f_d', label: '2nd Row 60/40 Fold-Flat' },
      { key: 'mid_walk_in', label: '2nd Row One-Touch Walk-In' },
      { key: 'mid_walk_in_type', label: '2nd Row Walk-In Type' },
      { key: 'mid_row_removable', label: '2nd Row Removable Row' },
      { key: 'mid_ctr_removable', label: '2nd Row Removable Center Seat' },
      { key: 'mid_remote_fold', label: '2nd Row Remote Power Fold' },
      { key: 'mid_remote_raise', label: '2nd Row Remote Power Raise' },
      { key: 'mid_heat', label: '2nd Row Heated Outboard' },
      { key: 'mid_avs', label: '2nd Row Ventilated Seats' },
      { key: 'mid_massage', label: '2nd Row Massage System' },
      { key: 'mid_zero_g', label: '2nd Row Zero-Gravity' },
      { key: 'mid_ottoman', label: '2nd Row Leg Ottoman' },
      { key: 'mid_other', label: '2nd Row Other Features' },
    ],
  },
  {
    group: '3rd Row Versatility & Comfort (RR)',
    options: [
      { key: 'rr_arrangement', label: '3rd Row Layout Arrangement' },
      { key: 'rr_recline', label: '3rd Row Seatback Recline' },
      { key: 'rr_remote_fold', label: '3rd Row Remote Power Fold' },
      { key: 'rr_remote_raise', label: '3rd Row Remote Power Raise' },
      { key: 'rr_heat', label: '3rd Row Heated Seats' },
      { key: 'rr_avs', label: '3rd Row Ventilated Seats' },
      { key: 'rr_massage', label: '3rd Row Massage Function' },
      { key: 'rr_other', label: '3rd Row Other Features' },
    ],
  },
]

const Y_AXIS_STATIC_GROUPS = [
  {
    group: 'Numerical Measurements, Prices & Weights',
    options: [
      { key: 'msrp', label: 'Starting MSRP ($ USD)' },
      { key: '__count', label: 'Vehicle / Trim Count' },
      { key: 'total_weight', label: 'Total Seating Mass (kg)' },
      { key: 'dr_wt', label: 'Driver Seat Assembly Mass (kg)' },
      { key: 'as_wt', label: 'Passenger Seat Assembly Mass (kg)' },
      { key: 'mid_row_wt', label: '2nd Row Assembly Mass (kg)' },
      { key: 'rr_row_wt', label: '3rd Row Assembly Mass (kg)' },
      { key: 'positions', label: 'Seating Capacity Count' },
      { key: 'dr_memory_position_count', label: 'Driver Memory Positions Count' },
      { key: 'as_memory_position_count', label: 'Passenger Memory Positions Count' },
      { key: 'rr_passengers', label: '3rd Row Passenger Capacity' },
    ],
  },
  {
    group: 'Driver Seat Feature Availability Rate (%)',
    options: [
      { key: 'dr_slide', label: 'Driver Power Slide (%)' },
      { key: 'dr_recline', label: 'Driver Power Recline (%)' },
      { key: 'dr_height', label: 'Driver Vertical Height Adjust (%)' },
      { key: 'dr_tilt', label: 'Driver Cushion Tilt (%)' },
      { key: 'dr_lumbar', label: 'Driver Power Lumbar (%)' },
      { key: 'dr_cush_ext', label: 'Driver Cushion Extension (%)' },
      { key: 'dr_bolster_adj', label: 'Driver Bolster Adjustment (%)' },
      { key: 'dr_memory', label: 'Driver Position Memory (%)' },
      { key: 'dr_massage', label: 'Driver Massage System (%)' },
      { key: 'dr_other', label: 'Driver Other Features (%)' },
    ],
  },
  {
    group: 'Front Passenger Feature Availability Rate (%)',
    options: [
      { key: 'as_slide', label: 'Passenger Power Slide (%)' },
      { key: 'as_recline', label: 'Passenger Power Recline (%)' },
      { key: 'as_height', label: 'Passenger Height Adjust (%)' },
      { key: 'as_tilt', label: 'Passenger Cushion Tilt (%)' },
      { key: 'as_lumbar', label: 'Passenger Power Lumbar (%)' },
      { key: 'as_cush_ext', label: 'Passenger Cushion Extension (%)' },
      { key: 'as_bolster_adj', label: 'Passenger Bolster Adjustment (%)' },
      { key: 'as_memory', label: 'Passenger Position Memory (%)' },
      { key: 'as_massage', label: 'Passenger Massage System (%)' },
      { key: 'as_other', label: 'Passenger Other Features (%)' },
    ],
  },
  {
    group: 'Thermal & Acoustics Availability Rate (%)',
    options: [
      { key: 'fr_heat', label: 'Front Heated Seats (%)' },
      { key: 'fr_avs', label: 'Front Ventilated / Cooled Seats (%)' },
      { key: 'mid_heat', label: '2nd Row Heated Seats (%)' },
      { key: 'mid_avs', label: '2nd Row Ventilated Seats (%)' },
      { key: 'rr_heat', label: '3rd Row Heated Seats (%)' },
      { key: 'rr_avs', label: '3rd Row Ventilated Seats (%)' },
      { key: 'fr_hr_speaker', label: 'Headrest Integrated Speakers (%)' },
      { key: 'fr_haptics', label: 'Safety Haptic Feedback (%)' },
      { key: 'fr_res', label: 'Rear Entertainment System (%)' },
    ],
  },
  {
    group: '2nd Row Versatility Availability Rate (%)',
    options: [
      { key: 'mid_recline', label: '2nd Row Multi-Stage Recline (%)' },
      { key: 'mid_slide', label: '2nd Row Fore/Aft Slide (%)' },
      { key: 'mid_f_d', label: '2nd Row 60/40 Fold-Flat (%)' },
      { key: 'mid_walk_in', label: '2nd Row Walk-In Access (%)' },
      { key: 'mid_remote_fold', label: '2nd Row Remote Power Fold (%)' },
      { key: 'mid_remote_raise', label: '2nd Row Remote Power Raise (%)' },
      { key: 'mid_massage', label: '2nd Row Massage System (%)' },
      { key: 'mid_zero_g', label: '2nd Row Zero-Gravity (%)' },
      { key: 'mid_ottoman', label: '2nd Row Leg Ottoman (%)' },
      { key: 'mid_row_removable', label: '2nd Row Removable Row (%)' },
      { key: 'mid_ctr_removable', label: '2nd Row Removable Center Seat (%)' },
    ],
  },
  {
    group: '3rd Row Versatility Availability Rate (%)',
    options: [
      { key: 'rr_recline', label: '3rd Row Seatback Recline (%)' },
      { key: 'rr_remote_fold', label: '3rd Row Remote Power Fold (%)' },
      { key: 'rr_remote_raise', label: '3rd Row Remote Power Raise (%)' },
      { key: 'rr_massage', label: '3rd Row Massage Function (%)' },
    ],
  },
]

const QUICK_PRESETS = [
  { label: 'CR-V vs Competitors', x: 'specific_car', y: 'msrp', kind: 'bar' as ChartKind, sort: 'value-desc' as ChartSort, cars: ['CR-V', 'RAV4', 'Forester', 'Tucson'] },
  { label: 'MSRP by Make', x: 'maker', y: 'msrp', kind: 'bar' as ChartKind, sort: 'value-desc' as ChartSort },
  { label: 'MSRP over Model Years', x: 'my', y: 'msrp', kind: 'line' as ChartKind, sort: 'alphabetical-asc' as ChartSort },
  { label: 'Vehicle Class Share', x: 'class', y: '__count', kind: 'pie' as ChartKind, sort: 'value-desc' as ChartSort },
  { label: 'Driver Seat Weight by Class', x: 'class', y: 'dr_wt', kind: 'bar' as ChartKind, sort: 'value-desc' as ChartSort },
  { label: 'Ventilated Seats Adoption by Make', x: 'maker', y: 'fr_avs', kind: 'bar' as ChartKind, sort: 'value-desc' as ChartSort },
  { label: 'Passenger Power Lumbar by Make', x: 'maker', y: 'as_lumbar', kind: 'bar' as ChartKind, sort: 'value-desc' as ChartSort },
]

function trimKey(r: Row): string {
  return `${r.maker ?? ''}___${r.model ?? ''}___${r.trim ?? ''}___${r.pt ?? ''}___${r.my ?? ''}`
}

export default function GraphsPage({
  rows: initialRows,
  onHome,
  initialXAxis,
  initialYAxis,
  initialChartKind,
  initialChartSort,
  initialCars,
}: {
  rows?: Row[]
  onHome?: () => void
  initialXAxis?: string
  initialYAxis?: string
  initialChartKind?: ChartKind
  initialChartSort?: ChartSort
  initialCars?: string[]
}) {
  const [internalRows, setInternalRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  // If initialRows provided by parent workspace, use it; otherwise fetch
  useEffect(() => {
    if (initialRows && initialRows.length > 0) {
      setInternalRows(initialRows)
      return
    }
    const controller = new AbortController()
    ;(async () => {
      try {
        setLoading(true)
        const all: Row[] = []
        for (;;) {
          const res = await fetch(`/api/features?offset=${all.length}&limit=500`, { signal: controller.signal })
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          const page = (await res.json()).rows as Row[]
          if (!Array.isArray(page) || !page.length) break
          all.push(...page)
        }
        setInternalRows(all)
      } catch (e) {
        if (!controller.signal.aborted) setError(String(e))
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    })()
    return () => controller.abort()
  }, [initialRows])

  const rows = initialRows && initialRows.length > 0 ? initialRows : internalRows

  // Core Chart State
  const [chartKind, setChartKind] = useState<ChartKind>(initialChartKind ?? 'bar')
  const [xAxis, setXAxis] = useState<string>(initialXAxis ?? (initialCars?.length ? 'specific_car' : 'maker'))
  const [yAxis, setYAxis] = useState<string>(initialYAxis ?? 'msrp')
  const [chartSort, setChartSort] = useState<ChartSort>(initialChartSort ?? 'value-desc')
  const [selectedMake, setSelectedMake] = useState<string>('')
  const [showTrendLine, setShowTrendLine] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)

  // Specific Car Selection State
  const [selectedCarKeys, setSelectedCarKeys] = useState<string[]>([])
  const [showCarPickerModal, setShowCarPickerModal] = useState(false)
  const [carSearchQuery, setCarSearchQuery] = useState('')
  const [carPickerMakeFilter, setCarPickerMakeFilter] = useState('')

  // If initialCars preset passed, populate car keys
  useEffect(() => {
    if (initialCars && initialCars.length > 0 && rows.length > 0) {
      const matched = initialCars.map(carName => {
        const found = rows.find(r => new RegExp(carName, 'i').test(String(r.model)))
        return found ? trimKey(found) : null
      }).filter(Boolean) as string[]
      if (matched.length > 0) {
        setSelectedCarKeys(matched)
        setXAxis('specific_car')
      }
    } else if (!initialCars || initialCars.length === 0) {
      setSelectedCarKeys([])
    }
  }, [initialCars, rows])

  useEffect(() => {
    if (initialXAxis !== undefined) setXAxis(initialXAxis)
  }, [initialXAxis])

  useEffect(() => {
    if (initialYAxis !== undefined) setYAxis(initialYAxis)
  }, [initialYAxis])

  useEffect(() => {
    if (initialChartKind !== undefined) setChartKind(initialChartKind)
  }, [initialChartKind])

  useEffect(() => {
    if (initialChartSort !== undefined) setChartSort(initialChartSort)
  }, [initialChartSort])

  // Unique makers list
  const makes = useMemo(() => {
    return Array.from(new Set(rows.map(r => String(r.maker ?? '')).filter(Boolean))).sort()
  }, [rows])

  // Discover all distinct keys from rows dynamically to ensure 100% extraction coverage
  const allRowKeys = useMemo(() => {
    const keys = new Set<string>()
    rows.forEach(r => {
      Object.keys(r).forEach(k => {
        if (k !== 'provenance' && k !== 'id' && k !== 'created_at' && k !== 'updated_at') {
          keys.add(k)
        }
      })
    })
    return Array.from(keys)
  }, [rows])

  // Build complete X-Axis Groups including dynamically discovered columns
  const xAxisGroups = useMemo(() => {
    const knownKeys = new Set(X_AXIS_STATIC_GROUPS.flatMap(g => g.options.map(o => o.key)))
    const extraKeys = allRowKeys.filter(k => !knownKeys.has(k))

    if (extraKeys.length === 0) return X_AXIS_STATIC_GROUPS

    return [
      ...X_AXIS_STATIC_GROUPS,
      {
        group: 'Additional Extracted Columns',
        options: extraKeys.map(k => ({
          key: k,
          label: getColumnLabel(k),
        })),
      },
    ]
  }, [allRowKeys])

  // Build complete Y-Axis Groups including dynamically discovered columns
  const yAxisGroups = useMemo(() => {
    const knownKeys = new Set(Y_AXIS_STATIC_GROUPS.flatMap(g => g.options.map(o => o.key)))
    const extraKeys = allRowKeys.filter(k => !knownKeys.has(k))

    if (extraKeys.length === 0) return Y_AXIS_STATIC_GROUPS

    return [
      ...Y_AXIS_STATIC_GROUPS,
      {
        group: 'Additional Extracted Metrics (%)',
        options: extraKeys.map(k => ({
          key: k,
          label: `${getColumnLabel(k)} (%)`,
        })),
      },
    ]
  }, [allRowKeys])

  // Filtered rows for graphing
  const filteredRows = useMemo(() => {
    if (selectedCarKeys.length > 0) {
      return rows.filter(r => selectedCarKeys.includes(trimKey(r)))
    }
    if (!selectedMake) return rows
    return rows.filter(r => String(r.maker ?? '').toLowerCase() === selectedMake.toLowerCase())
  }, [rows, selectedCarKeys, selectedMake])

  // Helper for metric value extraction
  function extractValue(row: FeatureRow, metric: string): number | null {
    if (metric === '__count') return 1
    const raw = row[metric]
    if (raw == null) return null
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null
    const str = String(raw).trim()
    if (!str) return null
    const cleaned = str.replace(/[$,]/g, '')
    const num = Number(cleaned)
    if (!Number.isNaN(num) && Number.isFinite(num) && cleaned !== '') {
      return num
    }
    // For feature columns (e.g. fr_heat, dr_lumbar, etc.), calculate percentage availability
    // Standard / Power = 100%, Optional = 50%, Not Available = 0%
    const text = str.toUpperCase()
    if (text === 'O' || text === 'PWR' || text === 'STANDARD' || text === 'YES' || text === 'STD') return 100
    if (text.includes('OPT') || text === 'OPTION') return 50
    return isAvailable(row, metric) ? 100 : 0
  }

  // Aggregate Data for Chart
  const chartData = useMemo(() => {
    const grouped = new Map<string, FeatureRow[]>()
    filteredRows.forEach(row => {
      const category = xAxis === 'specific_car'
        ? `${row.maker ?? ''} ${row.model ?? ''} ${row.trim ?? ''}`.trim()
        : xAxis
          ? (isFeatureKey(xAxis) ? valueText(row, xAxis) : String(row[xAxis] ?? '—'))
          : '—'
      if (category && category !== '—' && category !== 'null' && category !== 'undefined') {
        grouped.set(category, [...(grouped.get(category) ?? []), row])
      }
    })

    const points = [...grouped.entries()].map(([category, categoryRows]) => {
      const point: Record<string, string | number> = { category }
      if (yAxis === '__count') {
        point.__count = categoryRows.length
      } else if (yAxis) {
        const values = categoryRows.map(row => extractValue(row, yAxis)).filter((v): v is number => v != null)
        if (values.length) {
          const avg = values.reduce((sum, v) => sum + v, 0) / values.length
          point[yAxis] = Math.round(avg * 10) / 10
        } else {
          point[yAxis] = 0
        }
      }
      return point
    })

    // Sort
    if (chartSort === 'alphabetical-asc' || chartSort === 'alphabetical-desc') {
      points.sort((a, b) => {
        const ord = String(a.category).localeCompare(String(b.category), undefined, { numeric: true })
        return chartSort === 'alphabetical-asc' ? ord : -ord
      })
    } else if (chartSort === 'value-asc' || chartSort === 'value-desc') {
      points.sort((a, b) => {
        const valA = Number(a[yAxis] ?? 0)
        const valB = Number(b[yAxis] ?? 0)
        return chartSort === 'value-asc' ? valA - valB : valB - valA
      })
    }

    return points
  }, [filteredRows, xAxis, yAxis, chartSort])

  // Summary Metrics
  const summaryStats = useMemo(() => {
    if (!chartData.length) return null
    const values = chartData.map(p => Number(p[yAxis] ?? 0))
    const maxVal = Math.max(...values)
    const minVal = Math.min(...values)
    const avgVal = Math.round(values.reduce((s, v) => s + v, 0) / values.length)
    const maxItem = chartData.find(p => Number(p[yAxis]) === maxVal)
    const minItem = chartData.find(p => Number(p[yAxis]) === minVal)

    return {
      count: chartData.length,
      max: { val: maxVal, label: String(maxItem?.category ?? '') },
      min: { val: minVal, label: String(minItem?.category ?? '') },
      avg: avgVal,
    }
  }, [chartData, yAxis])

  // Descriptive Labels
  const xAxisLabel = useMemo(() => {
    if (xAxis === 'specific_car') return 'Specific Vehicle & Trim'
    return getColumnLabel(xAxis)
  }, [xAxis])

  const yAxisLabel = useMemo(() => {
    if (yAxis === '__count') return 'Vehicle / Trim Count'
    const lbl = getColumnLabel(yAxis)
    if (yAxis.endsWith('_wt') || yAxis === 'total_weight') return `${lbl} (kg)`
    if (yAxis === 'msrp') return `${lbl}`
    if (yAxis.endsWith('_count') || yAxis === 'positions' || yAxis === 'rr_passengers') return `${lbl}`
    if (yAxis.startsWith('dr_') || yAxis.startsWith('as_') || yAxis.startsWith('fr_') || yAxis.startsWith('mid_') || yAxis.startsWith('rr_')) {
      return `${lbl} Availability (%)`
    }
    return lbl
  }, [yAxis])

  // Trims available for car picker modal
  const availablePickerTrims = useMemo(() => {
    return rows.filter(r => {
      if (carPickerMakeFilter && String(r.maker ?? '').toLowerCase() !== carPickerMakeFilter.toLowerCase()) return false
      if (carSearchQuery) {
        const q = carSearchQuery.toLowerCase()
        const text = `${r.maker} ${r.model} ${r.trim} ${r.pt} ${r.my}`.toLowerCase()
        return text.includes(q)
      }
      return true
    })
  }, [rows, carPickerMakeFilter, carSearchQuery])

  function handleToggleCar(key: string) {
    setSelectedCarKeys(prev => {
      if (prev.includes(key)) {
        return prev.filter(k => k !== key)
      } else {
        const next = [...prev, key]
        if (next.length > 0 && xAxis !== 'specific_car') {
          setXAxis('specific_car')
        }
        return next
      }
    })
  }

  function handleSavePreset() {
    const preset = {
      name: `Graph: ${yAxisLabel} by ${xAxisLabel} (${chartKind})`,
      config: { chartKind, xAxis, yAxis, chartSort, selectedMake, selectedCarKeys },
      date: new Date().toISOString(),
    }
    const existing = JSON.parse(localStorage.getItem('fcri_saved_views') || '[]')
    localStorage.setItem('fcri_saved_views', JSON.stringify([preset, ...existing].slice(0, 15)))
    alert('Graph preset saved to local storage!')
  }

  // Pre-configured comparison packs
  function handleApplyPresetComparison(type: 'crv_comp' | 'crv_walk' | 'rav4_walk') {
    if (type === 'crv_comp') {
      const crv = rows.find(r => /cr-v/i.test(String(r.model)) && /sport touring|touring|ex-l/i.test(String(r.trim)))
      const rav4 = rows.find(r => /rav4/i.test(String(r.model)) && /limited|xle/i.test(String(r.trim)))
      const forester = rows.find(r => /forester/i.test(String(r.model)) && /touring|sport/i.test(String(r.trim)))
      const tucson = rows.find(r => /tucson/i.test(String(r.model)) && /limited/i.test(String(r.trim)))
      const picked = [crv, rav4, forester, tucson].filter(Boolean).map(r => trimKey(r!))
      setSelectedCarKeys(picked)
      setXAxis('specific_car')
      setYAxis('msrp')
      setChartKind('bar')
    } else if (type === 'crv_walk') {
      const crvTrims = rows.filter(r => /cr-v/i.test(String(r.model))).slice(0, 6).map(r => trimKey(r))
      setSelectedCarKeys(crvTrims)
      setXAxis('specific_car')
      setYAxis('msrp')
      setChartKind('bar')
    } else if (type === 'rav4_walk') {
      const rav4Trims = rows.filter(r => /rav4/i.test(String(r.model))).slice(0, 6).map(r => trimKey(r))
      setSelectedCarKeys(rav4Trims)
      setXAxis('specific_car')
      setYAxis('msrp')
      setChartKind('bar')
    }
    setShowCarPickerModal(false)
  }

  return (
    <div className="h-full overflow-y-auto bg-slate-50 text-slate-800 p-4 sm:p-6 space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <LineChart className="w-5 h-5 text-blue-600" />
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">Graph Studio</h1>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Interactive visual charting workbench with 100% feature coverage across all 75+ extracted automotive parameters.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleSavePreset}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 shadow-2xs cursor-pointer"
          >
            <Bookmark className="w-3.5 h-3.5 text-slate-500" />
            <span>Save Preset</span>
          </button>
          <button
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-black shadow-2xs cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-slate-300" />
            <span>Export / Print</span>
          </button>
        </div>
      </div>

      {/* Specific Cars Active Strip / Add Car Trigger */}
      {selectedCarKeys.length > 0 ? (
        <div className="bg-blue-50/80 border border-blue-200 rounded-xl p-3.5 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-blue-900 font-mono">
              <Car className="w-4 h-4 text-blue-600" />
              <span>Plotting {selectedCarKeys.length} Specific Vehicles Side-by-Side:</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowCarPickerModal(true)}
                className="inline-flex items-center gap-1 text-xs bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1 rounded-md font-semibold cursor-pointer shadow-2xs"
              >
                <Plus className="w-3 h-3" />
                <span>Add / Edit Cars</span>
              </button>
              <button
                onClick={() => setSelectedCarKeys([])}
                className="text-xs text-blue-700 hover:underline font-medium cursor-pointer"
              >
                Clear (Return to Market Overview)
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
            {selectedCarKeys.map(key => {
              const r = rows.find(row => trimKey(row) === key)
              const label = r ? `${r.maker} ${r.model} ${r.trim}` : key
              return (
                <span
                  key={key}
                  className="inline-flex items-center gap-1.5 text-xs bg-white text-slate-800 px-2.5 py-1 rounded-lg border border-blue-200 shadow-2xs font-medium"
                >
                  <span>{label}</span>
                  {r?.msrp && (
                    <span className="text-[10px] text-slate-400 font-mono">${Number(r.msrp).toLocaleString()}</span>
                  )}
                  <button
                    onClick={() => handleToggleCar(key)}
                    className="text-slate-400 hover:text-slate-700 p-0.5 rounded cursor-pointer"
                    title="Remove vehicle"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )
            })}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200 text-xs shadow-xs">
          <div className="flex items-center gap-2 text-slate-600">
            <Car className="w-4 h-4 text-slate-400 shrink-0" />
            <span>Currently plotting aggregated market data across all {rows.length} trims.</span>
          </div>
          <button
            onClick={() => setShowCarPickerModal(true)}
            className="inline-flex items-center gap-1.5 text-xs bg-slate-900 hover:bg-black text-white px-3 py-1.5 rounded-lg font-semibold cursor-pointer shadow-2xs"
          >
            <Plus className="w-3.5 h-3.5 text-slate-300" />
            <span>Add Specific Cars to Compare</span>
          </button>
        </div>
      )}

      {/* Quick Analytical Presets */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-semibold text-slate-400 font-mono flex items-center gap-1">
          <Sparkles className="w-3 h-3 text-amber-500" />
          <span>Quick Views:</span>
        </span>
        {QUICK_PRESETS.map((p, i) => (
          <button
            key={i}
            onClick={() => {
              if (p.cars) {
                handleApplyPresetComparison('crv_comp')
              } else {
                setSelectedCarKeys([])
                setXAxis(p.x)
                setYAxis(p.y)
                setChartKind(p.kind)
                setChartSort(p.sort)
              }
            }}
            className={`text-xs px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors border ${
              xAxis === p.x && yAxis === p.y && chartKind === p.kind && (!p.cars || selectedCarKeys.length > 0)
                ? 'bg-blue-50 text-blue-800 border-blue-300 font-semibold'
                : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Primary Configuration Toolbar (All 75+ Extracted Features in Optgroups) */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* X Axis */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5 font-mono">
              X-Axis
            </label>
            <select
              value={xAxis}
              onChange={e => setXAxis(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {xAxisGroups.map(g => (
                <optgroup key={g.group} label={g.group}>
                  {g.options.map(o => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          {/* Y Axis */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5 font-mono">
              Y-Axis
            </label>
            <select
              value={yAxis}
              onChange={e => setYAxis(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {yAxisGroups.map(g => (
                <optgroup key={g.group} label={g.group}>
                  {g.options.map(o => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          {/* Filter Make */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5 font-mono">
              Filter by Make
            </label>
            <select
              value={selectedMake}
              onChange={e => setSelectedMake(e.target.value)}
              disabled={selectedCarKeys.length > 0}
              className={`w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                selectedCarKeys.length > 0 ? 'opacity-50 cursor-not-allowed' : ''
              }`}
            >
              <option value="">{selectedCarKeys.length > 0 ? 'Overridden by Specific Cars' : `All Makes (${makes.length})`}</option>
              {makes.map(m => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          {/* Chart Kind Segmented Control & Sort */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5 font-mono">
              Chart Display & Sort
            </label>
            <div className="flex items-center gap-2">
              {/* Type Switcher */}
              <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 shrink-0">
                <button
                  onClick={() => setChartKind('bar')}
                  className={`p-1.5 rounded-md cursor-pointer transition-colors ${
                    chartKind === 'bar' ? 'bg-white shadow-2xs text-blue-600 font-bold' : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="Bar Chart"
                >
                  <BarChart3 className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setChartKind('line')}
                  className={`p-1.5 rounded-md cursor-pointer transition-colors ${
                    chartKind === 'line' ? 'bg-white shadow-2xs text-blue-600 font-bold' : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="Line Trend"
                >
                  <LineChart className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setChartKind('pie')}
                  className={`p-1.5 rounded-md cursor-pointer transition-colors ${
                    chartKind === 'pie' ? 'bg-white shadow-2xs text-blue-600 font-bold' : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="Pie / Donut Chart"
                >
                  <PieChart className="w-4 h-4" />
                </button>
              </div>

              {/* Sort Dropdown */}
              <select
                value={chartSort}
                onChange={e => setChartSort(e.target.value as ChartSort)}
                className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-medium text-slate-900 focus:bg-white"
              >
                <option value="value-desc">High to Low</option>
                <option value="value-asc">Low to High</option>
                <option value="alphabetical-asc">A to Z</option>
                <option value="alphabetical-desc">Z to A</option>
              </select>
            </div>
          </div>
        </div>

        {/* Collapsible Advanced Settings */}
        <div className="mt-3 pt-3 border-t border-slate-100">
          <button
            onClick={() => setAdvancedOpen(!advancedOpen)}
            className="flex items-center gap-1.5 text-xs text-slate-600 hover:text-slate-900 font-medium cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
            <span>Advanced Chart Tuning</span>
            {advancedOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>

          {advancedOpen && (
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs">
              <div>
                <label className="text-slate-700 font-semibold block mb-1">Linear Trendline</label>
                <button
                  onClick={() => setShowTrendLine(!showTrendLine)}
                  className={`px-3 py-1.5 rounded-md font-medium border cursor-pointer ${
                    showTrendLine ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  {showTrendLine ? 'Trendline Active' : 'Add Linear Trendline'}
                </button>
              </div>

              <div>
                <label className="text-slate-700 font-semibold block mb-1">Active Filter Scope</label>
                <p className="text-slate-500 mt-1">
                  Filtering {filteredRows.length} of {rows.length} total trims in database.
                </p>
              </div>

              <div className="flex items-end justify-end">
                <button
                  onClick={() => {
                    setSelectedCarKeys([])
                    setSelectedMake('')
                    setXAxis('maker')
                    setYAxis('msrp')
                    setChartKind('bar')
                    setChartSort('value-desc')
                    setShowTrendLine(false)
                  }}
                  className="flex items-center gap-1 text-slate-600 hover:text-slate-900 px-2.5 py-1.5 rounded hover:bg-slate-200 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset All</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Hero Chart Canvas Card */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
        <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-bold text-slate-900">{yAxisLabel} by {xAxisLabel}</h2>
            <p className="text-xs text-slate-500">
              {filteredRows.length} trims aggregated across {chartData.length} distinct {xAxisLabel} categories
            </p>
          </div>
          <span className="text-xs font-mono font-semibold px-2 py-0.5 bg-slate-100 text-slate-700 rounded">
            Type: {chartKind.toUpperCase()}
          </span>
        </div>

        <div className="h-[460px] w-full">
          {chartData.length > 0 ? (
            <Suspense fallback={<div className="h-full flex items-center justify-center text-slate-400 text-xs">Loading chart...</div>}>
              <ChartView
                kind={chartKind}
                data={chartData}
                metrics={[yAxis]}
                colors={{ [yAxis]: '#1d4ed8' }}
                categoryColors={{}}
                xAxisLabel={xAxisLabel}
                yAxisLabel={yAxisLabel}
                showTrendLine={chartKind === 'line' && showTrendLine}
              />
            </Suspense>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-slate-400 text-xs">
              <Info className="w-6 h-6 mb-2 opacity-60" />
              <p>No data points available for this combination. Try choosing different X or Y axes.</p>
            </div>
          )}
        </div>
      </div>

      {/* Summary KPI Cards Below Chart */}
      {summaryStats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide font-mono block">Categories Plotted</span>
            <div className="text-2xl font-bold text-slate-900 mt-1">{summaryStats.count}</div>
            <p className="text-[10px] text-slate-400 mt-0.5">{xAxisLabel} groups</p>
          </div>

          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5">
            <span className="text-[11px] font-semibold text-emerald-800 uppercase tracking-wide font-mono block">Maximum / Peak</span>
            <div className="text-2xl font-bold text-emerald-900 mt-1">
              {yAxis === 'msrp'
                ? `$${summaryStats.max.val.toLocaleString()}`
                : yAxis.endsWith('_wt') || yAxis === 'total_weight'
                ? `${summaryStats.max.val} kg`
                : yAxis.startsWith('dr_') || yAxis.startsWith('as_') || yAxis.startsWith('fr_') || yAxis.startsWith('mid_') || yAxis.startsWith('rr_')
                ? `${summaryStats.max.val}%`
                : summaryStats.max.val}
            </div>
            <p className="text-[10px] text-emerald-700 mt-0.5 truncate" title={summaryStats.max.label}>
              {summaryStats.max.label}
            </p>
          </div>

          <div className="bg-slate-100 border border-slate-200 rounded-xl p-3.5">
            <span className="text-[11px] font-semibold text-slate-700 uppercase tracking-wide font-mono block">Minimum Value</span>
            <div className="text-2xl font-bold text-slate-900 mt-1">
              {yAxis === 'msrp'
                ? `$${summaryStats.min.val.toLocaleString()}`
                : yAxis.endsWith('_wt') || yAxis === 'total_weight'
                ? `${summaryStats.min.val} kg`
                : yAxis.startsWith('dr_') || yAxis.startsWith('as_') || yAxis.startsWith('fr_') || yAxis.startsWith('mid_') || yAxis.startsWith('rr_')
                ? `${summaryStats.min.val}%`
                : summaryStats.min.val}
            </div>
            <p className="text-[10px] text-slate-600 mt-0.5 truncate" title={summaryStats.min.label}>
              {summaryStats.min.label}
            </p>
          </div>

          <div className="bg-blue-50 border border-blue-200 rounded-xl p-3.5">
            <span className="text-[11px] font-semibold text-blue-800 uppercase tracking-wide font-mono block">Dataset Average</span>
            <div className="text-2xl font-bold text-blue-900 mt-1">
              {yAxis === 'msrp'
                ? `$${summaryStats.avg.toLocaleString()}`
                : yAxis.endsWith('_wt') || yAxis === 'total_weight'
                ? `${summaryStats.avg} kg`
                : yAxis.startsWith('dr_') || yAxis.startsWith('as_') || yAxis.startsWith('fr_') || yAxis.startsWith('mid_') || yAxis.startsWith('rr_')
                ? `${summaryStats.avg}%`
                : summaryStats.avg}
            </div>
            <p className="text-[10px] text-blue-700 mt-0.5">Mean value across all groups</p>
          </div>
        </div>
      )}

      {/* Specific Car Picker Modal Dialog */}
      {showCarPickerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl border border-slate-200 flex flex-col max-h-[85vh]">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4 shrink-0">
              <div>
                <h3 className="font-bold text-lg text-slate-900 flex items-center gap-2">
                  <Car className="w-5 h-5 text-blue-600" />
                  <span>Select Specific Cars to Compare</span>
                </h3>
                <p className="text-xs text-slate-500">Pick specific vehicle trims to plot side-by-side on the chart.</p>
              </div>
              <button
                onClick={() => setShowCarPickerModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-md hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Quick Pre-Selected Packs */}
            <div className="mb-4 p-3 bg-slate-50 rounded-xl border border-slate-200 shrink-0">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 font-mono block mb-2">
                Quick Comparison Sets:
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => handleApplyPresetComparison('crv_comp')}
                  className="text-xs bg-white hover:bg-blue-50 hover:text-blue-700 text-slate-700 px-3 py-1.5 rounded-lg border border-slate-300 font-medium cursor-pointer transition-colors shadow-2xs"
                >
                  CR-V vs RAV4 vs Forester vs Tucson
                </button>
                <button
                  onClick={() => handleApplyPresetComparison('crv_walk')}
                  className="text-xs bg-white hover:bg-blue-50 hover:text-blue-700 text-slate-700 px-3 py-1.5 rounded-lg border border-slate-300 font-medium cursor-pointer transition-colors shadow-2xs"
                >
                  Honda CR-V Trims Walk (6 trims)
                </button>
                <button
                  onClick={() => handleApplyPresetComparison('rav4_walk')}
                  className="text-xs bg-white hover:bg-blue-50 hover:text-blue-700 text-slate-700 px-3 py-1.5 rounded-lg border border-slate-300 font-medium cursor-pointer transition-colors shadow-2xs"
                >
                  Toyota RAV4 Trims Walk (6 trims)
                </button>
              </div>
            </div>

            {/* Search and Make Filter Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3 shrink-0">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Search model, trim, powertrain..."
                  value={carSearchQuery}
                  onChange={e => setCarSearchQuery(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg pl-9 pr-3 py-1.5 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <select
                  value={carPickerMakeFilter}
                  onChange={e => setCarPickerMakeFilter(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-medium text-slate-900 focus:bg-white"
                >
                  <option value="">All Makes ({makes.length})</option>
                  {makes.map(m => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Trims Selection List */}
            <div className="flex-1 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 min-h-56">
              {availablePickerTrims.length > 0 ? (
                availablePickerTrims.map(r => {
                  const key = trimKey(r)
                  const isChecked = selectedCarKeys.includes(key)
                  return (
                    <div
                      key={key}
                      onClick={() => handleToggleCar(key)}
                      className={`p-2.5 flex items-center justify-between text-xs cursor-pointer transition-colors ${
                        isChecked ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`w-4 h-4 rounded flex items-center justify-center border transition-colors ${
                            isChecked ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300 bg-white'
                          }`}
                        >
                          {isChecked && <Check className="w-3 h-3" />}
                        </div>
                        <div>
                          <span className="font-bold text-slate-900">
                            {r.maker} {r.model} {r.trim}
                          </span>
                          <span className="text-[11px] text-slate-500 ml-2">
                            {r.my} · {String(r.pt ?? '')}
                          </span>
                        </div>
                      </div>

                      <div className="text-right">
                        <span className="font-mono font-bold text-slate-800">
                          {r.msrp ? `$${Number(r.msrp).toLocaleString()}` : '—'}
                        </span>
                      </div>
                    </div>
                  )
                })
              ) : (
                <div className="p-8 text-center text-slate-400 text-xs">
                  No vehicles match your search. Try adjusting the query.
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="pt-4 mt-3 border-t border-slate-100 flex items-center justify-between shrink-0">
              <span className="text-xs font-bold text-slate-700">
                {selectedCarKeys.length} cars selected
              </span>

              <div className="flex items-center gap-2">
                {selectedCarKeys.length > 0 && (
                  <button
                    onClick={() => setSelectedCarKeys([])}
                    className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer px-2 py-1"
                  >
                    Clear All
                  </button>
                )}
                <button
                  onClick={() => {
                    if (selectedCarKeys.length > 0) {
                      setXAxis('specific_car')
                    }
                    setShowCarPickerModal(false)
                  }}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold cursor-pointer shadow-2xs"
                >
                  Apply to Chart ({selectedCarKeys.length})
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
