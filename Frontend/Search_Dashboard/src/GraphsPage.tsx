import { Badge, UnofficialTag } from './Results'
import { EvidenceCard } from './EvidencePanel'
import { featureLabel, fullLabel, isAvailable, isUnofficial, isFeatureKey, isSeatInsightKey, kindOf, provenanceOf, rowKey, valueText, type InsightScope, type Row, type TablePreset } from './features'
import { chartImage, exportCsv, exportPng, exportSvg, type LegendItem } from './exportChart'
import { SaveSlideButton } from './SlidesPanel'
import { saveSlide } from './slides'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import GraphDashboard from './GraphDashboard'

import type { ChartPoint } from './ChartView'
const ChartView = lazy(() => import('./ChartView'))

type FeatureRow = Row
const display = (value: unknown): string => value == null ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value)
const contains = (value: unknown, term: string) => display(value).toLowerCase().includes(term.trim().toLowerCase())
const matchesChoice = (value: unknown, term: string, mode: Mode) => !term || (mode === 'select' ? String(value).toLowerCase() === term.toLowerCase() : contains(value, term))
const identityFields = ['maker', 'model', 'my', 'trim', 'pt', 'class', 'data_source']
const identityLabels: Record<string, string> = { maker: 'Make', model: 'Model', my: 'Year', trim: 'Grade / trim', pt: 'Powertrain', class: 'Vehicle class', data_source: 'Source' }
const chartColors = ['#bd382a']
const variableColorPalette = ['#bd382a', '#3f6f91', '#b07e27', '#805c79', '#59834d', '#7f2436']
const BASIC_COLUMNS = ['maker', 'model', 'my', 'trim', 'pt', 'msrp']
// Row filters in cascade order: each list only offers values left by the filters before it.
const ROW_FILTERS = [
  { key: 'maker', label: 'Make', section: 'make' },
  { key: 'class', label: 'Segment', section: 'model', always: true },
  { key: 'model', label: 'Model', section: 'model' },
  { key: 'my', label: 'Year', section: 'year' },
  { key: 'trim', label: 'Trim', section: 'trim' },
  { key: 'pt', label: 'Powertrain', section: 'trim' },
  { key: 'data_source', label: 'Source', section: 'source' },
] as { key: string, label: string, section: string, always?: boolean }[]
// Filter value of a row; a missing segment is listed as Unclassified so those trims can be picked too.
const filterValue = (row: Row, key: string) => String(row[key] ?? '').trim() || (key === 'class' ? 'Unclassified' : '')
// A column is empty when no row has a value: blank, NA or not found.
const isEmptyCell = (row: Row, key: string) => ['no', 'err'].includes(kindOf(row, key))
const chartMeasures = new Set(['msrp', 'positions', 'optional_positions', 'total_weight', 'dr_wt', 'as_wt', 'mid_row_wt', 'rr_row_wt', 'dr_memory_position_count', 'as_memory_position_count', 'rr_passengers'])

const knownSupabaseColumns = [
  'maker', 'model', 'my', 'trim', 'pt', 'class', 'data_source',
  'msrp', 'positions', 'optional_positions', 'trim_matl', 'total_weight',
  'dr_recline', 'dr_slide', 'dr_height', 'dr_tilt', 'dr_lumbar', 'dr_cush_ext', 'dr_bolster_adj',
  'dr_memory', 'dr_memory_position_count', 'dr_massage', 'dr_other', 'dr_wt',
  'as_recline', 'as_slide', 'as_height', 'as_tilt', 'as_lumbar', 'as_cush_ext', 'as_bolster_adj',
  'as_memory', 'as_memory_position_count', 'as_massage', 'as_other', 'as_wt',
  'fr_heat', 'fr_avs', 'fr_res', 'fr_hr_speaker', 'fr_haptics',
  'mid_arrangement', 'mid_option_arrangement', 'mid_recline', 'mid_slide', 'mid_f_d',
  'mid_walk_in', 'mid_walk_in_type', 'mid_row_removable', 'mid_ctr_removable',
  'mid_remote_fold', 'mid_remote_raise', 'mid_heat', 'mid_avs', 'mid_massage', 'mid_zero_g',
  'mid_ottoman', 'mid_other', 'mid_row_wt',
  'rr_arrangement', 'rr_passengers', 'rr_recline', 'rr_remote_fold', 'rr_remote_raise',
  'rr_heat', 'rr_avs', 'rr_massage', 'rr_other', 'rr_row_wt',
]

type SearchParams = {
  manufacturer: string
  model: string
  year: string
  grade: string
}

type Mode = 'type' | 'select'

type FieldModes = {
  manufacturer: Mode
  model: Mode
  year: Mode
  grade: Mode
}

type ChartSort = 'alphabetical-asc' | 'alphabetical-desc' | 'value-asc' | 'value-desc' | 'manual'

type ComparisonWorkspace = {
  id: number
  title: string
  params: SearchParams
  modes: FieldModes
  activeTab: 'data' | 'graphs' | 'gallery'
  selectedDataPoints: string[]
  unitSelections: Record<string, string[]>
  includeAllUnits: Record<string, boolean>
  yearRange: { min: string; max: string }
  msrpRange: { min: string; max: string }
  variableSearch: string
  chartKind: 'bar' | 'line' | 'pie'
  groupBy: string
  yAxis: string
  colorBy: string
  chartSort: ChartSort
  categoryOrder: string[]
  sortOpen: boolean
  chartRequest: string
  requestMessage: string
  trendLine: boolean
  hiddenCategories: string[]
  categoryColors: Record<string, string>
  selectionCollapsed: boolean
  hideEmptyColumns: boolean
}

// Saved views live in this browser's localStorage, so they persist across visits but are not shared.
type SavedView = { name: string; savedAt: string; workspace: Omit<ComparisonWorkspace, 'id'> }
const SAVED_VIEWS_KEY = 'fcri.savedViews'
function loadSavedViews(): SavedView[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(SAVED_VIEWS_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch { return [] }
}
function storeSavedViews(views: SavedView[]) {
  try { localStorage.setItem(SAVED_VIEWS_KEY, JSON.stringify(views)) } catch { /* storage blocked; views last this session only */ }
}


const KNOWN_MAKERS = new Set([
  'honda', 'toyota', 'subaru', 'hyundai', 'ford', 'chevrolet', 'nissan',
  'kia', 'mazda', 'acura', 'lexus', 'bmw', 'audi', 'mercedes-benz', 'volkswagen', 'volvo'
])

function applyInitialCarsToWorkspace(
  base: ComparisonWorkspace,
  cars: string[] | undefined,
  availableRows: FeatureRow[],
  preferredX?: string,
  preferredY?: string,
  preferredKind?: 'bar' | 'line' | 'pie',
  preferredSort?: ChartSort
) {
  if (preferredKind) base.chartKind = preferredKind
  if (preferredSort) base.chartSort = preferredSort
  if (preferredY && preferredY !== 'msrp') base.yAxis = preferredY

  if (!cars || cars.length === 0) {
    base.includeAllUnits = { make: true, model: true, year: true, trim: true, msrp: true }
    base.unitSelections = {}
    base.groupBy = preferredX && preferredX !== 'specific_car' ? preferredX : 'model'
    return
  }

  const cleanCars = cars.map(c => c.trim().toLowerCase()).filter(Boolean)

  if (availableRows.length > 0) {
    const matchedMakers = [
      ...new Set(
        availableRows
          .filter(r => cleanCars.some(c => String(r.maker ?? '').toLowerCase() === c))
          .map(r => String(r.maker))
      ),
    ]

    const matchedModels = [
      ...new Set(
        availableRows
          .filter(r => cleanCars.some(c => {
            const m = String(r.model ?? '').toLowerCase()
            return m === c || m.includes(c) || c.includes(m)
          }))
          .map(r => String(r.model))
      ),
    ]

    if (matchedMakers.length > 0 && matchedModels.length === 0) {
      base.unitSelections = { maker: matchedMakers }
      base.includeAllUnits = { model: true, year: true, trim: true, msrp: true }
      base.groupBy = preferredX && preferredX !== 'specific_car' ? preferredX : 'maker'
    } else if (matchedModels.length > 0) {
      base.unitSelections = { model: matchedModels }
      base.includeAllUnits = { make: true, year: true, trim: true, msrp: true }
      base.groupBy = preferredX && preferredX !== 'specific_car' ? preferredX : 'model'
    } else {
      base.unitSelections = { model: cars }
      base.includeAllUnits = { make: true, year: true, trim: true, msrp: true }
      base.groupBy = preferredX && preferredX !== 'specific_car' ? preferredX : 'model'
    }
  } else {
    const isBrandList = cleanCars.some(c => KNOWN_MAKERS.has(c))
    if (isBrandList) {
      base.unitSelections = { maker: cars }
      base.includeAllUnits = { model: true, year: true, trim: true, msrp: true }
      base.groupBy = preferredX && preferredX !== 'specific_car' ? preferredX : 'maker'
    } else {
      base.unitSelections = { model: cars }
      base.includeAllUnits = { make: true, year: true, trim: true, msrp: true }
      base.groupBy = preferredX && preferredX !== 'specific_car' ? preferredX : 'model'
    }
  }
}

function createComparison(id: number, activeTab: ComparisonWorkspace['activeTab'] = 'data'): ComparisonWorkspace {
  return {
    id,
    title: `Data ${id}`,
    params: { manufacturer: '', model: '', year: '', grade: '' },
    modes: { manufacturer: 'select', model: 'select', year: 'select', grade: 'select' },
    activeTab,
    selectedDataPoints: BASIC_COLUMNS,
    unitSelections: {},
    includeAllUnits: { make: true, model: true, year: true, trim: true, msrp: true },
    yearRange: { min: '', max: '' },
    msrpRange: { min: '', max: '' },
    variableSearch: '',
    chartKind: 'bar',
    groupBy: 'model',
    yAxis: 'msrp',
    colorBy: '',
    chartSort: 'alphabetical-asc',
    categoryOrder: [],
    sortOpen: false,
    chartRequest: '',
    requestMessage: '',
    trendLine: false,
    hiddenCategories: [],
    categoryColors: {},
    selectionCollapsed: false,
    hideEmptyColumns: true,
  }
}

export default function GraphsPage({
  onHome,
  onInsights,
  incoming,
  rows: initialRows,
  initialXAxis,
  initialYAxis,
  initialChartKind,
  initialChartSort,
  initialCars,
}: {
  onHome?: () => void
  onInsights?: (scope: InsightScope) => void
  incoming?: TablePreset & { nonce: number }
  rows?: FeatureRow[]
  initialXAxis?: string
  initialYAxis?: string
  initialChartKind?: 'bar' | 'line' | 'pie'
  initialChartSort?: ChartSort
  initialCars?: string[]
} = {}) {
  const [comparisons, setComparisons] = useState<ComparisonWorkspace[]>(() => {
    const base = createComparison(1, initialChartKind || initialXAxis || initialCars?.length ? 'graphs' : 'data')
    applyInitialCarsToWorkspace(base, initialCars, initialRows ?? [], initialXAxis, initialYAxis, initialChartKind, initialChartSort)
    return [base]
  })
  const [activeComparisonId, setActiveComparisonId] = useState(1)
  const [editingComparisonId, setEditingComparisonId] = useState<number | null>(null)
  const [comparisonTitleDraft, setComparisonTitleDraft] = useState('')
  const [draggedCategory, setDraggedCategory] = useState('')
  const [rows, setRows] = useState<FeatureRow[]>(() => initialRows ?? [])
  const [loading, setLoading] = useState(() => !initialRows || initialRows.length === 0)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [savedViews, setSavedViews] = useState<SavedView[]>(loadSavedViews)
  const [savedOpen, setSavedOpen] = useState(false)
  const [saveName, setSaveName] = useState('')
  const [exportOpen, setExportOpen] = useState(false)
  const [exportError, setExportError] = useState('')
  const graphRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (initialRows && initialRows.length > 0) {
      setRows(initialRows)
      setLoading(false)
      if (initialCars?.length) {
        setComparisons(current => current.map(item => {
          if (item.id === 1) {
            const updated = { ...item }
            applyInitialCarsToWorkspace(updated, initialCars, initialRows, initialXAxis, initialYAxis, initialChartKind, initialChartSort)
            return updated
          }
          return item
        }))
      }
    }
  }, [initialRows, initialCars, initialXAxis, initialYAxis, initialChartKind, initialChartSort])

  const workspace = comparisons.find(item => item.id === activeComparisonId) ?? comparisons[0]
  function updateWorkspace<Key extends keyof ComparisonWorkspace>(key: Key, value: ComparisonWorkspace[Key] | ((current: ComparisonWorkspace[Key]) => ComparisonWorkspace[Key])) {
    setComparisons(current => current.map(item => {
      if (item.id !== activeComparisonId) return item
      const nextValue = typeof value === 'function'
        ? (value as (current: ComparisonWorkspace[Key]) => ComparisonWorkspace[Key])(item[key])
        : value
      return { ...item, [key]: nextValue }
    }))
  }

  const params = workspace.params
  const modes = workspace.modes
  const activeTab = workspace.activeTab
  const selectedDataPoints = workspace.selectedDataPoints
  const unitSelections = workspace.unitSelections
  const includeAllUnits = workspace.includeAllUnits
  const yearRange = workspace.yearRange
  const msrpRange = workspace.msrpRange
  const variableSearch = workspace.variableSearch
  const chartKind = workspace.chartKind
  const groupBy = workspace.groupBy
  const yAxis = workspace.yAxis
  const colorBy = workspace.colorBy
  const chartSort = workspace.chartSort
  const categoryOrder = workspace.categoryOrder
  const sortOpen = workspace.sortOpen
  const chartRequest = workspace.chartRequest
  const requestMessage = workspace.requestMessage
  const trendLine = workspace.trendLine
  const hiddenCategories = workspace.hiddenCategories
  const categoryColors = workspace.categoryColors
  const selectionCollapsed = workspace.selectionCollapsed
  const hideEmptyColumns = workspace.hideEmptyColumns ?? true
  const setParams = (value: ComparisonWorkspace['params'] | ((current: ComparisonWorkspace['params']) => ComparisonWorkspace['params'])) => updateWorkspace('params', value)
  const setModes = (value: ComparisonWorkspace['modes'] | ((current: ComparisonWorkspace['modes']) => ComparisonWorkspace['modes'])) => updateWorkspace('modes', value)
  const setActiveTab = (value: ComparisonWorkspace['activeTab'] | ((current: ComparisonWorkspace['activeTab']) => ComparisonWorkspace['activeTab'])) => updateWorkspace('activeTab', value)
  const setSelectedDataPoints = (value: ComparisonWorkspace['selectedDataPoints'] | ((current: string[]) => string[])) => updateWorkspace('selectedDataPoints', value)
  const setUnitSelections = (value: ComparisonWorkspace['unitSelections'] | ((current: Record<string, string[]>) => Record<string, string[]>)) => updateWorkspace('unitSelections', value)
  const setIncludeAllUnits = (value: ComparisonWorkspace['includeAllUnits'] | ((current: Record<string, boolean>) => Record<string, boolean>)) => updateWorkspace('includeAllUnits', value)
  const setYearRange = (value: ComparisonWorkspace['yearRange'] | ((current: ComparisonWorkspace['yearRange']) => ComparisonWorkspace['yearRange'])) => updateWorkspace('yearRange', value)
  const setMsrpRange = (value: ComparisonWorkspace['msrpRange'] | ((current: ComparisonWorkspace['msrpRange']) => ComparisonWorkspace['msrpRange'])) => updateWorkspace('msrpRange', value)
  const setVariableSearch = (value: string | ((current: string) => string)) => updateWorkspace('variableSearch', value)
  const setChartKind = (value: ComparisonWorkspace['chartKind'] | ((current: ComparisonWorkspace['chartKind']) => ComparisonWorkspace['chartKind'])) => updateWorkspace('chartKind', value)
  const setGroupBy = (value: string | ((current: string) => string)) => updateWorkspace('groupBy', value)
  const setYAxis = (value: string | ((current: string) => string)) => updateWorkspace('yAxis', value)
  const setColorBy = (value: string | ((current: string) => string)) => updateWorkspace('colorBy', value)
  const setChartSort = (value: ChartSort | ((current: ChartSort) => ChartSort)) => updateWorkspace('chartSort', value)
  const setCategoryOrder = (value: string[] | ((current: string[]) => string[])) => updateWorkspace('categoryOrder', value)
  const setSortOpen = (value: boolean | ((current: boolean) => boolean)) => updateWorkspace('sortOpen', value)
  const setChartRequest = (value: string | ((current: string) => string)) => updateWorkspace('chartRequest', value)
  const setRequestMessage = (value: string | ((current: string) => string)) => updateWorkspace('requestMessage', value)
  const setTrendLine = (value: boolean | ((current: boolean) => boolean)) => updateWorkspace('trendLine', value)
  const setHiddenCategories = (value: string[] | ((current: string[]) => string[])) => updateWorkspace('hiddenCategories', value)
  const setCategoryColors = (value: Record<string, string> | ((current: Record<string, string>) => Record<string, string>)) => updateWorkspace('categoryColors', value)
  const setSelectionCollapsed = (value: boolean | ((current: boolean) => boolean)) => updateWorkspace('selectionCollapsed', value)
  const setHideEmptyColumns = (value: boolean | ((current: boolean) => boolean)) => updateWorkspace('hideEmptyColumns', value)
  const [draggedColumn, setDraggedColumn] = useState('')

  function addComparison() {
    const id = Math.max(...comparisons.map(item => item.id)) + 1
    setComparisons(current => [...current, createComparison(id, 'graphs')])
    setActiveComparisonId(id)
  }

  function deleteComparison(id: number) {
    if (comparisons.length <= 1) return
    const index = comparisons.findIndex(item => item.id === id)
    const remaining = comparisons.filter(item => item.id !== id)
    setComparisons(remaining)
    if (activeComparisonId === id) setActiveComparisonId(remaining[Math.max(0, index - 1)].id)
    if (editingComparisonId === id) setEditingComparisonId(null)
  }

  function saveComparisonTitle(id: number, title: string) {
    setComparisons(current => current.map(item => item.id === id ? { ...item, title: title.trim() || item.title } : item))
    setEditingComparisonId(null)
  }
  function updateSavedViews(next: SavedView[]) {
    setSavedViews(next)
    storeSavedViews(next)
  }

  function saveCurrentView(name: string) {
    const trimmed = name.trim()
    if (!trimmed) return
    const { id: _id, ...state } = workspace
    const view: SavedView = { name: trimmed, savedAt: new Date().toISOString(), workspace: { ...state, title: trimmed, sortOpen: false, requestMessage: '' } }
    // Saving under an existing name replaces that view.
    updateSavedViews([view, ...savedViews.filter(item => item.name !== trimmed)])
    setComparisons(current => current.map(item => item.id === activeComparisonId ? { ...item, title: trimmed } : item))
    setSaveName('')
  }

  function openSavedView(view: SavedView) {
    const id = Math.max(...comparisons.map(item => item.id)) + 1
    setComparisons(current => [...current, { ...createComparison(id), ...view.workspace, id }])
    setActiveComparisonId(id)
    setSavedOpen(false)
  }

  // A table sent from Insights opens in a new tab with its filters and columns.
  const handledPreset = useRef(0)
  useEffect(() => {
    if (!incoming || handledPreset.current === incoming.nonce) return
    handledPreset.current = incoming.nonce
    const id = Math.max(...comparisons.map(item => item.id)) + 1
    setComparisons(current => [...current, { ...createComparison(id, 'data'), title: incoming.title, unitSelections: incoming.filters, includeAllUnits: { msrp: true }, selectedDataPoints: incoming.columns }])
    setActiveComparisonId(id)
  }, [incoming?.nonce])

  useEffect(() => {
    if (initialRows && initialRows.length > 0) return
    const controller = new AbortController()
    async function load() {
      setLoading(true)
      setError('')
      try {
        const all: FeatureRow[] = []
        for (;;) {
          const response = await fetch(`/api/features?offset=${all.length}&limit=500`, { signal: controller.signal })
          if (!response.ok) throw new Error('Unable to load vehicle data. Check that the backend is running and connected to Supabase.')
          const data = await response.json()
          if (!Array.isArray(data.rows)) throw new Error('The vehicle API returned an invalid response.')
          all.push(...data.rows)
          if (data.rows.length === 0) break
        }
        setRows(all)
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Unable to load vehicle data.')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void load()
    return () => controller.abort()
  }, [reload, initialRows])

  function set(key: keyof SearchParams, val: string) {
    if (key === 'manufacturer') {
      setParams(p => ({ ...p, manufacturer: val, model: '', year: '', grade: '' }))
    } else if (key === 'model') {
      setParams(p => ({ ...p, model: val, year: '', grade: '' }))
    } else {
      setParams(p => ({ ...p, [key]: val }))
    }
  }

  function toggleMode(key: keyof FieldModes) {
    setModes(m => ({ ...m, [key]: m[key] === 'select' ? 'type' : 'select' }))
    set(key as keyof SearchParams, '')
  }

  // The MSRP range applies only when valid: neither edge below 0, and max greater than min.
  const msrpError = includeAllUnits.msrp ? ''
    : [msrpRange.min, msrpRange.max].some(value => value !== '' && Number(value) < 0) ? 'MSRP cannot be below $0.'
      : msrpRange.min !== '' && msrpRange.max !== '' && Number(msrpRange.max) <= Number(msrpRange.min) ? 'Max MSRP must be greater than min.' : ''
  const msrpApplies = !includeAllUnits.msrp && !msrpError
  const results = useMemo(() => rows.filter(row => {
    const rowMaker = String(row.maker ?? '').toLowerCase()
    const rowModel = String(row.model ?? '').toLowerCase()

    const makeMatches = includeAllUnits.make || !unitSelections.maker?.length ||
      unitSelections.maker.some(m => m.toLowerCase() === rowMaker)

    const modelMatches = includeAllUnits.model || !unitSelections.model?.length ||
      unitSelections.model.some(m => {
        const ml = m.toLowerCase()
        return ml === rowModel || rowModel.includes(ml) || ml.includes(rowModel)
      })

    const classMatches = includeAllUnits.model || !unitSelections.class?.length ||
      unitSelections.class.includes(filterValue(row, 'class'))

    const yearMatches = includeAllUnits.year || !unitSelections.my?.length ||
      unitSelections.my.includes(String(row.my ?? ''))

    const trimMatches = includeAllUnits.trim || !unitSelections.trim?.length ||
      unitSelections.trim.includes(String(row.trim ?? ''))

    const ptMatches = includeAllUnits.trim || !unitSelections.pt?.length ||
      unitSelections.pt.includes(String(row.pt ?? ''))

    const sourceMatches = !unitSelections.data_source?.length ||
      unitSelections.data_source.includes(String(row.data_source ?? ''))

    const yearRangeMatches = (includeAllUnits.year || !yearRange.min || Number(row.my) >= Number(yearRange.min)) &&
      (includeAllUnits.year || !yearRange.max || Number(row.my) <= Number(yearRange.max))

    const msrpRangeMatches = (!msrpApplies || !msrpRange.min || Number(row.msrp) >= Number(msrpRange.min)) &&
      (!msrpApplies || !msrpRange.max || Number(row.msrp) <= Number(msrpRange.max))

    return makeMatches && modelMatches && classMatches && yearMatches && trimMatches && ptMatches && sourceMatches && yearRangeMatches && msrpRangeMatches
  }), [rows, unitSelections, includeAllUnits, yearRange, msrpRange, msrpApplies])

  function handleReset() {
    setParams({ manufacturer: '', model: '', year: '', grade: '' })
    setUnitSelections({})
    setIncludeAllUnits({ make: true, model: true, year: true, trim: true, msrp: true })
    setYearRange({ min: '', max: '' })
    setMsrpRange({ min: '', max: '' })
    setSelectedDataPoints(BASIC_COLUMNS)
    setGroupBy('model')
    setYAxis('msrp')
    setColorBy('')
    setChartKind('bar')
    setChartSort('alphabetical-asc')
    setCategoryOrder([])
    setHiddenCategories([])
    setCategoryColors({})
  }

  // ① Row filters. Values are kept per field in unitSelections; includeAllUnits is cleared so they apply.
  const picked = (key: string) => {
    const section = ROW_FILTERS.find(f => f.key === key)?.section ?? ''
    return includeAllUnits[section] ? [] : unitSelections[key] ?? []
  }
  const matchesFilters = (row: FeatureRow, upTo: number, selections: Record<string, string[]>) =>
    ROW_FILTERS.slice(0, upTo).every(f => !(selections[f.key] ?? []).length || selections[f.key].includes(filterValue(row, f.key)))
  const currentSelections = Object.fromEntries(ROW_FILTERS.map(f => [f.key, picked(f.key)]))
  function filterOptions(index: number) {
    const key = ROW_FILTERS[index].key
    const values = [...new Set(rows.filter(row => matchesFilters(row, index, currentSelections)).map(row => filterValue(row, key)).filter(Boolean))].sort()
    return key === 'my' ? values.reverse() : values
  }
  function setRowFilter(index: number, values: string[]) {
    const next: Record<string, string[]> = { ...currentSelections, [ROW_FILTERS[index].key]: values }
    // Drop later choices that the new selection no longer allows.
    ROW_FILTERS.forEach((f, j) => {
      if (j <= index) return
      const pool = new Set(rows.filter(row => matchesFilters(row, j, next)).map(row => filterValue(row, f.key)))
      next[f.key] = next[f.key].filter(value => pool.has(value))
    })
    setUnitSelections(current => ({ ...current, ...next }))
    setIncludeAllUnits(current => ({ ...current, ...Object.fromEntries(ROW_FILTERS.map(f => [f.section, false])) }))
  }
  function setMsrpEdge(edge: 'min' | 'max', value: string) {
    setMsrpRange(current => ({ ...current, [edge]: value }))
    setIncludeAllUnits(current => ({ ...current, msrp: false }))
  }
  const rowFiltersOn = ROW_FILTERS.some(f => picked(f.key).length) || Boolean((!includeAllUnits.msrp && (msrpRange.min || msrpRange.max)) || (!includeAllUnits.year && (yearRange.min || yearRange.max)))
  function clearRowFilters() {
    setUnitSelections({})
    setIncludeAllUnits({ year: true, msrp: true })
    setYearRange({ min: '', max: '' })
    setMsrpRange({ min: '', max: '' })
  }

  // ② Columns.
  function setColumns(keys: string[], on: boolean) {
    setSelectedDataPoints(current => on ? [...new Set([...current, ...keys])] : current.filter(key => !keys.includes(key)))
  }
  function moveColumn(target: string) {
    if (!draggedColumn || draggedColumn === target || BASIC_COLUMNS.includes(draggedColumn) || BASIC_COLUMNS.includes(target)) return
    setSelectedDataPoints(current => {
      const next = current.filter(key => key !== draggedColumn)
      next.splice(next.indexOf(target), 0, draggedColumn)
      return next
    })
  }

  function variableLabel(key: string) {
    if (key === '__count') return 'Record count'
    return identityLabels[key] ?? fullLabel(key).replace(/^ · /, '')
  }

  const options = (key: string, source = rows) => [...new Set(source.map(row => row[key]).filter(value => value != null).map(String))].sort()
  const manufacturerRows = rows.filter(row => matchesChoice(row.maker, params.manufacturer, 'select'))
  const modelOptions = options('model', manufacturerRows)
  const gradeOptions = options('trim', manufacturerRows.filter(row => matchesChoice(row.model, params.model, modes.model)))
  const allModelOptions = options('model')
  const allGradeOptions = options('trim')
  const makeOptions = options('maker')
  const yearOptions = options('my').sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  const dataMetadata = new Set(['id', 'staging_id', 'source_url', 'created_at', 'updated_at', 'provenance', 'verbatim_citations'])
  const dataKeys = [...new Set([...knownSupabaseColumns, ...rows.flatMap(row => Object.keys(row).filter(key => !dataMetadata.has(key)))])]
  const fields = dataKeys.filter(isFeatureKey).sort((a, b) => fullLabel(a).localeCompare(fullLabel(b)))
  const featureSections = [
    { id: 'dr', title: 'Driver seat (DR)', keys: fields.filter(key => key.startsWith('dr_')) },
    { id: 'as', title: 'Passenger seat (AS)', keys: fields.filter(key => key.startsWith('as_')) },
    { id: 'fr', title: 'Front row (FR)', keys: fields.filter(key => key.startsWith('fr_')) },
    { id: 'mid', title: '2nd row (MID)', keys: fields.filter(key => key.startsWith('mid_')) },
    { id: 'rr', title: '3rd row (RR)', keys: fields.filter(key => key.startsWith('rr_')) },
  ]
  const groupedFeatureKeys = new Set(featureSections.flatMap(section => section.keys))
  const vehicleSpecKeys = ['msrp', 'positions', 'optional_positions', 'total_weight', 'trim_matl'].filter(key => dataKeys.includes(key))
  const otherFieldKeys = dataKeys.filter(key => !vehicleSpecKeys.includes(key) && !identityFields.includes(key) && !groupedFeatureKeys.has(key))
  const variableSearchKeys = dataKeys.filter(key => `${identityLabels[key] ?? fullLabel(key)} ${key}`.toLowerCase().includes(variableSearch.trim().toLowerCase()))

  const effectiveXAxis = groupBy && dataKeys.includes(groupBy) ? groupBy : (dataKeys.includes('my') ? 'my' : (dataKeys[0] ?? ''))
  const effectiveYAxis = yAxis === '__count' || dataKeys.includes(yAxis) ? yAxis : (dataKeys.includes('msrp') ? 'msrp' : (dataKeys[0] ?? ''))
  const selectedMeasures = effectiveYAxis ? [effectiveYAxis] : []
  const effectiveColorBy = colorBy && dataKeys.includes(colorBy) ? colorBy : ''
  // Make, Model, Year, Trim, Powertrain, MSRP always lead in that order; other columns follow in the order picked.
  const chosenColumns = [...BASIC_COLUMNS.filter(key => selectedDataPoints.includes(key)), ...selectedDataPoints.filter(key => !BASIC_COLUMNS.includes(key))]
    .filter(key => dataKeys.includes(key))
  const emptyColumns = chosenColumns.filter(key => results.every(row => isEmptyCell(row, key)))
  const tableFields = hideEmptyColumns ? chosenColumns.filter(key => !emptyColumns.includes(key)) : chosenColumns
  const columnGroups = [
    { id: 'vehicle', title: 'Vehicle', keys: [...identityFields, ...vehicleSpecKeys].filter(key => dataKeys.includes(key)) },
    ...featureSections,
    { id: 'other', title: 'Other', keys: otherFieldKeys },
  ].filter(group => group.keys.length > 0)
  const presetBase = ['maker', 'model', 'my', 'trim'].filter(key => dataKeys.includes(key))
  const columnPresets = [
    { label: 'Basics', keys: BASIC_COLUMNS.filter(key => dataKeys.includes(key)) },
    ...featureSections.filter(section => section.keys.length).map(section => ({ label: section.title.replace(/ \(.*\)$/, ''), keys: [...presetBase, ...section.keys] })),
    { label: 'Heat & vent', keys: [...presetBase, ...fields.filter(key => /_(heat|avs)$/.test(key))] },
    { label: 'All columns', keys: columnGroups.flatMap(group => group.keys) },
  ]

  const graphAxisSections = [
    { title: 'Identity', keys: ['maker', 'model', 'my', 'trim', 'pt', 'class', 'data_source'].filter(key => dataKeys.includes(key)) },
    { title: 'Vehicle specs', keys: vehicleSpecKeys },
    { title: 'Driver seat (DR)', keys: fields.filter(key => key.startsWith('dr_')) },
    { title: 'Passenger seat (AS)', keys: fields.filter(key => key.startsWith('as_')) },
    { title: 'Front row (FR)', keys: fields.filter(key => key.startsWith('fr_')) },
    { title: '2nd row (MID)', keys: fields.filter(key => key.startsWith('mid_')) },
    { title: '3rd row (RR)', keys: fields.filter(key => key.startsWith('rr_')) },
    { title: 'Other columns', keys: otherFieldKeys },
  ].filter(section => section.keys.length > 0)

  const graphYAxisSections = [
    { title: 'Vehicle specs & metrics', keys: vehicleSpecKeys.filter(key => key !== 'trim_matl') },
    { title: 'Driver seat (DR)', keys: fields.filter(key => key.startsWith('dr_')) },
    { title: 'Passenger seat (AS)', keys: fields.filter(key => key.startsWith('as_')) },
    { title: 'Front row (FR)', keys: fields.filter(key => key.startsWith('fr_')) },
    { title: '2nd row (MID)', keys: fields.filter(key => key.startsWith('mid_')) },
    { title: '3rd row (RR)', keys: fields.filter(key => key.startsWith('rr_')) },
    { title: 'Other columns', keys: otherFieldKeys },
  ].filter(section => section.keys.length > 0)

  const chartData = useMemo(() => {
    const grouped = new Map<string, FeatureRow[]>()
    results.forEach(row => {
      const category = effectiveXAxis
        ? (isFeatureKey(effectiveXAxis) ? valueText(row, effectiveXAxis) : display(row[effectiveXAxis]))
        : '—'
      if (category !== '—') grouped.set(category, [...(grouped.get(category) ?? []), row])
    })
    return [...grouped.entries()].map(([category, categoryRows]) => {
      const point: ChartPoint = { category }
      if (effectiveYAxis === '__count') {
        point.__count = categoryRows.length
      } else if (effectiveYAxis) {
        const values = categoryRows.map(row => chartValue(row, effectiveYAxis)).filter((value): value is number => value != null)
        if (values.length) point[effectiveYAxis] = values.reduce((sum, value) => sum + value, 0) / values.length
      }
      if (effectiveColorBy) point.colorCategory = display(categoryRows[0]?.[effectiveColorBy])
      return point
    })
  }, [results, effectiveXAxis, effectiveYAxis, effectiveColorBy])
  const colorValueColors = Object.fromEntries([...new Set(chartData.map(point => String(point.colorCategory ?? '')))].filter(Boolean).map((value, index) => [value, variableColorPalette[index % variableColorPalette.length]]))
  const sortedChartData = useMemo(() => {
    const sorted = [...chartData]
    if (chartSort === 'alphabetical-asc' || chartSort === 'alphabetical-desc') {
      sorted.sort((a, b) => {
        const order = String(a.category).localeCompare(String(b.category), undefined, { numeric: true })
        return chartSort === 'alphabetical-asc' ? order : -order
      })
    } else if (chartSort === 'value-asc' || chartSort === 'value-desc') {
      const measure = selectedMeasures[0]
      sorted.sort((a, b) => {
        const order = Number(a[measure] ?? 0) - Number(b[measure] ?? 0)
        return chartSort === 'value-asc' ? order : -order
      })
    } else {
      const order = new Map(categoryOrder.map((category, index) => [category, index]))
      sorted.sort((a, b) => (order.get(String(a.category)) ?? Number.MAX_SAFE_INTEGER) - (order.get(String(b.category)) ?? Number.MAX_SAFE_INTEGER))
    }
    return sorted
  }, [chartData, chartSort, categoryOrder, selectedMeasures.join('|')])
  const visibleMeasures = selectedMeasures
  const visibleChartData = sortedChartData.filter(point => !hiddenCategories.includes(String(point.category)))
  const visiblePieData = sortedChartData.filter(point => !hiddenCategories.includes(String(point.category)))
  const metricColorMap = effectiveYAxis ? { [effectiveYAxis]: chartColors[0] } : {}
  const categoryColorMap = Object.fromEntries(sortedChartData.map((point, index) => {
    const category = String(point.category)
    const colorKey = effectiveColorBy ? String(point.colorCategory ?? '') : category
    return [category, categoryColors[colorKey] ?? categoryColors[category] ?? (effectiveColorBy ? colorValueColors[colorKey] : chartColors[0]) ?? chartColors[0]]
  }))

  const displayTitle = activeTab === 'graphs'
    ? `${variableLabel(effectiveXAxis)} by ${selectedMeasures.length ? selectedMeasures.map(variableLabel).join(' + ') : 'selected data'}`
    : `${[params.manufacturer, params.model, params.year, params.grade].filter(Boolean).join(' ') || 'All makes'} data`

  function toggleDataPoint(key: string) {
    setSelectedDataPoints(current => current.includes(key)
      ? current.filter(item => item !== key)
      : [...current, key])
  }

  function toggleCategory(category: string) {
    setHiddenCategories(current => current.includes(category) ? current.filter(item => item !== category) : [...current, category])
  }

  function reorderCategory(target: string) {
    if (!draggedCategory || draggedCategory === target) return
    const current = chartSort === 'manual' && categoryOrder.length
      ? [...categoryOrder]
      : sortedChartData.map(point => String(point.category))
    const from = current.indexOf(draggedCategory)
    const to = current.indexOf(target)
    if (from < 0 || to < 0) return
    current.splice(to, 0, current.splice(from, 1)[0])
    setCategoryOrder(current)
    setChartSort('manual')
  }

  function applyChartRequest() {
    const normalized = chartRequest.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    if (!normalized) return
    handleReset()
    setRequestMessage('')
    const stopWords = new Set(['a', 'all', 'and', 'as', 'by', 'chart', 'data', 'for', 'graph', 'show', 'the', 'to', 'with', 'usd'])
    const canonicalTerm = (term: string) => ({ heated: 'heat', heating: 'heat', price: 'msrp', cost: 'msrp', year: 'my' })[term] ?? term
    const requestTerms = normalized.split(' ').map(canonicalTerm).filter(term => term.length > 1 && !stopWords.has(term))
    const mentions = (value: string) => {
      const terms = value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').map(canonicalTerm).filter(term => term.length > 1 && !stopWords.has(term))
      return terms.length > 0 && terms.every(term => requestTerms.includes(term))
    }
    const requestedFields = dataKeys.filter(key => [key, variableLabel(key), fullLabel(key)].some(mentions))
    if (/\b(price|cost)\b/.test(normalized) && dataKeys.includes('msrp')) requestedFields.push('msrp')
    const uniqueFields = [...new Set(requestedFields)]
    const requestedGroup = normalized.includes('by model') || normalized.includes('per model') ? 'model'
      : normalized.includes('by year') || normalized.includes('per year') || normalized.includes('over time') ? 'my'
        : normalized.includes('by make') || normalized.includes('by manufacturer') || normalized.includes('per make') ? 'maker'
          : normalized.includes('by trim') || normalized.includes('per trim') || normalized.includes('by grade') ? 'trim'
            : normalized.includes('by powertrain') ? 'pt' : ''
    const requestedMake = makeOptions.find(mentions)
    const requestedModel = allModelOptions.find(mentions)
    const requestedClass = options('class').find(mentions)
    const requestRangeText = chartRequest.toLowerCase().replace(/[$,]/g, '')
    const yearRangeMatch = requestRangeText.match(/(?:between|from)?\s*(?:year\s*)?((?:19|20|21)\d{2})\s*(?:and|to|-)\s*((?:19|20|21)\d{2})/)
    const requestedYear = yearRangeMatch ? '' : yearOptions.find(mentions)
    const requestedGrade = allGradeOptions.find(mentions)
    const requestedPowertrain = options('pt').find(mentions)
    const priceRangeMatch = requestRangeText.match(/(?:between|from)\s+(\d{4,7})\s+(?:and|to|-)\s+(\d{4,7})/)
    const cleanNumber = (value: string) => value.replace(/,/g, '')

    setSelectedDataPoints([...new Set(['my', 'msrp', ...uniqueFields,
      ...(requestedMake ? ['maker'] : []), ...(requestedModel ? ['model'] : []), ...(requestedClass ? ['class'] : []),
      ...(requestedYear ? ['my'] : []), ...(requestedGrade ? ['trim'] : []), ...(requestedPowertrain ? ['pt'] : []),
    ])])
    setIncludeAllUnits({ year: !requestedYear && !yearRangeMatch, msrp: !priceRangeMatch })
    setUnitSelections({
      ...(requestedMake ? { maker: [requestedMake] } : {}),
      ...(requestedModel ? { model: [requestedModel] } : {}),
      ...(requestedClass ? { class: [requestedClass] } : {}),
      ...(requestedYear ? { my: [requestedYear] } : {}),
      ...(requestedGrade ? { trim: [requestedGrade] } : {}),
      ...(requestedPowertrain ? { pt: [requestedPowertrain] } : {}),
    })
    if (yearRangeMatch) setYearRange({ min: yearRangeMatch[1], max: yearRangeMatch[2] })
    if (priceRangeMatch) setMsrpRange({ min: cleanNumber(priceRangeMatch[1]), max: cleanNumber(priceRangeMatch[2]) })
    if (requestedGroup && dataKeys.includes(requestedGroup)) setGroupBy(requestedGroup)
    const requestedYAxis = uniqueFields.find(key => fields.includes(key) && isFeatureKey(key) && key !== 'trim_matl')
    if (requestedYAxis) setYAxis(requestedYAxis)
    const requestedColor = dataKeys.find(key => normalized.includes(`color by ${key}`) || normalized.includes(`colour by ${key}`))
    if (requestedColor) setColorBy(requestedColor)

    if (/\b(pie|donut)\b/.test(normalized)) setChartKind('pie')
    else if (/\b(line|trend)\b/.test(normalized)) setChartKind('line')
    else if (/\b(bar|column)\b/.test(normalized)) setChartKind('bar')
    if (/\b(descending|high to low|largest first)\b/.test(normalized)) setChartSort('value-desc')
    else if (/\b(ascending|low to high|smallest first)\b/.test(normalized)) setChartSort('value-asc')

    const matched = uniqueFields.length > 0 || requestedGroup || requestedMake || requestedModel || requestedClass || requestedYear || requestedGrade || requestedPowertrain || yearRangeMatch || priceRangeMatch ||
      /\b(price|cost|pie|donut|line|trend|bar|column|high to low|descending|largest first|low to high|ascending|smallest first)\b/.test(normalized)
    setRequestMessage(matched ? 'Selection updated from your request.' : 'No matching fields or filters found. Try a make, model, year, feature, or chart type.')
  }

  const exportLegend: LegendItem[] = chartKind === 'pie'
    ? visiblePieData.map(point => ({ label: String(point.category), color: categoryColorMap[String(point.category)] }))
    : effectiveColorBy ? Object.entries(colorValueColors).map(([label, color]) => ({ label: `${variableLabel(effectiveColorBy)}: ${label}`, color: categoryColors[label] ?? color })) : []

  async function runExport(format: 'png' | 'svg' | 'csv') {
    setExportOpen(false)
    setExportError('')
    try {
      if (format === 'csv') {
        const measure = selectedMeasures[0]
        exportCsv(displayTitle, [variableLabel(effectiveXAxis), variableLabel(measure)],
          visibleChartData.map(point => [String(point.category), point[measure] == null ? '' : String(point[measure])]))
      } else if (graphRef.current) {
        if (format === 'png') await exportPng(graphRef.current, displayTitle, exportLegend)
        else exportSvg(graphRef.current, displayTitle)
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Export failed.')
    }
  }

  const recordsText = `${results.length} of ${rows.length} records`
  async function saveGraph() {
    const custom = Boolean(effectiveColorBy) || Object.keys(categoryColors).length > 0
    const points = chartKind === 'pie' ? visiblePieData : visibleChartData
    const value = (point: Record<string, unknown>, key: string) => Number(point[key] ?? 0) || 0
    // Colours that PowerPoint charts can't reproduce (per-bar colours) are kept by saving a picture instead.
    const chart = custom && chartKind !== 'pie' ? undefined : chartKind === 'pie'
      ? { type: 'pie' as const, labels: points.map(p => String(p.category)), colors: points.map(p => categoryColorMap[String(p.category)]),
          series: [{ name: variableLabel(selectedMeasures[0]), values: points.map(p => value(p, selectedMeasures[0])) }] }
      : { type: chartKind, labels: points.map(p => String(p.category)), colors: visibleMeasures.map((m, i) => metricColorMap[m] ?? chartColors[i % chartColors.length]),
          series: visibleMeasures.map(m => ({ name: variableLabel(m), values: points.map(p => value(p, m)) })) }
    saveSlide({
      title: displayTitle, subtitle: recordsText, origin: 'Graph builder',
      ...(chart ? { chart } : { image: await chartImage(graphRef.current!, '', exportLegend) }),
    })
  }
  function saveTable() {
    // Identity columns repeat on every slide; feature columns go 10 per slide so the table stays readable.
    const identity = tableFields.filter(f => !isFeatureKey(f)), features = tableFields.filter(isFeatureKey)
    const chunks = features.length ? Array.from({ length: Math.ceil(features.length / 10) }, (_, i) => features.slice(i * 10, i * 10 + 10)) : [[]]
    let unofficial = 0
    const cell = (row: FeatureRow, field: string) => {
      if (!isFeatureKey(field)) return display(row[field])
      if (isUnofficial(row, field)) { unofficial++; return `${valueText(row, field)} *` }
      return valueText(row, field)
    }
    chunks.forEach((chunk, i) => {
      const fields = [...identity, ...chunk]
      unofficial = 0
      const body = results.map(row => fields.map(field => cell(row, field)))
      saveSlide({
        title: chunks.length > 1 ? `${displayTitle} (${i + 1}/${chunks.length})` : displayTitle, subtitle: recordsText, origin: 'Graph builder',
        table: { headers: fields.map(f => identityLabels[f] ?? fullLabel(f)), rows: body },
        note: unofficial ? `* ${unofficial} value${unofficial === 1 ? '' : 's'} from third-party sites (unofficial)` : undefined,
      })
    })
  }

  function exportTable() {
    exportCsv(displayTitle, tableFields.map(field => identityLabels[field] ?? fullLabel(field)), results.map(row => tableFields.map(field => row[field] == null ? '' : display(row[field]))))
  }

  return (
    <div className="database-workspace bg-slate-50 flex flex-col h-full overflow-hidden text-slate-800">
      <header className="workspace-header border-b border-slate-200 bg-white px-4 py-2 flex items-center justify-between gap-3 shrink-0 shadow-2xs select-none">
        <div className="workspace-navigation flex items-center gap-2 min-w-0">
          {onHome && (
            <button
              type="button"
              className="px-2.5 py-1 text-xs font-semibold rounded bg-rose-600 hover:bg-rose-700 text-white cursor-pointer transition-colors"
              onClick={onHome}
            >
              Home
            </button>
          )}
          <div className="workspace-view-switch flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200" role="group" aria-label="Comparison view">
            <button
              type="button"
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all cursor-pointer ${
                activeTab === 'data'
                  ? 'bg-blue-600 text-white shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
              aria-pressed={activeTab === 'data'}
              onClick={() => setActiveTab('data')}
            >
              Data
            </button>
            <button
              type="button"
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all cursor-pointer ${
                activeTab === 'graphs'
                  ? 'bg-blue-600 text-white shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
              aria-pressed={activeTab === 'graphs'}
              onClick={() => setActiveTab('graphs')}
            >
              Graphs
            </button>
            <button
              type="button"
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all cursor-pointer ${
                activeTab === 'gallery'
                  ? 'bg-blue-600 text-white shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
              aria-pressed={activeTab === 'gallery'}
              onClick={() => setActiveTab('gallery')}
            >
              Saved Gallery
            </button>
          </div>
          <nav className="comparison-tabs flex items-center gap-1.5 overflow-x-auto max-w-sm" role="tablist" aria-label="Database comparisons">
            {comparisons.map(item => (
              <div
                className={`comparison-tab flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-mono border cursor-pointer transition-colors ${
                  item.id === activeComparisonId
                    ? 'bg-rose-50 border-rose-200 text-rose-800 font-semibold'
                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
                key={item.id}
              >
                {editingComparisonId === item.id ? (
                  <input
                    className="w-24 bg-white border border-rose-400 rounded px-1 text-xs text-slate-900 focus:outline-none"
                    aria-label={`Rename ${item.title}`}
                    autoFocus
                    value={comparisonTitleDraft}
                    onClick={event => event.stopPropagation()}
                    onChange={event => setComparisonTitleDraft(event.target.value)}
                    onBlur={() => saveComparisonTitle(item.id, comparisonTitleDraft)}
                    onKeyDown={event => {
                      if (event.key === 'Enter') event.currentTarget.blur()
                      if (event.key === 'Escape') saveComparisonTitle(item.id, item.title)
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    role="tab"
                    className="cursor-pointer"
                    aria-selected={item.id === activeComparisonId}
                    title="Double-click to rename"
                    onClick={() => setActiveComparisonId(item.id)}
                    onDoubleClick={() => {
                      setComparisonTitleDraft(item.title)
                      setEditingComparisonId(item.id)
                    }}
                  >
                    {item.title}
                  </button>
                )}
                {comparisons.length > 1 && (
                  <button
                    type="button"
                    className="text-slate-400 hover:text-rose-600 ml-1 text-xs cursor-pointer"
                    aria-label={`Delete ${item.title}`}
                    title={`Delete ${item.title}`}
                    onClick={() => deleteComparison(item.id)}
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </nav>
          <button
            type="button"
            className="w-6 h-6 rounded flex items-center justify-center text-xs font-bold text-slate-500 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 cursor-pointer transition-colors"
            aria-label="Add comparison"
            title="Add comparison"
            onClick={addComparison}
          >
            +
          </button>
        </div>
        <div className="workspace-header-tools flex items-center gap-2 shrink-0 text-xs">
          <span className="text-[11px] font-mono text-slate-400">
            {loading ? 'CONNECTING…' : `${rows.length} RECORDS`}
          </span>
          <div className="saved-views relative">
            <button
              type="button"
              className="px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white hover:bg-slate-50 text-slate-700 font-medium cursor-pointer transition-colors"
              aria-expanded={savedOpen}
              onClick={() => {
                setSaveName(workspace.title)
                setSavedOpen(open => !open)
              }}
            >
              Save / Saved{savedViews.length ? ` (${savedViews.length})` : ''}
            </button>
            {savedOpen && (
              <section className="saved-views-popover absolute right-0 top-full mt-1.5 w-72 bg-white border border-slate-200 rounded-xl shadow-xl p-3 z-50 text-xs" aria-label="Saved views">
                <form
                  onSubmit={event => {
                    event.preventDefault()
                    saveCurrentView(saveName)
                  }}
                >
                  <label htmlFor="save-view-name" className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Save this tab's filters & graph
                  </label>
                  <div className="saved-views-save-row flex gap-1.5 mb-2">
                    <input
                      id="save-view-name"
                      className="flex-1 bg-slate-50 border border-slate-300 rounded px-2 py-1 text-xs text-slate-900 focus:bg-white focus:outline-none"
                      value={saveName}
                      onChange={event => setSaveName(event.target.value)}
                      placeholder="View name"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded font-medium cursor-pointer disabled:opacity-50"
                      disabled={!saveName.trim()}
                    >
                      Save
                    </button>
                  </div>
                  {savedViews.some(item => item.name === saveName.trim()) && (
                    <p className="text-[10px] text-amber-600 mb-2">Replaces existing saved view with this name.</p>
                  )}
                </form>
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 font-mono pt-2 border-t border-slate-100 mb-1">
                  Saved Views
                </h3>
                {savedViews.length === 0 ? (
                  <p className="text-[11px] text-slate-400">Nothing saved yet in browser storage.</p>
                ) : (
                  <ul className="space-y-1 max-h-48 overflow-y-auto">
                    {savedViews.map(view => (
                      <li key={view.name} className="flex items-center justify-between p-1.5 bg-slate-50 hover:bg-slate-100 rounded border border-slate-200">
                        <button
                          type="button"
                          className="flex-1 text-left min-w-0 cursor-pointer"
                          onClick={() => openSavedView(view)}
                          title="Open in new comparison tab"
                        >
                          <span className="block font-medium text-slate-800 truncate text-xs">{view.name}</span>
                          <span className="block text-[10px] text-slate-500">
                            {view.workspace.activeTab === 'graphs' ? `${view.workspace.chartKind} graph` : 'data table'}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="text-slate-400 hover:text-rose-600 px-1 text-xs cursor-pointer ml-1"
                          aria-label={`Delete saved view ${view.name}`}
                          onClick={() => updateSavedViews(savedViews.filter(item => item.name !== view.name))}
                        >
                          ×
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div>
        </div>
      </header>

      <main className="workspace-content">
        {error && <div role="alert" className="workspace-error">{error} <button type="button" onClick={() => setReload(value => value + 1)}>Retry</button></div>}

        {activeTab === 'gallery' ? (
          <div className="p-6 bg-slate-50 min-h-full overflow-y-auto">
            <GraphDashboard
              onOpen={(sessionId) => {
                try {
                  const saved = JSON.parse(localStorage.getItem(`fcri.graph.session.${sessionId}`) ?? 'null')
                  if (saved?.workspace) {
                    updateWorkspace('title', saved.workspace.title || `Graph ${sessionId}`)
                    if (saved.workspace.chartKind) updateWorkspace('chartKind', saved.workspace.chartKind)
                    if (saved.workspace.groupBy) updateWorkspace('groupBy', saved.workspace.groupBy)
                    if (saved.workspace.yAxis) updateWorkspace('yAxis', saved.workspace.yAxis)
                    if (saved.workspace.selectedDataPoints) updateWorkspace('selectedDataPoints', saved.workspace.selectedDataPoints)
                    if (saved.workspace.unitSelections) updateWorkspace('unitSelections', saved.workspace.unitSelections)
                  }
                } catch {
                  // ignore
                }
                setActiveTab('graphs')
              }}
            />
          </div>
        ) : (
          <div className={`workspace-layout${selectionCollapsed ? ' is-selection-collapsed' : ''}`}>
          <section className="workspace-main" role="tabpanel" aria-label={activeTab === 'data' ? 'Vehicle database' : 'Vehicle graphs'}>
            <div className="workspace-main-heading">
              <div>
                <p className="workspace-eyebrow">{activeTab === 'data' ? 'Database' : 'Visualization'}</p>
                <h1>{displayTitle}</h1>
              </div>
              <div className="workspace-main-actions">
                <span>{loading ? 'Loading…' : `${results.length} of ${rows.length} records`}</span>
                {activeTab === 'data' && results.length > 0 && tableFields.length > 0 && <button type="button" className="show-selection" onClick={exportTable}>Download CSV</button>}
                {activeTab === 'data' && results.length > 0 && tableFields.length > 0 && <SaveSlideButton onSave={saveTable} className="show-selection" style={{}} />}
                {activeTab === 'data' && onInsights && results.length > 0 && tableFields.some(isSeatInsightKey) && <button type="button" className="generate-insights" title="Open Seat Insights for these trims and seat features"
                  onClick={() => onInsights({ title: workspace.title, rowKeys: results.map(rowKey), columns: tableFields })}>Generate insights →</button>}
                {selectionCollapsed && <button type="button" className="show-selection" onClick={() => setSelectionCollapsed(false)}>Show selection</button>}
              </div>
            </div>

            {activeTab === 'data' ? (
              loading ? <p className="workspace-empty">Loading vehicle records…</p>
                : results.length ? <DatabaseTable rows={results} fields={tableFields} />
                  : <p className="workspace-empty">No vehicle records match these filters.</p>
            ) : (
              <div className="graph-view">
                <div className="graph-toolbar">
                  <div className="chart-kind-options" aria-label="Chart type">
                    {(['bar', 'line', 'pie'] as const).map(kind => <button key={kind} type="button" aria-pressed={chartKind === kind} onClick={() => setChartKind(kind)}>{kind}</button>)}
                  </div>
                  <div className="chart-tools">
                    <button type="button" className="chart-sort-toggle" aria-expanded={sortOpen} onClick={() => { setExportOpen(false); setSortOpen(open => !open) }}>Sort</button>
                    {sortOpen && <section className="chart-sort-popover" aria-label="Chart sort options">
                      <label>Order
                        <select value={chartSort} onChange={event => {
                          const nextSort = event.target.value as typeof chartSort
                          if (nextSort === 'manual' && !categoryOrder.length) setCategoryOrder(sortedChartData.map(point => String(point.category)))
                          setChartSort(nextSort)
                        }}>
                          <option value="alphabetical-asc">Alphabetical, A to Z</option>
                          <option value="alphabetical-desc">Alphabetical, Z to A</option>
                          <option value="value-asc">Value, low to high</option>
                          <option value="value-desc">Value, high to low</option>
                          <option value="manual">Manual order</option>
                        </select>
                      </label>
                      <p>Drag to reorder. Use the swatch to change color or hide an item.</p>
                      <ol className="category-order-list">
                        {sortedChartData.map((point, index) => {
                          const category = String(point.category)
                          const isHidden = hiddenCategories.includes(category)
                          return <li key={category} draggable onDragStart={event => { setDraggedCategory(category); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', category) }} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); reorderCategory(category) }} onDragEnd={() => setDraggedCategory('')}>
                            <span className="category-drag-handle" aria-hidden="true">::</span>
                            <span className={isHidden ? 'is-hidden' : ''}>{category}</span>
                            <input type="color" value={categoryColors[category] ?? chartColors[index % chartColors.length]} aria-label={`Change ${category} color`} onDragStart={event => event.stopPropagation()} onChange={event => setCategoryColors(current => ({ ...current, [category]: event.target.value }))} />
                            <button type="button" onClick={() => toggleCategory(category)}>{isHidden ? 'Show' : 'Hide'}</button>
                          </li>
                        })}
                      </ol>
                    </section>}
                    <button type="button" className="chart-sort-toggle" aria-expanded={exportOpen} disabled={!visibleChartData.length || !selectedMeasures.length} onClick={() => { setSortOpen(false); setExportOpen(open => !open) }}>Download</button>
                    {visibleChartData.length > 0 && selectedMeasures.length > 0 && !(chartKind === 'pie' && selectedMeasures.length !== 1) && <SaveSlideButton onSave={saveGraph} className="chart-sort-toggle" style={{}} />}
                    {exportOpen && <section className="chart-sort-popover chart-export-popover" aria-label="Download graph">
                      <button type="button" onClick={() => runExport('png')}>PNG image <small>for slides and email</small></button>
                      <button type="button" onClick={() => runExport('svg')}>SVG vector <small>scales without blur</small></button>
                      <button type="button" onClick={() => runExport('csv')}>CSV data <small>the values behind the graph</small></button>
                    </section>}
                    {chartKind === 'line' && <button type="button" className="trend-line-toggle" aria-pressed={trendLine} onClick={() => setTrendLine(value => !value)}>{trendLine ? 'Remove trend line' : 'Add trend line'}</button>}
                  </div>
                </div>
                {loading ? <p className="workspace-empty">Loading graph data…</p>
                  : !results.length ? (
                  <div className="flex flex-col items-center justify-center p-12 text-center text-slate-500 space-y-3">
                    <p className="text-sm font-medium text-slate-700">No vehicle records match the current filters.</p>
                    <button
                      type="button"
                      onClick={clearRowFilters}
                      className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-medium cursor-pointer transition-colors shadow-xs"
                    >
                      Reset Filters & Show All {rows.length} Vehicles
                    </button>
                  </div>
                )
                    : !selectedMeasures.length ? <p className="workspace-empty">Select a measurable data point in the panel to build a graph.</p>
                      : chartKind === 'pie' && selectedMeasures.length !== 1 ? <p className="workspace-empty">Choose one data point for a pie chart.</p>
                        : !visibleChartData.length ? <p className="workspace-empty">All graph categories are hidden. Show one in Sort.</p>
                          : <div className="graph-canvas" ref={graphRef}><Suspense fallback={<p className="workspace-empty">Preparing graph…</p>}><ChartView kind={chartKind} data={chartKind === 'pie' ? visiblePieData : visibleChartData} metrics={visibleMeasures} colors={metricColorMap} categoryColors={categoryColorMap} xAxisLabel={variableLabel(effectiveXAxis)} yAxisLabel={selectedMeasures.map(variableLabel).join(', ')} showTrendLine={chartKind === 'line' && trendLine} /></Suspense></div>}
                {exportError && <p role="alert" className="request-message">{exportError}</p>}
                <p className="graph-note">Feature values show availability; vehicle measurements are averaged by group.</p>
              </div>
            )}
          </section>

          {!selectionCollapsed && <aside className="workspace-selection" aria-label="Search and data selection">
            <div className="selection-panel-heading">
              <div><p className="workspace-eyebrow">Controls</p><h2>Data selection</h2></div>
              <button type="button" aria-label="Collapse data selection" title="Collapse panel" onClick={() => setSelectionCollapsed(true)}>Collapse</button>
            </div>
            <form className="request-form" onSubmit={event => { event.preventDefault(); applyChartRequest() }}>
              <label htmlFor="workspace-request">Describe what you want to see</label>
              <div className="request-input-row">
                <input id="workspace-request" value={chartRequest} onChange={event => setChartRequest(event.target.value)} placeholder="MSRP by model as a bar chart" />
                <button type="submit" disabled={!chartRequest.trim() || loading} aria-label="Apply request">Go</button>
              </div>
              {requestMessage && <p role="status" className="request-message">{requestMessage}</p>}
            </form>

            {/* Vehicle filters apply to both the table and the graph, so they show in both views. */}
              <details className="table-step group" open>
                <summary className="table-step-heading flex items-center justify-between cursor-pointer py-2 px-1 border-b border-slate-200 select-none">
                  <div className="flex items-center gap-2">
                    <svg className="w-4 h-4 text-slate-400 transition-transform group-open:rotate-90" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                    <h2 className="text-sm font-semibold text-slate-800">{activeTab === 'data' && <b>1 </b>}Which vehicles?</h2>
                    <span className="text-xs text-slate-600 font-mono bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200">
                      {results.length} of {rows.length} trims
                    </span>
                  </div>
                  {rowFiltersOn && (
                    <button
                      type="button"
                      onClick={event => { event.preventDefault(); event.stopPropagation(); clearRowFilters() }}
                      className="text-xs font-mono text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 px-2 py-0.5 rounded border border-rose-200 cursor-pointer transition-colors"
                    >
                      Clear
                    </button>
                  )}
                </summary>
                <div className="table-step-body pt-3">
                  <div className="row-filter-grid grid grid-cols-2 gap-2.5">
                    {ROW_FILTERS.map((filter, index) => {
                      const values = filterOptions(index)
                      return values.length > 1 || filter.always || picked(filter.key).length ? (
                        <FilterSelect
                          key={filter.key}
                          label={filter.label}
                          options={values}
                          value={picked(filter.key)}
                          onChange={next => setRowFilter(index, next)}
                        />
                      ) : null
                    })}
                    <div className="col-span-2 flex flex-col gap-1 mt-1">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 font-semibold">MSRP (USD)</span>
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-400">$</span>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={0}
                            step={1000}
                            placeholder="Min price"
                            aria-invalid={Boolean(msrpError)}
                            aria-describedby={msrpError ? 'msrp-error' : undefined}
                            value={includeAllUnits.msrp ? '' : msrpRange.min}
                            onKeyDown={event => { if (event.key === '-' || event.key === 'e') event.preventDefault() }}
                            onChange={event => setMsrpEdge('min', event.target.value)}
                            className={`w-full h-8 pl-6 pr-2.5 rounded border text-xs font-mono bg-white text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-rose-500 ${
                              msrpError ? 'border-rose-400 bg-rose-50' : 'border-slate-200 focus:border-rose-500'
                            }`}
                          />
                        </div>
                        <span className="text-slate-400 text-xs font-mono">–</span>
                        <div className="relative flex-1">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-400">$</span>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={0}
                            step={1000}
                            placeholder="Max price"
                            aria-invalid={Boolean(msrpError)}
                            aria-describedby={msrpError ? 'msrp-error' : undefined}
                            value={includeAllUnits.msrp ? '' : msrpRange.max}
                            onKeyDown={event => { if (event.key === '-' || event.key === 'e') event.preventDefault() }}
                            onChange={event => setMsrpEdge('max', event.target.value)}
                            className={`w-full h-8 pl-6 pr-2.5 rounded border text-xs font-mono bg-white text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-rose-500 ${
                              msrpError ? 'border-rose-400 bg-rose-50' : 'border-slate-200 focus:border-rose-500'
                            }`}
                          />
                        </div>
                      </div>
                      {msrpError && <p id="msrp-error" role="alert" className="text-xs text-rose-600 font-mono mt-0.5">{msrpError} Price filter is off until valid.</p>}
                    </div>
                  </div>
                </div>
              </details>

            {activeTab === 'data' && <>

              <details className="table-step">
                <summary className="table-step-heading"><h2><b>2</b> Which columns?</h2><span className="table-step-summary">{chosenColumns.length} of {dataKeys.length} columns</span></summary>
                <div className="table-step-body">
                <div className="column-presets">
                  {columnPresets.map(preset => <button type="button" key={preset.label} onClick={() => setSelectedDataPoints(preset.keys.filter(key => dataKeys.includes(key)))}>{preset.label}</button>)}
                </div>
                <input className="variable-search" aria-label="Find a column" placeholder="Find a column…" value={variableSearch} onChange={event => setVariableSearch(event.target.value)} />
                {variableSearch.trim()
                  ? <div className="variable-category-content">
                    {variableSearchKeys.length ? variableSearchKeys.map(key => <label className="variable-option" key={key}>
                      <input type="checkbox" checked={selectedDataPoints.includes(key)} onChange={event => setColumns([key], event.target.checked)} />
                      <span>{variableLabel(key)}</span>
                    </label>) : <p className="table-step-note">No column matches.</p>}
                  </div>
                  : columnGroups.map(group => {
                    const on = group.keys.filter(key => selectedDataPoints.includes(key)).length
                    return <details key={group.id} className="variable-category">
                      <summary>
                        <label className="column-group-toggle" onClick={event => event.stopPropagation()}>
                          <input type="checkbox" checked={on === group.keys.length} ref={input => { if (input) input.indeterminate = on > 0 && on < group.keys.length }} onChange={event => setColumns(group.keys, event.target.checked)} />
                          {group.title}
                        </label>
                        <span>{on}/{group.keys.length}</span>
                      </summary>
                      <div className="variable-category-content">
                        {group.keys.map(key => <label className="variable-option" key={key}>
                          <input type="checkbox" checked={selectedDataPoints.includes(key)} onChange={event => setColumns([key], event.target.checked)} />
                          <span>{group.id === 'vehicle' || group.id === 'other' ? variableLabel(key) : featureLabel(key)}</span>
                        </label>)}
                      </div>
                    </details>
                  })}
                </div>
              </details>

              <details className="table-step">
                <summary className="table-step-heading"><h2><b>3</b> Your table</h2><span className="table-step-summary">{tableFields.length} shown</span>{chosenColumns.length > 0 && <button type="button" onClick={event => { event.preventDefault(); event.stopPropagation(); setSelectedDataPoints([]) }}>Clear</button>}</summary>
                <div className="table-step-body">
                {chosenColumns.length ? <ul className="column-chips">
                  {chosenColumns.map(key => <li key={key} draggable={!BASIC_COLUMNS.includes(key)} className={[emptyColumns.includes(key) && hideEmptyColumns ? 'is-empty' : '', BASIC_COLUMNS.includes(key) ? 'is-pinned' : ''].join(' ')} title={emptyColumns.includes(key) ? 'No data for these trims' : BASIC_COLUMNS.includes(key) ? 'Always first' : 'Drag to reorder'}
                    onDragStart={event => { setDraggedColumn(key); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', key) }}
                    onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); moveColumn(key) }} onDragEnd={() => setDraggedColumn('')}>
                    <span>{variableLabel(key)}</span>
                    <button type="button" aria-label={`Remove ${variableLabel(key)}`} onClick={() => setColumns([key], false)}>×</button>
                  </li>)}
                </ul> : <p className="table-step-note">Pick a preset or tick columns above.</p>}
                <label className="variable-option">
                  <input type="checkbox" checked={hideEmptyColumns} onChange={event => setHideEmptyColumns(event.target.checked)} />
                  <span>Hide columns with no data{emptyColumns.length ? ` (${emptyColumns.length})` : ''}</span>
                </label>
                </div>
              </details>
            </>}

            {activeTab === 'graphs' && <section className="graph-builder" aria-label="Graph setup">
              <div className="selector-section-heading"><h2>Graph setup</h2></div>
              <label>X axis
                <select value={effectiveXAxis} onChange={event => {
                  const val = event.target.value
                  setGroupBy(val)
                  setCategoryOrder([])
                  if (val && !selectedDataPoints.includes(val)) {
                    setSelectedDataPoints(cur => [...cur, val])
                  }
                }}>
                  <option value="">Select an X variable</option>
                  {graphAxisSections.map(section => (
                    <optgroup key={section.title} label={section.title}>
                      {section.keys.map(key => <option key={key} value={key}>{variableLabel(key)}</option>)}
                    </optgroup>
                  ))}
                </select>
              </label>
              <label>Y axis
                <select value={effectiveYAxis} onChange={event => {
                  const val = event.target.value
                  setYAxis(val)
                  if (val && val !== '__count' && !selectedDataPoints.includes(val)) {
                    setSelectedDataPoints(cur => [...cur, val])
                  }
                }}>
                  <option value="">Select a Y variable</option>
                  <option value="__count">Record count (Number of vehicles / trims)</option>
                  {graphYAxisSections.map(section => (
                    <optgroup key={section.title} label={section.title}>
                      {section.keys.map(key => <option key={key} value={key}>{variableLabel(key)}</option>)}
                    </optgroup>
                  ))}
                </select>
              </label>
              <label>Variable color <span>(optional)</span>
                <select value={effectiveColorBy} onChange={event => {
                  const val = event.target.value
                  setColorBy(val)
                  if (val && !selectedDataPoints.includes(val)) {
                    setSelectedDataPoints(cur => [...cur, val])
                  }
                }}>
                  <option value="">No color variable</option>
                  {graphAxisSections.map(section => (
                    <optgroup key={section.title} label={section.title}>
                      {section.keys.map(key => <option key={key} value={key}>{variableLabel(key)}</option>)}
                    </optgroup>
                  ))}
                </select>
              </label>
            </section>}
          </aside>}
        </div>
        )}

      </main>
    </div>
  )
}


function chartValue(row: FeatureRow, key: string): number | null {
  if (key === '__count') return 1
  const raw = row[key]
  if (raw == null) return null
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null
  const str = String(raw).trim()
  if (!str) return null
  const cleaned = str.replace(/[$,]/g, '')
  const num = Number(cleaned)
  if (!Number.isNaN(num) && Number.isFinite(num) && cleaned !== '') {
    return num
  }
  return isAvailable(row, key) ? 100 : 0
}

// Dropdown checklist; an empty selection means all.
function FilterSelect({ label, options, value, onChange }: { label: string, options: string[], value: string[], onChange: (next: string[]) => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  const summary = !value.length ? 'All' : value.length === 1 ? value[0] : `${value.length} selected`
  const isActive = value.length > 0

  return (
    <div className="filter-select relative flex flex-col gap-1 min-w-0" ref={ref}>
      <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 font-semibold">{label}</span>
      <button
        type="button"
        className={`w-full h-8 px-2.5 rounded border text-xs font-mono flex items-center justify-between gap-1.5 transition-colors cursor-pointer text-left ${
          isActive
            ? 'border-rose-400 bg-rose-50 text-rose-900 font-semibold shadow-xs'
            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 shadow-xs'
        }`}
        aria-expanded={open}
        onClick={() => setOpen(current => !current)}
      >
        <span className="truncate flex-1">{summary}</span>
        <svg className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {open && (
        <div className="filter-select-menu absolute top-full left-0 mt-1 z-30 w-56 max-h-60 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-xl p-2 flex flex-col gap-1 text-slate-800">
          <div className="flex items-center justify-between px-1 pb-1 border-b border-slate-100">
            <span className="text-[10px] font-mono text-slate-400 uppercase font-semibold">{label} options</span>
            <button
              type="button"
              className="text-xs font-mono text-rose-600 hover:text-rose-700 hover:underline cursor-pointer font-medium"
              onClick={() => { onChange([]) }}
            >
              Reset (All)
            </button>
          </div>
          <div className="flex flex-col gap-0.5 max-h-48 overflow-y-auto pt-1">
            {options.map(option => {
              const isChecked = value.includes(option)
              return (
                <label
                  key={option}
                  className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-slate-50 cursor-pointer text-xs text-slate-700 select-none transition-colors"
                >
                  <input
                    type="checkbox"
                    className="w-3.5 h-3.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500 accent-[#c0392b]"
                    checked={isChecked}
                    onChange={() => onChange(isChecked ? value.filter(item => item !== option) : [...value, option])}
                  />
                  <span className="truncate">{option}</span>
                </label>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

// A cell has a source only when its evidence carries a quote or a link.
function hasSource(row: FeatureRow, field: string) {
  const p = provenanceOf(row, field)
  const candidates = Array.isArray(p.candidates) ? p.candidates as Row[] : []
  return p.quote != null || /^https?:\/\//i.test(String(p.source_url ?? '')) || candidates.some(c => c.quote != null || /^https?:\/\//i.test(String(c.source_url ?? '')))
}

function DatabaseTable({ rows, fields }: { rows: FeatureRow[], fields: string[] }) {
  // Hovering a cell reveals a Source button; clicking it opens the card beside the cell.
  const [source, setSource] = useState<{ row: FeatureRow, field: string, x: number, y: number, above: boolean } | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  function openSource(row: FeatureRow, field: string, cell: HTMLElement) {
    const rect = cell.getBoundingClientRect()
    const above = rect.bottom + 320 > window.innerHeight && rect.top > 320
    setSource({ row, field, x: Math.max(8, Math.min(rect.left, window.innerWidth - 392)), y: above ? window.innerHeight - rect.top + 6 : rect.bottom + 6, above })
  }
  useEffect(() => {
    if (!source) return
    const close = () => setSource(null)
    const outside = (event: MouseEvent) => { if (!cardRef.current?.contains(event.target as Node)) close() }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }
    const scrolled = (event: Event) => { if (!cardRef.current?.contains(event.target as Node)) close() }
    document.addEventListener('mousedown', outside)
    document.addEventListener('keydown', escape)
    document.addEventListener('scroll', scrolled, true)
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', escape); document.removeEventListener('scroll', scrolled, true) }
  }, [source])
  const columns = fields.filter((field, index) => fields.indexOf(field) === index)
  const [sort, setSort] = useState<{ key: string, dir: 1 | -1 } | null>(null)
  const sorted = useMemo(() => !sort ? rows : [...rows].sort((a, b) => {
    const [x, y] = [a[sort.key], b[sort.key]]
    if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1
    return display(x).localeCompare(display(y), undefined, { numeric: true }) * sort.dir
  }), [rows, sort])
  const sortBy = (key: string) => setSort(current => current?.key !== key ? { key, dir: 1 } : current.dir === 1 ? { key, dir: -1 } : null)
  return <div className="database-table-wrap" role="region" aria-label="Scrollable vehicle data table" tabIndex={0}>
    <table className="database-table">
      <thead><tr>{columns.map(field => <th scope="col" key={field} aria-sort={sort?.key === field ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
        <button type="button" className="table-sort" onClick={() => sortBy(field)}>{identityLabels[field] ?? fullLabel(field)}{sort?.key === field ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}</button>
      </th>)}</tr></thead>
      <tbody>{sorted.map((row, index) => <tr key={String(row.id ?? `${row.maker}-${row.model}-${row.my}-${row.trim}-${row.pt}-${index}`)}>
        {columns.map(field => <td key={field} className={source?.row === row && source.field === field ? 'is-source-open' : undefined}>
          <span className="cell-with-source">
            {isFeatureKey(field) ? <Badge row={row} field={field} /> : display(row[field])}{field === 'trim' && isUnofficial(row, 'trim') && <UnofficialTag what="trim" />}
            {hasSource(row, field) && <button type="button" className="cell-source-button" aria-label={`View source for ${identityLabels[field] ?? fullLabel(field)}`}
              onMouseDown={event => event.stopPropagation()} onClick={event => source?.row === row && source.field === field ? setSource(null) : openSource(row, field, event.currentTarget.closest('td')!)}>Source</button>}
          </span>
        </td>)}
      </tr>)}</tbody>
    </table>
    {!columns.length && <p className="workspace-empty">Select data points to show columns.</p>}
    {source && <div ref={cardRef} className={`cell-source-card${source.above ? ' is-above' : ''}`} role="dialog" aria-label="Value source"
      style={{ left: source.x, ...(source.above ? { bottom: source.y } : { top: source.y }) }}>
      <EvidenceCard row={source.row} field={source.field} onClose={() => setSource(null)} />
    </div>}
  </div>
}

function Field({
  label,
  children,
  mode,
  onToggle,
  hasDropdown,
}: {
  label: string
  children: React.ReactNode
  mode?: Mode
  onToggle?: () => void
  hasDropdown?: boolean
}) {
  return (
    <div>
      {/* Red category label */}
      <span
        className="block text-xs font-semibold uppercase tracking-wider mb-1"
        style={{ color: '#c0392b' }}
      >
        {label}
      </span>

      {/* Input row — grey pill containing the control + optional manual button */}
      <div
        className="flex items-center gap-2"
        style={{
          background: '#f2f2f2',
          borderRadius: '10px',
          padding: '0 10px 0 14px',
          height: '44px',
        }}
      >
        <div className="flex-1 h-full flex items-center">
          {children}
        </div>

        {onToggle && hasDropdown && (
          <button
            onClick={onToggle}
            className="shrink-0 text-xs px-3 py-1 transition-colors hover:bg-neutral-300"
            style={{
              background: '#d9d9d9',
              color: '#666',
              borderRadius: '7px',
              fontFamily: 'var(--font-mono)',
              border: 'none',
              whiteSpace: 'nowrap',
              height: '28px',
              lineHeight: '28px',
              padding: '0 10px',
            }}
          >
            {mode === 'select' ? 'manual' : 'dropdown'}
          </button>
        )}
      </div>
    </div>
  )
}

const controlStyle: React.CSSProperties = {
  width: '100%',
  height: '100%',
  background: 'transparent',
  border: 'none',
  outline: 'none',
  fontSize: '0.82rem',
  color: '#111',
  fontFamily: 'var(--font-mono)',
  cursor: 'inherit',
}
