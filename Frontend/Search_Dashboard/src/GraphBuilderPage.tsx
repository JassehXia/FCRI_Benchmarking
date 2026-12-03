import { Badge, EvidencePopover } from './Results'
import { GROUPS, featureLabel, fullLabel, groupOf, isAvailable, isFeatureKey, valueText, type Row } from './features'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { ArrowLeft, ArrowUpDown, BarChart3, Database, Plus, Presentation } from 'lucide-react'
import SheetHeader, { SheetDownloadButton, SheetZoomControls, downloadCsv, useSheetZoom } from './SheetHeader'
import { ManualTag, editableColumns, isManual, openRowEditor, openValueEditor } from './editing'
import { columnWidths, useVirtualRows } from './useVirtualRows'
import { getGraphSession, renameOldTitle, saveGraphPreview, upsertGraphSession } from './GraphDashboard'
import { SaveSlideButton } from './SlidesPanel'
import { saveSlide } from './slides'
import { DATE_OPTIONS, MoreFilters, MultiFilter, MSRP_OPTIONS, ResetFilters, inDatePicks, inMsrpBands, inYearPicks, pickLabel } from './filterControls'
import { pieSliceColors } from './pieColors'

import type { ChartPoint } from './ChartView'
const ChartView = lazy(() => import('./ChartView'))

type FeatureRow = Row
const display = (value: unknown): string => value == null ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value)
const contains = (value: unknown, term: string) => display(value).toLowerCase().includes(term.trim().toLowerCase())
const matchesChoice = (value: unknown, term: string, mode: Mode) => !term || (mode === 'select' ? String(value).toLowerCase() === term.toLowerCase() : contains(value, term))
const identityFields = ['maker', 'model', 'my', 'trim', 'pt', 'class']
const identityLabels: Record<string, string> = { maker: 'Make', model: 'Model', my: 'Year', trim: 'Grade / trim', pt: 'Powertrain', class: 'Vehicle class' }
const chartColors = ['#bd382a']
const variableColorPalette = ['#bd382a', '#3f6f91', '#b07e27', '#805c79', '#59834d', '#7f2436']
const chartMeasures = new Set(['msrp', 'positions', 'optional_positions', 'total_weight', 'dr_wt', 'as_wt', 'mid_row_wt', 'rr_row_wt', 'dr_memory_position_count', 'as_memory_position_count', 'rr_passengers'])

const knownSupabaseColumns = [
  'maker', 'model', 'my', 'trim', 'pt', 'class',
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
type ChartPosition = 'default' | 'slanted'

export type ComparisonWorkspace = {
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
  colorBy: string[]
  chartSort: ChartSort
  chartPosition: ChartPosition
  categoryOrder: string[]
  sortOpen: boolean
  chartRequest: string
  requestMessage: string
  trendLine: boolean
  hiddenCategories: string[]
  categoryColors: Record<string, string>
  variableColors: Record<string, string>
  variableValueColors: Record<string, Record<string, string>>
  variableValueExcluded: Record<string, string[]>
  axisRanges: { x: { min: string, max: string }, y: { min: string, max: string } }
  axisExcluded: { x: string[], y: string[] }
  selectionCollapsed: boolean
  /** A graph's own filters, the same ones the main Database has (older graphs: derived from their sections). */
  filters?: DatabaseFilters
}

export function createComparison(id: number, activeTab: ComparisonWorkspace['activeTab'] = 'data'): ComparisonWorkspace {
  return {
    id,
    title: `Graph ${id}`,
    params: { manufacturer: '', model: '', year: '', grade: '', other: '' },
    modes: { manufacturer: 'select', model: 'select', year: 'select', grade: 'select' },
    activeTab,
    selectedDataPoints: [],
    unitSelections: {},
    includeAllUnits: {},
    yearRange: { min: '', max: '' },
    msrpRange: { min: '', max: '' },
    variableSearch: '',
    chartKind: 'bar',
    groupBy: '',
    yAxis: '',
    colorBy: [],
    chartSort: 'alphabetical-asc',
    chartPosition: 'default',
    categoryOrder: [],
    sortOpen: false,
    chartRequest: '',
    requestMessage: '',
    trendLine: false,
    hiddenCategories: [],
    categoryColors: {},
    variableColors: {},
    variableValueColors: {},
    variableValueExcluded: {},
    axisRanges: { x: { min: '', max: '' }, y: { min: '', max: '' } },
    axisExcluded: { x: [], y: [] },
    selectionCollapsed: false,
  }
}

// The main FCRI Database is this same page in 'database' mode: its sections are saved per browser
// under their own key (not as a SubSet), and it opens on the vehicle identity columns.
const DATABASE_VIEW_KEY = 'fcri.database.view'
const DATABASE_COLUMNS = ['maker', 'model', 'my', 'trim', 'pt', 'class', 'msrp']
const newDatabaseView = (): ComparisonWorkspace => ({ ...createComparison(0, 'data'), title: 'FCRI Database', selectedDataPoints: DATABASE_COLUMNS })

// Main Database filters: each is a multi-select (empty = all). Groups chooses which column groups show;
// the vehicle identity columns always stay. Saved per browser.
const DATABASE_FILTERS_KEY = 'fcri.database.filters'
type DatabaseFilters = { maker: string[], model: string[], msrp: string[], my: string[], segment: string[], pt: string[], added: string[], groups: string[] }
const NO_DATABASE_FILTERS: DatabaseFilters = { maker: [], model: [], msrp: [], my: [], segment: [], pt: [], added: [], groups: [] }
const COLUMN_GROUPS = GROUPS.map(group => group.title)
const inColumnGroup = (field: string, title: string) => GROUPS.find(group => group.title === title)?.match(field) ?? false

function readDatabaseFilters(): DatabaseFilters {
  try { return { ...NO_DATABASE_FILTERS, ...JSON.parse(localStorage.getItem(DATABASE_FILTERS_KEY) ?? '{}') } } catch { return NO_DATABASE_FILTERS }
}

type GraphsPageProps = {
  /** 'subset' (default): a SubSet from Data Isolation. 'database': the main FCRI Database, data view only. */
  mode?: 'subset' | 'database'
  sessionId?: number
  /** SubSet mode: back to Data Isolation. */
  onDashboard?: () => void
  /** Database mode: the Graphs button, which opens Data Isolation. */
  onOpenGraphs?: () => void
  /** Database mode: open filtered to this make (e.g. Adam's "View in Database"); shown and clearable in Add section. */
  focusMaker?: string
  focusModel?: string
  focusYear?: string
  /** The side bar's make and year: narrow the records on top of this page's own selections; never saved into it. */
  globalFilters?: { maker: string, year: string }
}

export default function GraphsPage({ mode = 'subset', sessionId = 0, onDashboard, onOpenGraphs, focusMaker, focusModel, focusYear, globalFilters }: GraphsPageProps) {
  const isDatabase = mode === 'database'
  const storageKey = isDatabase ? DATABASE_VIEW_KEY : `fcri.graph.session.${sessionId}`
  const [comparisons, setComparisons] = useState<ComparisonWorkspace[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
      if (saved?.workspace) return [{ ...saved.workspace, title: renameOldTitle(saved.workspace.title ?? ''), colorBy: Array.isArray(saved.workspace.colorBy) ? saved.workspace.colorBy : saved.workspace.colorBy ? [saved.workspace.colorBy] : [], variableColors: saved.workspace.variableColors ?? {}, variableValueColors: saved.workspace.variableValueColors ?? {}, variableValueExcluded: saved.workspace.variableValueExcluded ?? {}, chartPosition: saved.workspace.chartPosition ?? 'default', axisRanges: saved.workspace.axisRanges ?? { x: { min: '', max: '' }, y: { min: '', max: '' } }, axisExcluded: saved.workspace.axisExcluded ?? { x: [], y: [] } } as ComparisonWorkspace]
      if (isDatabase) return [newDatabaseView()]
      const workspace = createComparison(sessionId, 'data')
      const session = getGraphSession(sessionId)
      return [session ? { ...workspace, title: session.title } : workspace]
    } catch {
      return [isDatabase ? newDatabaseView() : createComparison(sessionId, 'data')]
    }
  })
  const [activeComparisonId] = useState(sessionId)
  const [variableMenuOpen, setVariableMenuOpen] = useState(false)
  const [draggedField, setDraggedField] = useState('')
  const [dragOverField, setDragOverField] = useState('')
  const [tableSort, setTableSort] = useState<{ key: string, direction: 'asc' | 'desc' } | null>(null)
  const dataToolbarRef = useRef<HTMLDivElement>(null)
  const sortBoundaryRef = useRef<HTMLDivElement>(null)
  const [draggedCategory, setDraggedCategory] = useState('')
  const [rows, setRows] = useState<FeatureRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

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
  // The Database is always its table; a graph page is always the graph (its data comes from the filters in its header)
  const activeTab = isDatabase ? 'data' : 'graphs'
  const sheetZoom = useSheetZoom()
  const selectedDataPoints = workspace.selectedDataPoints
  const unitSelections = workspace.unitSelections
  const includeAllUnits = workspace.includeAllUnits
  const yearRange = workspace.yearRange
  const msrpRange = workspace.msrpRange
  const variableSearch = workspace.variableSearch
  const chartKind = workspace.chartKind
  const groupBy = workspace.groupBy
  const yAxis = workspace.yAxis
  const colorBy = Array.isArray(workspace.colorBy) ? workspace.colorBy : workspace.colorBy ? [workspace.colorBy] : []
  const chartSort = workspace.chartSort
  const chartPosition = workspace.chartPosition ?? 'default'
  const categoryOrder = workspace.categoryOrder
  const sortOpen = workspace.sortOpen
  const trendLine = workspace.trendLine
  const hiddenCategories = workspace.hiddenCategories
  const categoryColors = workspace.categoryColors
  const variableColors = workspace.variableColors ?? {}
  const variableValueColors = workspace.variableValueColors ?? {}
  const variableValueExcluded = workspace.variableValueExcluded ?? {}
  const axisRanges = workspace.axisRanges ?? { x: { min: '', max: '' }, y: { min: '', max: '' } }
  const axisExcluded = workspace.axisExcluded ?? { x: [], y: [] }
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
  const setColorBy = (value: string[] | ((current: string[]) => string[])) => updateWorkspace('colorBy', value)
  const setChartSort = (value: ChartSort | ((current: ChartSort) => ChartSort)) => updateWorkspace('chartSort', value)
  const setChartPosition = (value: ChartPosition | ((current: ChartPosition) => ChartPosition)) => updateWorkspace('chartPosition', value)
  const setCategoryOrder = (value: string[] | ((current: string[]) => string[])) => updateWorkspace('categoryOrder', value)
  const setSortOpen = (value: boolean | ((current: boolean) => boolean)) => updateWorkspace('sortOpen', value)
  const setTrendLine = (value: boolean | ((current: boolean) => boolean)) => updateWorkspace('trendLine', value)
  const setHiddenCategories = (value: string[] | ((current: string[]) => string[])) => updateWorkspace('hiddenCategories', value)
  const setCategoryColors = (value: Record<string, string> | ((current: Record<string, string>) => Record<string, string>)) => updateWorkspace('categoryColors', value)
  const setVariableColors = (value: Record<string, string> | ((current: Record<string, string>) => Record<string, string>)) => updateWorkspace('variableColors', value)
  const setVariableValueColors = (value: Record<string, Record<string, string>> | ((current: Record<string, Record<string, string>>) => Record<string, Record<string, string>>)) => updateWorkspace('variableValueColors', value)
  const setVariableValueExcluded = (value: Record<string, string[]> | ((current: Record<string, string[]>) => Record<string, string[]>)) => updateWorkspace('variableValueExcluded', value)
  const setAxisRanges = (value: ComparisonWorkspace['axisRanges'] | ((current: ComparisonWorkspace['axisRanges']) => ComparisonWorkspace['axisRanges'])) => updateWorkspace('axisRanges', value)
  const setAxisExcluded = (value: ComparisonWorkspace['axisExcluded'] | ((current: ComparisonWorkspace['axisExcluded']) => ComparisonWorkspace['axisExcluded'])) => updateWorkspace('axisExcluded', value)
  const setSelectionCollapsed = (value: boolean | ((current: boolean) => boolean)) => updateWorkspace('selectionCollapsed', value)

  useEffect(() => {
    if (!variableMenuOpen) return
    const closeOnOutsideClick = (event: globalThis.MouseEvent) => {
      if (dataToolbarRef.current && !dataToolbarRef.current.contains(event.target as Node)) setVariableMenuOpen(false)
    }
    document.addEventListener('mousedown', closeOnOutsideClick)
    return () => document.removeEventListener('mousedown', closeOnOutsideClick)
  }, [variableMenuOpen])

  useEffect(() => {
    if (!sortOpen) return
    const closeSortOnOutsideClick = (event: globalThis.MouseEvent) => {
      if (sortBoundaryRef.current && !sortBoundaryRef.current.contains(event.target as Node)) setSortOpen(false)
    }
    document.addEventListener('mousedown', closeSortOnOutsideClick)
    return () => document.removeEventListener('mousedown', closeSortOnOutsideClick)
  }, [sortOpen])

  useEffect(() => {
    const current = comparisons[0]
    if (!current) return
    try { localStorage.setItem(storageKey, JSON.stringify({ workspace: current })) } catch { /* private window: kept for this visit only */ }
    if (isDatabase) return
    upsertGraphSession({
      id: sessionId,
      title: current.title,
      updatedAt: new Date().toISOString(),
      chartKind: current.chartKind,
      groupBy: current.groupBy,
      yAxis: current.yAxis,
    })
  }, [comparisons, sessionId, storageKey, isDatabase])

  // Main Database filters (Make, Model, MSRP, Year, Segment, Powertrain, Groups), saved per browser
  const [dbFilters, setDbFilters] = useState<DatabaseFilters>(readDatabaseFilters)
  // A graph keeps its own copy of the same filters (older graphs start from the makes, models and years they had picked)
  const graphFilters: DatabaseFilters = workspace.filters ? { ...NO_DATABASE_FILTERS, ...workspace.filters } : {
    ...NO_DATABASE_FILTERS,
    maker: unitSelections.maker ?? [], model: unitSelections.model ?? [], my: unitSelections.my ?? [],
  }
  const activeFilters = isDatabase ? dbFilters : graphFilters
  const setActiveFilters = (next: DatabaseFilters | ((current: DatabaseFilters) => DatabaseFilters)) => isDatabase
    ? setDbFilters(next)
    : updateWorkspace('filters', current => typeof next === 'function' ? next(current ?? graphFilters) : next)
  const dbFiltersOn = Object.values(activeFilters).some(list => list.length > 0)
  const setDbFilter = (key: keyof DatabaseFilters, values: string[]) => setActiveFilters(current => ({
    ...current,
    [key]: values,
    // Models cascade from makes: drop picked models whose make is no longer selected
    ...(key === 'maker' && values.length ? { model: current.model.filter(model => rows.some(row => values.includes(String(row.maker ?? '')) && String(row.model ?? '') === model)) } : {}),
  }))
  useEffect(() => {
    if (!isDatabase) return
    try { localStorage.setItem(DATABASE_FILTERS_KEY, JSON.stringify(dbFilters)) } catch { /* private window: kept for this visit only */ }
  }, [dbFilters, isDatabase])

  // Database opened for one make (e.g. from Adam): once records load, set the Make filter to it (matching
  // the data's spelling, ignoring case), where it shows and can be cleared. Applied once per opening.
  const focusApplied = useRef(false)
  useEffect(() => {
    if (!isDatabase || !focusMaker || focusApplied.current || !rows.length) return
    focusApplied.current = true
    const maker = rows.map(row => String(row.maker ?? '')).find(value => value.toLowerCase() === focusMaker.toLowerCase())
    if (!maker) return
    const model = focusModel ? rows.find(row => String(row.maker ?? '') === maker && String(row.model ?? '').toLowerCase() === focusModel.toLowerCase())?.model : undefined
    const year = focusYear && rows.some(row => String(row.my ?? '') === focusYear) ? focusYear : undefined
    // A make-only focus keeps the other filters; a vehicle focus (a finished scrape) shows just that vehicle
    setDbFilters(current => model
      ? { ...NO_DATABASE_FILTERS, maker: [maker], model: [String(model)], my: year ? [year] : [] }
      : { ...current, maker: [maker], model: [] })
  }, [isDatabase, focusMaker, focusModel, focusYear, rows])
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      setLoading(true)
      setError('')
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const all: FeatureRow[] = []
          for (;;) {
            const response = await fetch(`/api/features?offset=${all.length}&limit=500`, { signal: controller.signal })
            if (!response.ok) throw new Error('Unable to load vehicle data. Check that the backend is running and connected to Supabase.')
            const data = await response.json()
            if (!Array.isArray(data.rows)) throw new Error('The vehicle API returned an invalid response.')
            all.push(...data.rows)
            if (data.rows.length < 500) break
          }
          if (!controller.signal.aborted) {
            setRows(all)
            setError('')
            setLoading(false)
            return
          }
        } catch (err) {
          if (controller.signal.aborted) return
          if (attempt === 2) {
            setError(err instanceof Error ? err.message : 'Unable to load vehicle data.')
          } else {
            await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)))
          }
        }
      }
      if (!controller.signal.aborted) setLoading(false)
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

  const globalMaker = globalFilters?.maker ?? ''
  const globalYear = globalFilters?.year ?? ''
  // The Database and every graph filter the same way: the side bar's global filters, then Make, Model, MSRP, Year, Segment and Powertrain (each empty = all)
  const results = useMemo(() => rows.filter(row =>
    (!globalMaker || String(row.maker ?? '') === globalMaker) && (!globalYear || String(row.my ?? '') === globalYear) &&
    (!activeFilters.maker.length || activeFilters.maker.includes(String(row.maker ?? ''))) &&
    (!activeFilters.model.length || activeFilters.model.includes(String(row.model ?? ''))) &&
    inYearPicks(activeFilters.my, row.my) &&
    (!activeFilters.segment.length || activeFilters.segment.includes(String(row.class ?? ''))) &&
    (!activeFilters.pt.length || activeFilters.pt.includes(String(row.pt ?? ''))) &&
    inMsrpBands(activeFilters.msrp, Number(row.msrp)) &&
    inDatePicks(activeFilters.added, row.created_at)
  ), [rows, globalMaker, globalYear, JSON.stringify(activeFilters)])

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
    { id: 'year', title: 'Year', fieldKeys: ['my'], groups: [{ key: 'my', label: 'Years', values: yearOptions }], range: 'year' as const },
    { id: 'msrp', title: 'MSRP', fieldKeys: ['msrp'], groups: [], range: 'msrp' as const },
    { id: 'trim', title: 'Trim', fieldKeys: ['trim', 'pt'], groups: [{ key: 'trim', label: 'Trims', values: allGradeOptions }, { key: 'pt', label: 'Powertrains', values: options('pt') }] },
    ...featureSections.map(section => ({ ...section, fieldKeys: section.keys, groups: [] as { key: string; label: string; values: string[] }[] })),
    { id: 'other', title: 'Other', fieldKeys: otherFieldKeys, groups: [] as { key: string; label: string; values: string[] }[] },
    { id: 'search', title: 'Search', fieldKeys: dataKeys, groups: [] as { key: string; label: string; values: string[] }[] },
  ]
  const variableSearchKeys = dataKeys.filter(key => `${identityLabels[key] ?? fullLabel(key)} ${key}`.toLowerCase().includes(variableSearch.trim().toLowerCase()))

  const effectiveXAxis = groupBy && selectedDataPoints.includes(groupBy) && dataKeys.includes(groupBy) ? groupBy : ''
  const effectiveYAxis = yAxis === '__count' || (selectedDataPoints.includes(yAxis) && dataKeys.includes(yAxis)) ? yAxis : ''
  const selectedMeasures = effectiveYAxis ? [effectiveYAxis] : []
  const effectiveColorBy = colorBy.filter(key => selectedDataPoints.includes(key) && dataKeys.includes(key))
  // The chosen sections (used by the graphs, as before)
  const sectionFields = [...new Set(selectedDataPoints)].filter(key => dataKeys.includes(key))
  // All columns, identity first: shown in the Database (narrowed by its Groups filter) and in a SubSet with no sections
  const allColumns = [...new Set([...DATABASE_COLUMNS, ...dataKeys])].filter(key => dataKeys.includes(key))
  const baseTableFields = isDatabase
    ? (dbFilters.groups.length ? allColumns.filter(key => DATABASE_COLUMNS.includes(key) || dbFilters.groups.some(group => inColumnGroup(key, group))) : allColumns)
    : selectedDataPoints.length ? [...new Set(selectedDataPoints)].filter(key => dataKeys.includes(key)) : allColumns
  // The Database also shows when each record was added, right after its Data Source
  const tableFields = isDatabase && baseTableFields.includes('data_source')
    ? baseTableFields.flatMap(key => (key === 'data_source' ? [key, 'created_at'] : [key]))
    : baseTableFields

  const graphAxisSections = [
    { title: 'Identity', keys: ['maker', 'model', 'my', 'trim', 'pt', 'class'].filter(key => dataKeys.includes(key)) },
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
  // The Groups filter narrows which columns the axis and color menus offer (vehicle identity is always offered)
  const inChosenGroups = (key: string) => !activeFilters.groups.length || DATABASE_COLUMNS.includes(key) || activeFilters.groups.some(group => inColumnGroup(key, group))
  const axisSections = graphAxisSections.map(section => ({ ...section, keys: section.keys.filter(inChosenGroups) })).filter(section => section.keys.length)
  const yAxisSections = graphYAxisSections.map(section => ({ ...section, keys: section.keys.filter(inChosenGroups) })).filter(section => section.keys.length)
  const chartFieldValue = (row: FeatureRow, key: string) => isFeatureKey(key) ? valueText(row, key) : display(row[key])
  const axisValues = Object.fromEntries(sectionFields.map(key => [key, [...new Set(results.map(row => chartFieldValue(row, key)).filter(value => value !== '—'))]]))

  const chartData = useMemo(() => {
    const grouped = new Map<string, FeatureRow[]>()
    results.filter(row => {
      const category = effectiveXAxis
        ? (isFeatureKey(effectiveXAxis) ? valueText(row, effectiveXAxis) : display(row[effectiveXAxis]))
        : '—'
      const numericCategory = Number(category.replace(/[$,]/g, ''))
      const xRange = axisRanges.x
      const inRange = category === '—' || (Number.isNaN(numericCategory)
        ? !axisExcluded.x.includes(category)
        : (!xRange.min || numericCategory >= Number(xRange.min)) && (!xRange.max || numericCategory <= Number(xRange.max)))
      const yValue = effectiveYAxis && effectiveYAxis !== '__count' ? chartValue(row, effectiveYAxis) : null
      const yCategory = effectiveYAxis && effectiveYAxis !== '__count' ? chartFieldValue(row, effectiveYAxis) : '—'
      const yValues = effectiveYAxis ? axisValues[effectiveYAxis] ?? [] : []
      const yNumeric = yValues.length > 0 && yValues.every(value => Number.isFinite(Number(value.replace(/[$,]/g, ''))))
      const yInRange = effectiveYAxis === '__count' || (yNumeric
        ? yValue != null && (!axisRanges.y.min || yValue >= Number(axisRanges.y.min)) && (!axisRanges.y.max || yValue <= Number(axisRanges.y.max))
        : !axisExcluded.y.includes(yCategory))
      return inRange && yInRange
    }).forEach(row => {
      const category = effectiveXAxis
        ? (isFeatureKey(effectiveXAxis) ? valueText(row, effectiveXAxis) : display(row[effectiveXAxis]))
        : '—'
      if (category !== '—' && !axisExcluded.x.includes(category)) grouped.set(category, [...(grouped.get(category) ?? []), row])
    })
    return [...grouped.entries()].map(([category, categoryRows]) => {
      const point: ChartPoint = { category }
      if (effectiveYAxis === '__count') {
        point.__count = categoryRows.length
      } else if (effectiveYAxis) {
        const values = categoryRows.map(row => chartValue(row, effectiveYAxis)).filter((value): value is number => value != null)
        if (values.length) point[effectiveYAxis] = values.reduce((sum, value) => sum + value, 0) / values.length
      }
      if (effectiveColorBy.length) {
        const colorKey = effectiveColorBy[0]
        const excludedValues = new Set(variableValueExcluded[colorKey] ?? [])
        const values = [...new Set(categoryRows.map(row => chartFieldValue(row, colorKey)).filter(value => value !== '—' && !excludedValues.has(value)))]
        values.forEach(value => {
          const segmentKey = `__segment__${value}`
          const matchingRows = categoryRows.filter(row => chartFieldValue(row, colorKey) === value)
          const segmentValue = effectiveYAxis === '__count'
            ? matchingRows.length
            : matchingRows.map(row => chartValue(row, effectiveYAxis)).filter((value): value is number => value != null).reduce((sum, value) => sum + value, 0)
          point[segmentKey] = segmentValue
        })
        const excludedRows = categoryRows.filter(row => excludedValues.has(chartFieldValue(row, colorKey)))
        if (excludedRows.length) {
          point.__segment__Other = effectiveYAxis === '__count'
            ? excludedRows.length
            : excludedRows.map(row => chartValue(row, effectiveYAxis)).filter((value): value is number => value != null).reduce((sum, value) => sum + value, 0)
        }
        point.colorCategory = values.join(' / ')
      }
      return point
    })
  }, [results, effectiveXAxis, effectiveYAxis, effectiveColorBy, axisRanges, axisExcluded, variableValueExcluded, axisValues])
  const colorValueColors = Object.fromEntries([...new Set(chartData.map(point => String(point.colorCategory ?? '')))].filter(Boolean).map((value, index) => [value, variableColorPalette[index % variableColorPalette.length]]))
  const selectedColorValues = Object.fromEntries(effectiveColorBy.filter(key => sectionFields.includes(key)).map(key => [key, [...new Set(results.map(row => isFeatureKey(key) ? valueText(row, key) : display(row[key])).filter(value => value !== '—'))]]))
  const colorValueMap = Object.fromEntries([...new Set(chartData.map(point => String(point.colorCategory ?? '')))].filter(Boolean).map((value, index) => {
    const firstValue = value.split(' / ')[0]
    const key = effectiveColorBy[0]
    return [value, (key && variableValueColors[key]?.[firstValue]) ?? variableColorPalette[index % variableColorPalette.length]]
  }))
  const stackValues = effectiveColorBy.length ? [...new Set(results.map(row => chartFieldValue(row, effectiveColorBy[0])).filter(value => value !== '—' && !(variableValueExcluded[effectiveColorBy[0]] ?? []).includes(value)))] : []
  if (effectiveColorBy.length && (variableValueExcluded[effectiveColorBy[0]] ?? []).some(value => results.some(row => chartFieldValue(row, effectiveColorBy[0]) === value))) stackValues.push('Other')
  const stackKeys = stackValues.map(value => `__segment__${value}`)
  const stackColors = Object.fromEntries(stackValues.map((value, index) => [ `__segment__${value}`, variableValueColors[effectiveColorBy[0]]?.[value] ?? variableColorPalette[index % variableColorPalette.length] ]))
  const sortedResults = useMemo(() => {
    if (!tableSort) return results
    return [...results].sort((a, b) => {
      const left = display(a[tableSort.key])
      const right = display(b[tableSort.key])
      const leftNumber = Number(left.replace(/[$,]/g, ''))
      const rightNumber = Number(right.replace(/[$,]/g, ''))
      const order = Number.isNaN(leftNumber) || Number.isNaN(rightNumber)
        ? left.localeCompare(right, undefined, { numeric: true })
        : leftNumber - rightNumber
      return tableSort.direction === 'asc' ? order : -order
    })
  }, [results, tableSort])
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
    const colorKey = effectiveColorBy.length ? String(point.colorCategory ?? '') : category
    return [category, categoryColors[colorKey] ?? categoryColors[category] ?? (effectiveColorBy.length ? colorValueMap[colorKey] ?? colorValueColors[colorKey] : chartColors[0]) ?? chartColors[0]]
  }))

  // Thumbnail for this graph's card on the Graphs page: the plotted values (stacks summed) and their colors
  const previewJson = isDatabase || loading ? '' : JSON.stringify({
    kind: chartKind,
    points: visibleChartData.slice(0, 24).map(point => ({
      value: stackKeys.length
        ? stackKeys.reduce((sum, key) => sum + Number(point[key] ?? 0), 0)
        : Number(point[visibleMeasures[0]] ?? 0) || 0,
      color: categoryColorMap[String(point.category)] ?? chartColors[0],
    })),
  })
  useEffect(() => {
    if (previewJson) saveGraphPreview(sessionId, JSON.parse(previewJson))
  }, [previewJson, sessionId])

  // Save to slides (the graph page's heading button): the plotted graph as an editable chart slide
  function saveGraphSlide() {
    if (!effectiveXAxis || !visibleChartData.length) throw new Error('Pick an X axis and a Y axis first.')
    const labels = visibleChartData.map(point => String(point.category))
    const value = (point: Record<string, string | number>, key: string) => Math.round(Number(point[key] ?? 0) * 100) / 100
    const series = stackKeys.length
      ? stackKeys.map(key => ({ name: key.replace(/^__segment__/, ''), values: visibleChartData.map(point => value(point, key)) }))
      : [{ name: variableLabel(visibleMeasures[0] ?? '__count'), values: visibleChartData.map(point => value(point, visibleMeasures[0] ?? '__count')) }]
    const filtersText = [activeFilters.maker.join(', '), activeFilters.model.join(', '), activeFilters.my.map(value => pickLabel('year', value)).join(', '), activeFilters.msrp.map(value => pickLabel('msrp', value)).join(', ')].filter(Boolean).join(' · ')
    saveSlide({
      origin: 'Graph builder',
      title: workspace.title || displayTitle,
      subtitle: [displayTitle, filtersText || 'All records', `${results.length} records`].join(' · '),
      chart: {
        type: chartKind, labels, series, stacked: stackKeys.length > 0,
        colors: chartKind === 'pie' ? pieSliceColors(labels, categoryColorMap) : stackKeys.length ? stackKeys.map(key => stackColors[key]) : [categoryColorMap[labels[0]] ?? chartColors[0]],
      },
    })
  }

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

  function resetChartColors() {
    const keys = sortedChartData.map(point => effectiveColorBy.length ? String(point.colorCategory ?? '') : String(point.category)).filter(Boolean)
    setCategoryColors(Object.fromEntries([...new Set(keys)].map(key => [key, chartColors[0]])))
    resetVariableColorScheme()
  }

  function resetVariableColorScheme() {
    setVariableColors(Object.fromEntries(effectiveColorBy.map(key => [key, chartColors[0]])))
    setVariableValueColors(Object.fromEntries(effectiveColorBy.map(key => [key, Object.fromEntries((selectedColorValues[key] ?? []).map(value => [value, chartColors[0]]))])))
  }

  /** The Variable Color dropdown's Reset: untick every variable in it and drop their colors and hidden values, so the
   *  graph goes back to having no color variable. */
  function resetColorMenu() {
    setColorBy([])
    setVariableColors({})
    setVariableValueColors({})
    setVariableValueExcluded({})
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

  // Database filter choices from the records (Model cascades from the chosen makes; years newest first)
  const distinct = (list: FeatureRow[], key: string) => [...new Set(list.map(row => String(row[key] ?? '')).filter(Boolean))]
  const asOptions = (values: string[]) => values.map(value => ({ value, label: value }))
  const dbMakeOptions = asOptions(distinct(rows, 'maker').sort())
  const dbModelOptions = asOptions(distinct(activeFilters.maker.length ? rows.filter(row => activeFilters.maker.includes(String(row.maker ?? ''))) : rows, 'model').sort())
  const dbYearOptions = asOptions(distinct(rows, 'my').sort().reverse())
  const dbSegmentOptions = asOptions(distinct(rows, 'class').filter(value => value !== 'null').sort())
  const dbPtOptions = asOptions(distinct(rows, 'pt').filter(value => value !== 'null').sort())
  // Make, Model, MSRP, Year, Segment, Powertrain and Groups with Reset: the Database's filters, also used by every graph
  // Preview of a second layout, opened with ?filters=more: Make, Model, MSRP and Year in the heading, the rest under "More filters"
  const moreFiltersLayout = isDatabase && new URLSearchParams(window.location.search).get('filters') === 'more'
  const compactFilterRow = <div className="database-filter-row" aria-label="Database filters">
    <span className="database-filter-heading">Filters</span>
    <MultiFilter label="Make" options={dbMakeOptions} selected={activeFilters.maker} onChange={values => setDbFilter('maker', values)} />
    <MultiFilter label="Model" options={dbModelOptions} selected={activeFilters.model} onChange={values => setDbFilter('model', values)} />
    <MultiFilter label="MSRP" options={MSRP_OPTIONS} selected={activeFilters.msrp} onChange={values => setDbFilter('msrp', values)} range="msrp" />
    <MultiFilter label="Year" options={dbYearOptions} selected={activeFilters.my} onChange={values => setDbFilter('my', values)} range="year" />
    <MoreFilters active={[activeFilters.segment, activeFilters.pt, activeFilters.added, activeFilters.groups].filter(list => list.length).length}>
      <MultiFilter label="Segment" options={dbSegmentOptions} selected={activeFilters.segment} onChange={values => setDbFilter('segment', values)} />
      <MultiFilter label="Powertrain" options={dbPtOptions} selected={activeFilters.pt} onChange={values => setDbFilter('pt', values)} />
      <MultiFilter label="Date Added" options={DATE_OPTIONS} selected={activeFilters.added} onChange={values => setDbFilter('added', values)} range="date" />
      <MultiFilter label="Groups" options={COLUMN_GROUPS.map(title => ({ value: title, label: title }))} selected={activeFilters.groups} onChange={values => setDbFilter('groups', values)} />
    </MoreFilters>
    <ResetFilters onClick={() => setActiveFilters(NO_DATABASE_FILTERS)} disabled={!dbFiltersOn} title="Reset filters: show every make, model, price, year, segment, powertrain, date added and column" />
  </div>
  const filterRow = <div className="database-filter-row" aria-label={isDatabase ? 'Database filters' : 'Graph filters'}>
    <span className="database-filter-heading">Filters</span>
    <MultiFilter label="Make" options={dbMakeOptions} selected={activeFilters.maker} onChange={values => setDbFilter('maker', values)} />
    <MultiFilter label="Model" options={dbModelOptions} selected={activeFilters.model} onChange={values => setDbFilter('model', values)} />
    <MultiFilter label="MSRP" options={MSRP_OPTIONS} selected={activeFilters.msrp} onChange={values => setDbFilter('msrp', values)} range="msrp" />
    <MultiFilter label="Year" options={dbYearOptions} selected={activeFilters.my} onChange={values => setDbFilter('my', values)} range="year" />
    <MultiFilter label="Segment" options={dbSegmentOptions} selected={activeFilters.segment} onChange={values => setDbFilter('segment', values)} />
    <MultiFilter label="Powertrain" options={dbPtOptions} selected={activeFilters.pt} onChange={values => setDbFilter('pt', values)} />
    <MultiFilter label="Date Added" options={DATE_OPTIONS} selected={activeFilters.added} onChange={values => setDbFilter('added', values)} range="date" />
    <MultiFilter label="Groups" options={COLUMN_GROUPS.map(title => ({ value: title, label: title }))} selected={activeFilters.groups} onChange={values => setDbFilter('groups', values)} />
    <ResetFilters onClick={() => setActiveFilters(NO_DATABASE_FILTERS)} disabled={!dbFiltersOn} title="Reset filters: show every make, model, price, year, segment, powertrain, date added and column" />
  </div>

  return (
    <div className={`database-workspace${isDatabase ? ' is-database' : ''}`}>
      {isDatabase ? (
        /* Main Database: same toolbar, with the blue database mark, no Data / Graphs switch, and the Database's own actions */
        <SheetHeader
          leading={{ icon: <Database className="h-4 w-4" aria-hidden="true" />, label: 'FCRI Database', tone: 'brand' }}
          title="FCRI Database"
          subtitle={loading ? 'Loading records…' : sortedResults.length === rows.length ? `Showing all ${rows.length.toLocaleString()} records` : `Showing ${sortedResults.length.toLocaleString()} of ${rows.length.toLocaleString()} records`}
          actions={<>
            <SheetZoomControls {...sheetZoom} />
            <SheetDownloadButton onClick={() => downloadCsv('fcri_database', tableFields.filter((field, index) => tableFields.indexOf(field) === index), sortedResults)} />
            <button
              type="button"
              className="sheet-action is-blue"
              onClick={() => {
                const like = sortedResults[0] ?? rows[0]
                openRowEditor(null, {}, like ? editableColumns(like) : [])
              }}
              title="Add a record by hand"
              data-tour="db-add"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Data</span>
            </button>
            {onOpenGraphs && (
              <button type="button" className="sheet-action is-blue" onClick={onOpenGraphs} title="Open Graphs to build and compare graphs">
                <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Graphs</span>
              </button>
            )}
          </>}
          // Filters on their own full-width bar under the title and actions, so they always fit on one line (always
          // shown, so a filter that matches nothing can be undone)
          below={moreFiltersLayout ? undefined : filterRow}
        >{moreFiltersLayout ? compactFilterRow : null}</SheetHeader>
      ) : (
      /* Toolbar shared with the main Database page: back button in place of its icon, then the SubSet name */
      <SheetHeader
        leading={{ icon: <ArrowLeft className="h-4 w-4" aria-hidden="true" />, label: 'Back to Graphs', onClick: onDashboard }}
        title={<input
          className="sheet-title sheet-title-input"
          aria-label="Graph name"
          style={{ width: `${Math.max(8, Math.min(32, workspace.title.length + 2))}ch` }}
          value={workspace.title}
          onChange={event => updateWorkspace('title', event.target.value)}
          onBlur={event => updateWorkspace('title', event.target.value.trim() || 'Untitled Graph')}
        />}
        subtitle={loading ? 'Loading records…' : `${sortedResults.length} of ${rows.length} records`}
        actions={<>
          {/* Graphs go to the slides; the Excel (CSV) download lives in the Database */}
          <SaveSlideButton className="sheet-action" style={{}} icon={<Presentation className="h-3.5 w-3.5" aria-hidden="true" />} onSave={saveGraphSlide} />
        </>}
      >
        {/* The same filters as the main Database pick the records this graph uses */}
        {filterRow}
      </SheetHeader>
      )}

      <main className="workspace-content">
        {error && <div role="alert" className="workspace-error">{error} <button type="button" onClick={() => setReload(value => value + 1)}>Retry</button></div>}

        <div className={`workspace-layout${selectionCollapsed ? ' is-selection-collapsed' : ''}`}>
          <section className="workspace-main" role="tabpanel" aria-label={activeTab === 'data' ? 'Vehicle database' : 'Vehicle graphs'}>
            {activeTab === 'data' ? (
              loading ? <p className="workspace-empty">Loading vehicle records…</p>
                : <>
                  {/* The main Database's filters live in its header; SubSets keep the Add section bar here */}
                  {!isDatabase && results.length > 0 && (
                  <div className="data-column-toolbar" ref={dataToolbarRef}>
                    <button type="button" className="add-column-button" onClick={() => setVariableMenuOpen(open => !open)}>+ Add section</button>
                    {selectedDataPoints.map(field => <button type="button" className={`data-column-chip${draggedField === field ? ' is-dragging' : ''}${dragOverField === field ? ' is-drag-over' : ''}`} key={field} draggable onDragStart={event => { setDraggedField(field); event.dataTransfer.effectAllowed = 'move' }} onDragOver={event => {
                      event.preventDefault()
                      if (draggedField && draggedField !== field) {
                        setSelectedDataPoints(current => {
                          const from = current.indexOf(draggedField)
                          const to = current.indexOf(field)
                          if (from < 0 || to < 0 || from === to) return current
                          const next = [...current]
                          next.splice(from, 1)
                          next.splice(to, 0, draggedField)
                          return next
                        })
                        setDragOverField(field)
                      }
                    }} onDragEnd={() => { setDraggedField(''); setDragOverField('') }} onClick={() => setSelectedDataPoints(current => current.filter(item => item !== field))}>{variableLabel(field)} ×</button>)}
                    {variableMenuOpen && <VariableMenu
                      sections={variableSections}
                      selectedDataPoints={selectedDataPoints}
                      variableSearch={variableSearch}
                      setVariableSearch={setVariableSearch}
                      toggleVariableField={toggleVariableField}
                      yearRange={yearRange}
                      msrpRange={msrpRange}
                      setRangeValue={setRangeValue}
                      selectedColorValues={selectedColorValues}
                      variableValueColors={variableValueColors}
                      setVariableValueColors={setVariableValueColors}
                      variableValueExcluded={variableValueExcluded}
                      setVariableValueExcluded={setVariableValueExcluded}
                      resetVariableColors={resetVariableColorScheme}
                    />}
                  </div>
                  )}
                  {results.length
                    ? <DatabaseTable rows={sortedResults} fields={tableFields} sort={tableSort} setSort={setTableSort} zoom={sheetZoom.zoom} wheelRef={sheetZoom.wheelRef} editable={isDatabase} />
                    : <p className="workspace-empty">No vehicle records match these filters.</p>}
                  {/* Main Database: the original record-count footer */}
                  {isDatabase && <div className="database-footer">
                    <span>{sortedResults.length === rows.length ? `${rows.length} records` : `${sortedResults.length} of ${rows.length} records`}</span>
                    <span className="database-footer-hint">Scroll to see every record</span>
                  </div>}
                </>
            ) : (
              <div className="graph-view">
                <div className="graph-toolbar">
                  <div className="chart-kind-options" aria-label="Chart type">
                    {(['bar', 'line', 'pie'] as const).map(kind => <button key={kind} type="button" aria-pressed={chartKind === kind} onClick={() => setChartKind(kind)}>{kind}</button>)}
                  </div>
                  <div className="chart-tools">
                    <GraphAxes
                      effectiveXAxis={effectiveXAxis}
                      effectiveYAxis={effectiveYAxis}
                      effectiveColorBy={effectiveColorBy}
                      graphAxisSections={axisSections}
                      graphYAxisSections={yAxisSections}
                      variableLabel={variableLabel}
                      setGroupBy={setGroupBy}
                      setYAxis={setYAxis}
                      setColorBy={setColorBy}
                      selectedDataPoints={selectedDataPoints}
                      setSelectedDataPoints={setSelectedDataPoints}
                      setCategoryOrder={setCategoryOrder}
                      selectedOptions={selectedDataPoints}
                      allOptions={dataKeys.filter(key => key !== '__count')}
                      variableColors={variableColors}
                      setVariableColors={setVariableColors}
                      variableSections={variableSections}
                      yearRange={yearRange}
                      msrpRange={msrpRange}
                      setRangeValue={setRangeValue}
                      selectedColorValues={selectedColorValues}
                      variableValueColors={variableValueColors}
                      setVariableValueColors={setVariableValueColors}
                      variableValueExcluded={variableValueExcluded}
                      setVariableValueExcluded={setVariableValueExcluded}
                      resetVariableColors={resetColorMenu}
                      axisRanges={axisRanges}
                      setAxisRanges={setAxisRanges}
                      axisExcluded={axisExcluded}
                      setAxisExcluded={setAxisExcluded}
                      axisValues={axisValues}
                    />
                    {chartKind === 'line' && <button type="button" className="trend-line-toggle" aria-pressed={trendLine} onClick={() => setTrendLine(value => !value)}>{trendLine ? 'Remove trend line' : 'Add trend line'}</button>}
                    <div className="chart-sort-boundary" ref={sortBoundaryRef}>
                      <button type="button" className="chart-sort-toggle" aria-expanded={sortOpen} onClick={() => setSortOpen(open => !open)}>Sort</button>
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
                      <label>Position
                        <select value={chartPosition} onChange={event => setChartPosition(event.target.value as ChartPosition)}>
                          <option value="default">Standard labels</option>
                          <option value="slanted">Slanted labels</option>
                        </select>
                      </label>
                      <p>Drag to reorder or hide an item.</p>
                      <ol className="category-order-list">
                        {sortedChartData.map((point, index) => {
                          const category = String(point.category)
                          const isHidden = hiddenCategories.includes(category)
                          return <li key={category} draggable onDragStart={event => { setDraggedCategory(category); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', category) }} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); reorderCategory(category) }} onDragEnd={() => setDraggedCategory('')}>
                            <span className="category-drag-handle" aria-hidden="true">::</span>
                            <span className={isHidden ? 'is-hidden' : ''}>{category}</span>
                            <button type="button" onClick={() => toggleCategory(category)}>{isHidden ? 'Show' : 'Hide'}</button>
                          </li>
                        })}
                      </ol>
                      </section>}
                    </div>
                  </div>
                </div>
                {loading ? <p className="workspace-empty">Loading graph data…</p>
                  : !results.length ? <p className="workspace-empty">No vehicle records match these filters.</p>
                    : !selectedMeasures.length ? <p className="workspace-empty">Select a measurable data point in the panel to build a graph.</p>
                      : chartKind === 'pie' && selectedMeasures.length !== 1 ? <p className="workspace-empty">Choose one data point for a pie chart.</p>
                        : !visibleChartData.length ? <p className="workspace-empty">All graph categories are hidden. Show one in Sort.</p>
                          : <div className="graph-canvas"><Suspense fallback={<p className="workspace-empty">Preparing graph…</p>}><ChartView kind={chartKind} data={chartKind === 'pie' ? visiblePieData : visibleChartData} metrics={visibleMeasures} colors={metricColorMap} categoryColors={categoryColorMap} xAxisLabel={chartKind === 'pie' ? 'Variable 1' : variableLabel(effectiveXAxis)} yAxisLabel={chartKind === 'pie' ? 'Variable 2' : selectedMeasures.map(variableLabel).join(', ')} xAxisTickAngle={chartPosition === 'slanted' ? -35 : 0} showTrendLine={chartKind === 'line' && trendLine} stackKeys={stackKeys} stackColors={stackColors} /></Suspense></div>}
              </div>
            )}
          </section>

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

const columnLabel = (field: string) => identityLabels[field] ?? featureLabel(field)
// Database column headings as words: "dr_cush_ext" reads "DR Cushion Extension". Seat-row prefixes and acronyms stay
// in capitals (DR driver, AS passenger, FR front row, MID 2nd row, RR 3rd row); shortened words are spelled out.
const HEADING_NAMES: Record<string, string> = {
  maker: 'Make', my: 'Model Year', pt: 'Powertrain', trim_matl: 'Trim Material', created_at: 'Date Added',
}
const HEADING_WORDS: Record<string, string> = {
  dr: 'DR', as: 'AS', fr: 'FR', mid: 'MID', rr: 'RR', msrp: 'MSRP', avs: 'AVS', hr: 'HR', res: 'RES', f: 'F', d: 'D', g: 'G',
  cush: 'Cushion', ext: 'Extension', adj: 'Adjustment', wt: 'Weight', ctr: 'Center', matl: 'Material',
}
export const databaseHeading = (field: string) => HEADING_NAMES[field]
  ?? field.split('_').filter(Boolean).map(word => HEADING_WORDS[word.toLowerCase()] ?? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(' ')
  .replace(/\bF D\b/, 'F/D').replace(/\bZero G\b/, 'Zero-G')
/** "Oct 5, 2026" from a stored timestamp. */
const dateText = (value: unknown) => {
  const date = new Date(String(value ?? ''))
  return value && !Number.isNaN(date.getTime()) ? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : ''
}
/** Plain (non-badge) cell text: MSRP as dollars, everything else as stored. */
const cellText = (row: FeatureRow, field: string) => {
  const value = row[field]
  if (field === 'created_at') return dateText(value) || display(value)
  return field === 'msrp' && value != null && value !== '' && !Number.isNaN(Number(value)) ? `$${Number(value).toLocaleString()}` : display(value)
}
/** Seat features show as Standard / Option badges; vehicle specs (MSRP, seats, weight…) and identity fields as plain text. */
const isBadgeField = (field: string) => isFeatureKey(field) && groupOf(field) !== 'Vehicle'
/** Emphasis carried over from the original Database: make and model bold, MSRP green, empty values muted. */
const cellTone = (row: FeatureRow, field: string, plain = false) =>
  !plain && isBadgeField(field) ? '' : row[field] == null || row[field] === '' ? 'is-empty' : field === 'maker' || field === 'model' ? 'is-key' : field === 'msrp' ? 'is-price' : ''

/** `editable` (main Database): double-click a cell to edit its value; click a row number to edit the trim. */
function DatabaseTable({ rows, fields, sort, setSort, zoom, wheelRef, editable = false }: { rows: FeatureRow[], fields: string[], sort: { key: string, direction: 'asc' | 'desc' } | null, setSort: (value: { key: string, direction: 'asc' | 'desc' } | null) => void, zoom: number, wheelRef: (el: HTMLElement | null) => void, editable?: boolean }) {
  const columns = fields.filter((field, index) => fields.indexOf(field) === index)
  const toggleSort = (field: string) => setSort(sort?.key === field ? (sort.direction === 'asc' ? { key: field, direction: 'desc' } : null) : { key: field, direction: 'asc' })
  // One continuous list: only the rows scrolled into view are drawn (zoom-aware). Column widths are set once
  // from every row so they stay put while rows scroll in and out; badges get a little extra room.
  const virtual = useVirtualRows(rows.length, { scale: zoom })
  const scrollRef = useCallback((el: HTMLElement | null) => {
    virtual.scrollRef(el)
    return wheelRef(el)
  }, [virtual.scrollRef, wheelRef])
  // The main Database (editable) shows stored values and field names, as the original Database did; SubSets show badges and labels
  const widths = useMemo(() => columnWidths(rows, columns, (row, field) => (!editable && isBadgeField(field) ? `${valueText(row, field)}xxx` : `${cellText(row, field)}${isManual(row, field) ? 'xxxxxxxx' : ''}`), { padding: 0, max: 36, headerExtra: 3, label: editable ? databaseHeading : columnLabel }), [rows, columns.join('|'), editable])
  // Selection: the clicked cell is outlined and its row number highlighted.
  const [selected, setSelected] = useState<{ row: number, col: number } | null>(null)
  // Main Database: clicking a cell also shows where its value came from (quote and source page)
  const [proof, setProof] = useState<{ row: FeatureRow, field: string, anchor: DOMRect } | null>(null)
  const closeProof = useCallback(() => setProof(null), [])
  return <div className="subset-sheet">
    <div ref={scrollRef} data-tour="db-table" className="database-table-wrap" role="region" aria-label="Scrollable vehicle data table" tabIndex={0}>
      <table className="database-table subset-table" style={{ zoom }}>
        <thead>
          <tr>
            <th className="subset-corner">{editable ? '# / Edit' : '#'}</th>
            {columns.map(field => <th scope="col" key={field} aria-sort={sort?.key === field ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}>
              <button type="button" className={`database-sort-button${sort?.key === field ? ' is-sorted' : ''}`} style={{ width: widths[field] }} onClick={() => toggleSort(field)}>
                <span className="min-w-0 truncate" title={editable ? field : undefined}>{editable ? databaseHeading(field) : columnLabel(field)}</span>
                <ArrowUpDown className="subset-sort-icon" aria-hidden="true" />
              </button>
            </th>)}
          </tr>
        </thead>
        <tbody>
          {virtual.padTop > 0 && <tr aria-hidden="true" style={{ height: virtual.padTop }}><td colSpan={columns.length + 1} /></tr>}
          {rows.slice(virtual.start, virtual.end).map((row, offset) => {
            const index = virtual.start + offset
            return <tr key={String(row.id ?? `${row.maker}-${row.model}-${row.my}-${row.trim}-${row.pt}-${index}`)} ref={offset === 0 ? virtual.measureRow : undefined}>
              <th scope="row" className={`subset-row-number${selected?.row === index ? ' is-selected' : ''}`}>
                <span className="subset-row-index">{index + 1}</span>
                {editable && <button type="button" className="subset-row-edit" onClick={() => openRowEditor(row)} title="Edit this trim" aria-label={`Edit ${String(row.model ?? '')} ${String(row.trim ?? '')}`}>✎</button>}
              </th>
              {columns.map((field, col) => <td
                key={field}
                onMouseDown={event => { if (proof?.row === row && proof.field === field) event.stopPropagation() }}
                onClick={event => {
                  setSelected({ row: index, col })
                  if (editable) setProof(proof?.row === row && proof.field === field ? null : { row, field, anchor: event.currentTarget.getBoundingClientRect() })
                }}
                onDoubleClick={editable ? () => { if (editableColumns(row).includes(field)) openValueEditor(row, field) } : undefined}
                title={editable ? `${cellText(row, field)} · click for source, double-click to edit` : undefined}
                className={selected?.row === index && selected?.col === col ? 'is-selected' : ''}
              >
                <div className={`truncate ${cellTone(row, field, editable)}`} style={{ width: widths[field] }}>
                  {editable
                    ? <>{cellText(row, field)}{isManual(row, field) && <ManualTag />}</>
                    : isBadgeField(field) ? <Badge row={row} field={field} /> : cellText(row, field)}
                </div>
              </td>)}
            </tr>
          })}
          {virtual.padBottom > 0 && <tr aria-hidden="true" style={{ height: virtual.padBottom }}><td colSpan={columns.length + 1} /></tr>}
        </tbody>
      </table>
      {!columns.length && <p className="workspace-empty">Select data points to show columns.</p>}
    </div>
    {proof && <EvidencePopover row={proof.row} field={proof.field} anchor={proof.anchor} onClose={closeProof} />}
  </div>
}

type VariableSection = {
  id: string
  title: string
  fieldKeys: string[]
  groups: { key: string, label: string, values: string[] }[]
  range?: 'year' | 'msrp'
}

function VariableMenu({
  sections,
  selectedDataPoints,
  variableSearch,
  setVariableSearch,
  toggleVariableField,
  setSelectedDataPoints,
  yearRange,
  msrpRange,
  setRangeValue,
  colorBy,
  setColorBy,
  variableColors,
  setVariableColors,
  selectedColorValues,
  variableValueColors,
  setVariableValueColors,
  variableValueExcluded,
  setVariableValueExcluded,
  resetVariableColors,
}: {
  sections: VariableSection[]
  selectedDataPoints: string[]
  variableSearch: string
  setVariableSearch: (value: string) => void
  toggleVariableField: (sectionId: string, key: string) => void
  setSelectedDataPoints?: (value: string[] | ((current: string[]) => string[])) => void
  yearRange: { min: string, max: string }
  msrpRange: { min: string, max: string }
  setRangeValue: (section: 'year' | 'msrp', edge: 'min' | 'max', value: string) => void
  colorBy?: string[]
  setColorBy?: (value: string[] | ((current: string[]) => string[])) => void
  variableColors?: Record<string, string>
  setVariableColors?: (value: Record<string, string> | ((current: Record<string, string>) => Record<string, string>)) => void
  selectedColorValues?: Record<string, string[]>
  variableValueColors?: Record<string, Record<string, string>>
  setVariableValueColors?: (value: Record<string, Record<string, string>> | ((current: Record<string, Record<string, string>>) => Record<string, Record<string, string>>)) => void
  variableValueExcluded?: Record<string, string[]>
  setVariableValueExcluded?: (value: Record<string, string[]> | ((current: Record<string, string[]>) => Record<string, string[]>)) => void
  resetVariableColors?: () => void
}) {
  const colorMenu = Boolean(colorBy)
  return <div className={`variable-menu${colorMenu ? ' variable-color-menu' : ''}`} role="dialog" aria-label={colorMenu ? 'Variable colors' : 'Add data table section'} onClick={event => event.stopPropagation()}>
    {colorMenu && <div className="variable-menu-sticky-header"><button type="button" onClick={resetVariableColors} title="Untick every variable here and clear their colors">Reset</button></div>}
    <input className="variable-search" aria-label="Find a variable" placeholder="Find a variable" value={variableSearch} onChange={event => setVariableSearch(event.target.value)} />
    {sections.map(section => <div className="variable-menu-section" key={section.id}>
      <strong>{section.title}</strong>
      {section.range && <div className="variable-menu-range">
        <input type="number" aria-label={`${section.title} minimum`} placeholder="Min" value={(section.range === 'year' ? yearRange : msrpRange).min} onChange={event => setRangeValue(section.range!, 'min', event.target.value)} />
        <input type="number" aria-label={`${section.title} maximum`} placeholder="Max" value={(section.range === 'year' ? yearRange : msrpRange).max} onChange={event => setRangeValue(section.range!, 'max', event.target.value)} />
      </div>}
      {section.fieldKeys.filter(key => !variableSearch || `${key} ${section.title}`.toLowerCase().includes(variableSearch.toLowerCase())).map(key =>
        <div key={key}>
          <label onClick={event => event.stopPropagation()}><input type="checkbox" checked={colorBy ? colorBy.includes(key) : selectedDataPoints.includes(key)} onChange={() => {
            if (colorBy && setColorBy) {
              const adding = !colorBy.includes(key)
              setColorBy(current => current.includes(key) ? current.filter(item => item !== key) : [...current, key])
              if (adding) setSelectedDataPoints?.(current => current.includes(key) ? current : [...current, key])
            } else toggleVariableField(section.id, key)
          }} /><span>{identityLabels[key] ?? featureLabel(key)}</span>{colorBy?.includes(key) && variableColors && setVariableColors && <input type="color" value={variableColors[key] ?? '#c0392b'} aria-label={`Change ${identityLabels[key] ?? featureLabel(key)} color`} onClick={event => event.stopPropagation()} onChange={event => setVariableColors(current => ({ ...current, [key]: event.target.value }))} />}</label>
          {colorBy?.includes(key) && selectedColorValues?.[key]?.length && <details className="variable-value-options" open>
            <summary>Choose {identityLabels[key] ?? featureLabel(key)} values</summary>
            {selectedColorValues[key].map(value => <label key={value}><input type="checkbox" checked={!(variableValueExcluded?.[key] ?? []).includes(value)} onChange={() => setVariableValueExcluded?.(current => ({ ...current, [key]: (current[key] ?? []).includes(value) ? current[key].filter(item => item !== value) : [...(current[key] ?? []), value] }))} /><span>{value}</span><input type="color" value={variableValueColors?.[key]?.[value] ?? variableColors?.[key] ?? '#c0392b'} aria-label={`Change ${value} color`} onChange={event => setVariableValueColors?.(current => ({ ...current, [key]: { ...(current[key] ?? {}), [value]: event.target.value } }))} /></label>)}
          </details>}
        </div>
      )}
    </div>)}
  </div>
}

function GraphAxes({
  effectiveXAxis,
  effectiveYAxis,
  effectiveColorBy,
  graphAxisSections,
  graphYAxisSections,
  variableLabel,
  setGroupBy,
  setYAxis,
  setColorBy,
  selectedDataPoints,
  setSelectedDataPoints,
  setCategoryOrder,
  selectedOptions,
  allOptions,
  variableColors,
  setVariableColors,
  variableSections,
  yearRange,
  msrpRange,
  setRangeValue,
  selectedColorValues,
  variableValueColors,
  setVariableValueColors,
  variableValueExcluded,
  setVariableValueExcluded,
  resetVariableColors,
  axisRanges,
  setAxisRanges,
  axisExcluded,
  setAxisExcluded,
  axisValues,
}: {
  effectiveXAxis: string
  effectiveYAxis: string
  effectiveColorBy: string[]
  graphAxisSections: { title: string, keys: string[] }[]
  graphYAxisSections: { title: string, keys: string[] }[]
  variableLabel: (key: string) => string
  setGroupBy: (value: string) => void
  setYAxis: (value: string) => void
  setColorBy: (value: string[] | ((current: string[]) => string[])) => void
  selectedDataPoints: string[]
  setSelectedDataPoints: (value: string[] | ((current: string[]) => string[])) => void
  setCategoryOrder: (value: string[]) => void
  selectedOptions: string[]
  allOptions: string[]
  variableColors: Record<string, string>
  setVariableColors: (value: Record<string, string> | ((current: Record<string, string>) => Record<string, string>)) => void
  variableSections: VariableSection[]
  yearRange: { min: string, max: string }
  msrpRange: { min: string, max: string }
  setRangeValue: (section: 'year' | 'msrp', edge: 'min' | 'max', value: string) => void
  selectedColorValues?: Record<string, string[]>
  variableValueColors?: Record<string, Record<string, string>>
  setVariableValueColors?: (value: Record<string, Record<string, string>> | ((current: Record<string, Record<string, string>>) => Record<string, Record<string, string>>)) => void
  variableValueExcluded?: Record<string, string[]>
  setVariableValueExcluded?: (value: Record<string, string[]> | ((current: Record<string, string[]>) => Record<string, string[]>)) => void
  resetVariableColors?: () => void
  axisRanges: ComparisonWorkspace['axisRanges']
  setAxisRanges: (value: ComparisonWorkspace['axisRanges'] | ((current: ComparisonWorkspace['axisRanges']) => ComparisonWorkspace['axisRanges'])) => void
  axisExcluded: ComparisonWorkspace['axisExcluded']
  setAxisExcluded: (value: ComparisonWorkspace['axisExcluded'] | ((current: ComparisonWorkspace['axisExcluded']) => ComparisonWorkspace['axisExcluded'])) => void
  axisValues: Record<string, string[]>
}) {
  const [openMenu, setOpenMenu] = useState<'x' | 'y' | 'color' | null>(null)
  const [search, setSearch] = useState('')
  const axisRowRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    setSearch('')
    if (!openMenu) return
    // Capture phase, so a click anywhere off the menu closes it even where the page stops the click
    const closeOnOutsideClick = (event: Event) => {
      if (axisRowRef.current && !axisRowRef.current.contains(event.target as Node)) setOpenMenu(null)
    }
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpenMenu(null) }
    document.addEventListener('pointerdown', closeOnOutsideClick, true)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick, true)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [openMenu])
  const addSelected = (value: string) => {
    if (value && !selectedDataPoints.includes(value)) setSelectedDataPoints(current => [...current, value])
  }
  // Every column, grouped as in the Database (and narrowed by its Groups filter); the search box finds one
  const matches = (key: string) => !search.trim() || `${variableLabel(key)} ${key}`.toLowerCase().includes(search.trim().toLowerCase())
  const grouped = (sections: { title: string, keys: string[] }[]) => sections.map(section => ({ ...section, keys: section.keys.filter(matches) })).filter(section => section.keys.length)
  const searchBox = <input className="variable-search" aria-label="Find a variable" placeholder="Find a variable" value={search} onChange={event => setSearch(event.target.value)} autoFocus />
  void selectedOptions; void allOptions; void variableSections
  const menu = (kind: 'x' | 'y' | 'color') => kind === 'color' ? <VariableMenu
    sections={grouped(graphAxisSections).map(section => ({ id: section.title, title: section.title, fieldKeys: section.keys, groups: [] }))}
    variableSearch={search}
    setVariableSearch={setSearch}
    toggleVariableField={() => undefined}
    selectedDataPoints={selectedDataPoints}
    setSelectedDataPoints={setSelectedDataPoints}
    yearRange={yearRange}
    msrpRange={msrpRange}
    setRangeValue={setRangeValue}
    colorBy={effectiveColorBy}
    setColorBy={setColorBy}
    variableColors={variableColors}
    setVariableColors={setVariableColors}
    selectedColorValues={selectedColorValues}
    variableValueColors={variableValueColors}
    setVariableValueColors={setVariableValueColors}
    variableValueExcluded={variableValueExcluded}
    setVariableValueExcluded={setVariableValueExcluded}
    resetVariableColors={resetVariableColors}
  /> : <div className="graph-variable-menu" role="dialog" aria-label={`${kind} axis variables`}>
    {searchBox}
    {[...(kind === 'y' && matches('__count') ? [{ title: '', keys: ['__count'] }] : []), ...grouped(kind === 'x' ? graphAxisSections : graphYAxisSections)].map(section => <div key={section.title || 'count'}>
    {section.title && <strong className="graph-variable-group">{section.title}</strong>}
    {section.keys.map(key => <label className="graph-variable-option" key={key}>
      <input type="checkbox" checked={kind === 'x' ? effectiveXAxis === key : kind === 'y' ? effectiveYAxis === key : effectiveColorBy.includes(key)} onChange={() => {
        if (kind === 'x') { setGroupBy(effectiveXAxis === key ? '' : key); setCategoryOrder([]); addSelected(key); setOpenMenu(null) }
        else if (kind === 'y') { setYAxis(effectiveYAxis === key ? '' : key); addSelected(key); setOpenMenu(null) }
        else setColorBy(current => current.includes(key) ? current.filter(item => item !== key) : [...current, key])
      }} />
      <span>{variableLabel(key)}</span>
    </label>)}
    </div>)}
    {!grouped(kind === 'x' ? graphAxisSections : graphYAxisSections).length && !(kind === 'y' && matches('__count')) && <p className="graph-variable-empty">No matching variables.</p>}
    {((kind === 'x' && effectiveXAxis) || (kind === 'y' && effectiveYAxis && effectiveYAxis !== '__count')) && (() => {
      const key = kind === 'x' ? effectiveXAxis : effectiveYAxis
      const values = axisValues[key] ?? []
      const numeric = values.length > 0 && values.every(value => Number.isFinite(Number(value.replace(/[$,]/g, ''))))
      return <div className="axis-filter-footer">
        <strong>{numeric ? 'Set range' : 'Include values'}</strong>
        {numeric ? <div className="axis-range-inputs"><input type="number" placeholder="Min" value={axisRanges[kind].min} onChange={event => setAxisRanges(current => ({ ...current, [kind]: { ...current[kind], min: event.target.value } }))} /><input type="number" placeholder="Max" value={axisRanges[kind].max} onChange={event => setAxisRanges(current => ({ ...current, [kind]: { ...current[kind], max: event.target.value } }))} /></div>
          : <div className="axis-value-checks">{values.map(value => <label key={value}><input type="checkbox" checked={!axisExcluded[kind].includes(value)} onChange={() => setAxisExcluded(current => ({ ...current, [kind]: current[kind].includes(value) ? current[kind].filter(item => item !== value) : [...current[kind], value] }))} />{value}</label>)}</div>}
      </div>
    })()}
  </div>
  const toggleMenu = (event: MouseEvent<HTMLButtonElement>, kind: 'x' | 'y' | 'color') => {
    event.preventDefault()
    event.stopPropagation()
    setOpenMenu(openMenu === kind ? null : kind)
  }
  return <div className="graph-axis-row" ref={axisRowRef} onClick={event => event.stopPropagation()}>
    <div className="graph-axis-picker"><span>X axis</span><button type="button" onClick={event => toggleMenu(event, 'x')}>{effectiveXAxis ? variableLabel(effectiveXAxis) : 'Select variable'} ▾</button>{openMenu === 'x' && menu('x')}</div>
    <div className="graph-axis-picker"><span>Y axis</span><button type="button" onClick={event => toggleMenu(event, 'y')}>{effectiveYAxis ? variableLabel(effectiveYAxis) : 'Select variable'} ▾</button>{openMenu === 'y' && menu('y')}</div>
    <div className="graph-axis-picker graph-color-picker" onClick={event => event.stopPropagation()}><span>Variable color <small>(optional)</small></span><button type="button" aria-haspopup="dialog" aria-expanded={openMenu === 'color'} onClick={event => toggleMenu(event, 'color')}>{effectiveColorBy.length ? `${effectiveColorBy.length} selected` : 'Select variables'} ▾</button>{openMenu === 'color' && <div className="graph-local-popup" onClick={event => event.stopPropagation()}>{menu('color')}</div>}</div>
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
