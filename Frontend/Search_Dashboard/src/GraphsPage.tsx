import { Badge } from './Results'
import { GROUPS, featureLabel, fullLabel, isAvailable, isFeatureKey, valueText, type Row } from './features'
import { exportCsv, exportPng, exportSvg, type LegendItem } from './exportChart'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'

const ChartView = lazy(() => import('./ChartView'))

type FeatureRow = Row
const display = (value: unknown): string => value == null ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value)
const contains = (value: unknown, term: string) => display(value).toLowerCase().includes(term.trim().toLowerCase())
const matchesChoice = (value: unknown, term: string, mode: Mode) => !term || (mode === 'select' ? String(value).toLowerCase() === term.toLowerCase() : contains(value, term))
const identityFields = ['maker', 'model', 'my', 'trim', 'pt', 'class', 'data_source']
const identityLabels: Record<string, string> = { maker: 'Make', model: 'Model', my: 'Year', trim: 'Grade / trim', pt: 'Powertrain', class: 'Vehicle class', data_source: 'Source' }
const chartColors = ['#bd382a']
const variableColorPalette = ['#bd382a', '#3f6f91', '#b07e27', '#805c79', '#59834d', '#7f2436']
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
  other: string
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
  activeTab: 'data' | 'graphs'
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

function createComparison(id: number, activeTab: ComparisonWorkspace['activeTab'] = 'data'): ComparisonWorkspace {
  return {
    id,
    title: `Data ${id}`,
    params: { manufacturer: '', model: '', year: '', grade: '', other: '' },
    modes: { manufacturer: 'select', model: 'select', year: 'select', grade: 'select' },
    activeTab,
    selectedDataPoints: ['my', 'msrp'],
    unitSelections: {},
    includeAllUnits: { year: true, msrp: true },
    yearRange: { min: '', max: '' },
    msrpRange: { min: '', max: '' },
    variableSearch: '',
    chartKind: 'bar',
    groupBy: 'my',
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
  }
}

export default function GraphsPage({ onHome }: { onHome?: () => void } = {}) {
  const [comparisons, setComparisons] = useState<ComparisonWorkspace[]>(() => [createComparison(1)])
  const [activeComparisonId, setActiveComparisonId] = useState(1)
  const [editingComparisonId, setEditingComparisonId] = useState<number | null>(null)
  const [comparisonTitleDraft, setComparisonTitleDraft] = useState('')
  const [draggedCategory, setDraggedCategory] = useState('')
  const [rows, setRows] = useState<FeatureRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [savedViews, setSavedViews] = useState<SavedView[]>(loadSavedViews)
  const [savedOpen, setSavedOpen] = useState(false)
  const [saveName, setSaveName] = useState('')
  const [exportOpen, setExportOpen] = useState(false)
  const [exportError, setExportError] = useState('')
  const graphRef = useRef<HTMLDivElement>(null)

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

  useEffect(() => {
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
  }, [reload])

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

  const results = useMemo(() => rows.filter(row =>
    (includeAllUnits.make || !unitSelections.maker?.length || unitSelections.maker.includes(String(row.maker ?? ''))) &&
    (includeAllUnits.model || !unitSelections.model?.length || unitSelections.model.includes(String(row.model ?? ''))) &&
    (includeAllUnits.model || !unitSelections.class?.length || unitSelections.class.includes(String(row.class ?? ''))) &&
    (includeAllUnits.year || !unitSelections.my?.length || unitSelections.my.includes(String(row.my ?? ''))) &&
    (includeAllUnits.trim || !unitSelections.trim?.length || unitSelections.trim.includes(String(row.trim ?? ''))) &&
    (includeAllUnits.trim || !unitSelections.pt?.length || unitSelections.pt.includes(String(row.pt ?? ''))) &&
    (includeAllUnits.year || !yearRange.min || Number(row.my) >= Number(yearRange.min)) && (includeAllUnits.year || !yearRange.max || Number(row.my) <= Number(yearRange.max)) &&
    (includeAllUnits.msrp || !msrpRange.min || Number(row.msrp) >= Number(msrpRange.min)) && (includeAllUnits.msrp || !msrpRange.max || Number(row.msrp) <= Number(msrpRange.max)) &&
    contains(Object.values(row).map(display).join(' '), params.other)
  ), [rows, params.other, unitSelections, includeAllUnits, yearRange, msrpRange])

  function handleReset() {
    setParams({ manufacturer: '', model: '', year: '', grade: '', other: '' })
    setUnitSelections({})
    setIncludeAllUnits({ year: true, msrp: true })
    setYearRange({ min: '', max: '' })
    setMsrpRange({ min: '', max: '' })
    setSelectedDataPoints(['my', 'msrp'])
    setGroupBy('my')
    setYAxis('msrp')
    setColorBy('')
    setChartKind('bar')
    setChartSort('alphabetical-asc')
    setCategoryOrder([])
    setHiddenCategories([])
    setCategoryColors({})
  }

  function toggleUnitValue(sectionId: string, field: string, value: string) {
    setIncludeAllUnits(current => ({ ...current, [sectionId]: false }))
    setUnitSelections(current => {
      const values = current[field] ?? []
      const nextValues = values.includes(value) ? values.filter(item => item !== value) : [...values, value]
      return { ...current, [field]: nextValues }
    })
    setSelectedDataPoints(current => current.includes(field) ? current : [...current, field])
  }

  function toggleAllUnits(sectionId: string, fieldKeys: string[], groupKeys: string[], checked: boolean) {
    setIncludeAllUnits(current => ({ ...current, [sectionId]: checked }))
    setUnitSelections(current => {
      const next = { ...current }
      groupKeys.forEach(key => { next[key] = [] })
      return next
    })
    if (!groupKeys.length) {
      setSelectedDataPoints(current => checked
        ? [...new Set([...current, ...fieldKeys])]
        : current.filter(key => !fieldKeys.includes(key)))
    }
  }

  function toggleVariableField(sectionId: string, key: string) {
    setIncludeAllUnits(current => ({ ...current, [sectionId]: false }))
    setSelectedDataPoints(current => current.includes(key) ? current.filter(item => item !== key) : [...current, key])
  }

  function setRangeValue(section: 'year' | 'msrp', edge: 'min' | 'max', value: string) {
    const updateRange = section === 'year' ? setYearRange : setMsrpRange
    updateRange(current => ({ ...current, [edge]: value }))
    setIncludeAllUnits(current => ({ ...current, [section]: false }))
    const key = section === 'year' ? 'my' : 'msrp'
    setSelectedDataPoints(current => current.includes(key) ? current : [...current, key])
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
  const variableSections = [
    { id: 'make', title: 'Make', fieldKeys: ['maker'], groups: [{ key: 'maker', label: 'Makes', values: makeOptions }] },
    { id: 'model', title: 'Model', fieldKeys: ['model', 'class'], groups: [{ key: 'model', label: 'Models', values: allModelOptions }, { key: 'class', label: 'Classes', values: options('class') }] },
    { id: 'year', title: 'Year', fieldKeys: ['my'], groups: [{ key: 'my', label: 'Years', values: yearOptions }], range: 'year' },
    { id: 'msrp', title: 'MSRP', fieldKeys: ['msrp'], groups: [], range: 'msrp' },
    { id: 'trim', title: 'Trim', fieldKeys: ['trim', 'pt'], groups: [{ key: 'trim', label: 'Trims', values: allGradeOptions }, { key: 'pt', label: 'Powertrains', values: options('pt') }] },
    ...featureSections.map(section => ({ ...section, fieldKeys: section.keys, groups: [] as { key: string; label: string; values: string[] }[] })),
    { id: 'other', title: 'Other', fieldKeys: otherFieldKeys, groups: [] as { key: string; label: string; values: string[] }[] },
    { id: 'search', title: 'Search', fieldKeys: dataKeys, groups: [] as { key: string; label: string; values: string[] }[] },
  ]
  const variableSearchKeys = dataKeys.filter(key => `${identityLabels[key] ?? fullLabel(key)} ${key}`.toLowerCase().includes(variableSearch.trim().toLowerCase()))

  const effectiveXAxis = groupBy && dataKeys.includes(groupBy) ? groupBy : (dataKeys.includes('my') ? 'my' : (dataKeys[0] ?? ''))
  const effectiveYAxis = yAxis === '__count' || dataKeys.includes(yAxis) ? yAxis : (dataKeys.includes('msrp') ? 'msrp' : (dataKeys[0] ?? ''))
  const selectedMeasures = effectiveYAxis ? [effectiveYAxis] : []
  const effectiveColorBy = colorBy && dataKeys.includes(colorBy) ? colorBy : ''
  const tableFields = [...new Set([...selectedDataPoints, effectiveXAxis, ...selectedMeasures])]
    .filter(key => dataKeys.includes(key))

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
      const point: Record<string, string | number> = { category }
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

  function exportTable() {
    exportCsv(displayTitle, tableFields.map(field => identityLabels[field] ?? fullLabel(field)), results.map(row => tableFields.map(field => row[field] == null ? '' : display(row[field]))))
  }

  return (
    <div className="database-workspace">
      <header className="workspace-header">
        <div className="workspace-navigation">
          {onHome && <button type="button" className="workspace-home" onClick={onHome}>Home</button>}
          <div className="workspace-view-switch" role="group" aria-label="Comparison view">
            <button type="button" aria-pressed={activeTab === 'data'} onClick={() => setActiveTab('data')}>Data</button>
            <button type="button" aria-pressed={activeTab === 'graphs'} onClick={() => setActiveTab('graphs')}>Graphs</button>
          </div>
          <nav className="comparison-tabs" role="tablist" aria-label="Database comparisons">
            {comparisons.map(item => <div className="comparison-tab" key={item.id}>
              {editingComparisonId === item.id
                ? <input className="comparison-title-input" aria-label={`Rename ${item.title}`} autoFocus value={comparisonTitleDraft} onClick={event => event.stopPropagation()} onChange={event => setComparisonTitleDraft(event.target.value)} onBlur={() => saveComparisonTitle(item.id, comparisonTitleDraft)} onKeyDown={event => {
                  if (event.key === 'Enter') event.currentTarget.blur()
                  if (event.key === 'Escape') saveComparisonTitle(item.id, item.title)
                }} />
                : <button type="button" role="tab" aria-selected={item.id === activeComparisonId} title="Double-click to rename" onClick={() => setActiveComparisonId(item.id)} onDoubleClick={() => { setComparisonTitleDraft(item.title); setEditingComparisonId(item.id) }}>{item.title}</button>}
              {comparisons.length > 1 && <button type="button" className="delete-comparison" aria-label={`Delete ${item.title}`} title={`Delete ${item.title}`} onClick={() => deleteComparison(item.id)}>×</button>}
            </div>)}
          </nav>
          <button type="button" className="add-comparison" aria-label="Add comparison" title="Add comparison" onClick={addComparison}>+</button>
        </div>
        <div className="workspace-header-tools">
          <span className="workspace-version">{loading ? 'CONNECTING' : `${rows.length} RECORDS`}</span>
          <div className="saved-views">
            <button type="button" className="saved-views-toggle" aria-expanded={savedOpen} onClick={() => { setSaveName(workspace.title); setSavedOpen(open => !open) }}>
              Save / Saved{savedViews.length ? ` (${savedViews.length})` : ''}
            </button>
            {savedOpen && <section className="saved-views-popover" aria-label="Saved views">
              <form onSubmit={event => { event.preventDefault(); saveCurrentView(saveName) }}>
                <label htmlFor="save-view-name">Save this tab's filters and graph</label>
                <div className="saved-views-save-row">
                  <input id="save-view-name" value={saveName} onChange={event => setSaveName(event.target.value)} placeholder="View name" />
                  <button type="submit" disabled={!saveName.trim()}>Save</button>
                </div>
                {savedViews.some(item => item.name === saveName.trim()) && <p className="saved-views-note">Replaces the saved view with this name.</p>}
              </form>
              <h3>Saved views</h3>
              {savedViews.length === 0 ? <p className="saved-views-note">Nothing saved yet. Saved views stay in this browser.</p>
                : <ul>{savedViews.map(view => <li key={view.name}>
                  <button type="button" className="saved-view-open" onClick={() => openSavedView(view)} title="Open in a new tab">
                    <span>{view.name}</span>
                    <small>{view.workspace.activeTab === 'graphs' ? `${view.workspace.chartKind} graph` : 'data table'} · {new Date(view.savedAt).toLocaleDateString()}</small>
                  </button>
                  <button type="button" className="saved-view-delete" aria-label={`Delete saved view ${view.name}`} onClick={() => updateSavedViews(savedViews.filter(item => item.name !== view.name))}>×</button>
                </li>)}</ul>}
            </section>}
          </div>
        </div>
      </header>

      <main className="workspace-content">
        {error && <div role="alert" className="workspace-error">{error} <button type="button" onClick={() => setReload(value => value + 1)}>Retry</button></div>}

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
                    {exportOpen && <section className="chart-sort-popover chart-export-popover" aria-label="Download graph">
                      <button type="button" onClick={() => runExport('png')}>PNG image <small>for slides and email</small></button>
                      <button type="button" onClick={() => runExport('svg')}>SVG vector <small>scales without blur</small></button>
                      <button type="button" onClick={() => runExport('csv')}>CSV data <small>the values behind the graph</small></button>
                    </section>}
                    {chartKind === 'line' && <button type="button" className="trend-line-toggle" aria-pressed={trendLine} onClick={() => setTrendLine(value => !value)}>{trendLine ? 'Remove trend line' : 'Add trend line'}</button>}
                  </div>
                </div>
                {loading ? <p className="workspace-empty">Loading graph data…</p>
                  : !results.length ? <p className="workspace-empty">No vehicle records match these filters.</p>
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

            <section className="variables-section" aria-label="Variables">
              <div className="selector-section-heading"><h2>Variables</h2><span>{selectedDataPoints.length} selected</span></div>
              <div className="variables-list">
                {variableSections.map(section => {
                  const groupKeys = section.groups.map(group => group.key)
                  const hasRange = section.range === 'year' ? Boolean(yearRange.min || yearRange.max)
                    : section.range === 'msrp' ? Boolean(msrpRange.min || msrpRange.max) : false
                  const selectedCount = new Set([
                    ...section.fieldKeys.filter(key => !groupKeys.includes(key) && selectedDataPoints.includes(key)),
                    ...section.groups.flatMap(group => (includeAllUnits[section.id] ? group.values : unitSelections[group.key] ?? []).map(value => `${group.key}:${value}`)),
                    ...(hasRange ? [`range:${section.id}`] : []),
                  ]).size
                  const isExpanded = section.fieldKeys.some(key => selectedDataPoints.includes(key)) || (includeAllUnits[section.id] ?? false) || section.groups.some(group => (unitSelections[group.key] ?? []).length > 0)
                  return <details key={section.id} className="variable-category" open={isExpanded}>
                    <summary><span>{section.title}</span><span>{selectedCount} selected</span></summary>
                    <div className="variable-category-content">
                      <label className="include-all-option">
                        <input type="checkbox" checked={includeAllUnits[section.id] ?? false} onChange={event => toggleAllUnits(section.id, section.fieldKeys, groupKeys, event.target.checked)} />
                        Include all units
                      </label>
                      {section.range && <div className="variable-range">
                        <label>{section.range === 'year' ? 'From year' : 'Minimum MSRP'}
                          <input type="number" value={section.range === 'year' ? yearRange.min : msrpRange.min} onChange={event => setRangeValue(section.range as 'year' | 'msrp', 'min', event.target.value)} />
                        </label>
                        <label>{section.range === 'year' ? 'To year' : 'Maximum MSRP'}
                          <input type="number" value={section.range === 'year' ? yearRange.max : msrpRange.max} onChange={event => setRangeValue(section.range as 'year' | 'msrp', 'max', event.target.value)} />
                        </label>
                      </div>}
                      {section.id === 'search' && <>
                        <label className="variable-search-label">Search matching records
                          <input className="variable-search" aria-label="Search matching records" placeholder="Search all row values…" value={params.other} onChange={event => setParams(current => ({ ...current, other: event.target.value }))} />
                        </label>
                        <input className="variable-search" aria-label="Search variables" placeholder="Find a variable…" value={variableSearch} onChange={event => setVariableSearch(event.target.value)} />
                      </>}
                      {section.groups.map(group => <div className="variable-option-group" key={group.key}>
                        {section.groups.length > 1 && <h3>{group.label}</h3>}
                        {group.values.map(value => <label className="variable-option" key={value}>
                          <input type="checkbox" disabled={includeAllUnits[section.id]} checked={includeAllUnits[section.id] || (unitSelections[group.key] ?? []).includes(value)} onChange={() => toggleUnitValue(section.id, group.key, value)} />
                          <span>{value}</span>
                        </label>)}
                      </div>)}
                      {(section.id === 'search' ? variableSearchKeys : section.fieldKeys.filter(key => !groupKeys.includes(key))).map(key => <label className="variable-option" key={key}>
                        <input type="checkbox" checked={selectedDataPoints.includes(key)} onChange={() => toggleVariableField(section.id, key)} />
                        <span>{variableLabel(key)}</span>
                      </label>)}
                    </div>
                  </details>
                })}
              </div>
            </section>

            <section className="graph-builder" aria-label="Graph setup">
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
            </section>
          </aside>}
        </div>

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

function DatabaseTable({ rows, fields }: { rows: FeatureRow[], fields: string[] }) {
  const columns = fields.filter((field, index) => fields.indexOf(field) === index)
  return <div className="database-table-wrap" role="region" aria-label="Scrollable vehicle data table" tabIndex={0}>
    <table className="database-table">
      <thead><tr>{columns.map(field => <th scope="col" key={field}>{identityLabels[field] ?? featureLabel(field)}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={String(row.id ?? `${row.maker}-${row.model}-${row.my}-${row.trim}-${row.pt}-${index}`)}>
        {columns.map(field => <td key={field}>{isFeatureKey(field) ? <Badge row={row} field={field} /> : display(row[field])}</td>)}
      </tr>)}</tbody>
    </table>
    {!columns.length && <p className="workspace-empty">Select data points to show columns.</p>}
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
