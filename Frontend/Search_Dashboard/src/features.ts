export type Row = Record<string, unknown>
export type Kind = 'yes' | 'option' | 'no' | 'err'

const VEHICLE: Record<string, string> = {
  msrp: 'MSRP (USD)', positions: 'Seating capacity', optional_positions: 'Optional seating capacity',
  trim_matl: 'Seat material', total_weight: 'Curb weight (kg)',
}
const PARTS: Record<string, string> = {
  recline: 'Recline', slide: 'Slide', height: 'Height', tilt: 'Cushion tilt', lumbar: 'Lumbar',
  cush_ext: 'Cushion extension', bolster_adj: 'Bolster adjust', memory: 'Memory', memory_position_count: 'Memory positions',
  massage: 'Massage', other: 'Other features', wt: 'Seat weight', heat: 'Heated', avs: 'Ventilated',
  res: 'Rear entertainment', hr_speaker: 'Headrest speakers', haptics: 'Haptic feedback', arrangement: 'Layout',
  option_arrangement: 'Optional layout', f_d: 'Fold-down', walk_in: 'Walk-in', walk_in_type: 'Walk-in type',
  row_removable: 'Removable row', ctr_removable: 'Removable center seat', remote_fold: 'Remote fold',
  remote_raise: 'Remote raise', zero_g: 'Zero-gravity', ottoman: 'Ottoman', row_wt: 'Row weight', passengers: 'Passengers',
}
// `prefix` names the group's columns; features added from the dashboard are `<prefix><name>` (veh_ for Vehicle).
export const GROUPS = [
  { title: 'Vehicle', prefix: 'veh_', match: (k: string) => k in VEHICLE || k.startsWith('veh_') },
  { title: 'Driver seat', prefix: 'dr_', match: (k: string) => k.startsWith('dr_') },
  { title: 'Passenger seat', prefix: 'as_', match: (k: string) => k.startsWith('as_') },
  { title: 'Front row', prefix: 'fr_', match: (k: string) => k.startsWith('fr_') },
  { title: '2nd row', prefix: 'mid_', match: (k: string) => k.startsWith('mid_') },
  { title: '3rd row', prefix: 'rr_', match: (k: string) => k.startsWith('rr_') },
]

export const isFeatureKey = (key: string) => GROUPS.some(g => g.match(key))
export const groupOf = (key: string) => GROUPS.find(g => g.match(key))?.title ?? ''
const part = (key: string) => key.split('_').slice(1).join('_')
// Added features have no label here, so their name is spelled out from the column ("veh_tow_hitch" → "Tow hitch").
const spelled = (key: string) => { const p = part(key).replace(/_/g, ' '); return p ? p[0].toUpperCase() + p.slice(1) : key }
export const featureLabel = (key: string) => VEHICLE[key] ?? PARTS[part(key)] ?? spelled(key)
// Seat functions Seat Insights can chart (yes / option / no); layouts, weights and free text are left out.
const NOT_BINARY = new Set(['arrangement', 'option_arrangement', 'wt', 'row_wt', 'passengers', 'walk_in_type', 'memory_position_count', 'other'])
export const isSeatInsightKey = (key: string) => isFeatureKey(key) && groupOf(key) !== 'Vehicle' && !NOT_BINARY.has(key.split('_').slice(1).join('_'))
export const fullLabel = (key: string) => key in VEHICLE ? VEHICLE[key] : `${groupOf(key)} · ${featureLabel(key)}`

export const provenanceOf = (row: Row, key: string): Row => {
  const all = row.provenance && typeof row.provenance === 'object' ? row.provenance as Row : {}
  const p = all[key]
  return p && typeof p === 'object' ? p as Row : {}
}

/** yes = documented/standard value, option = package or option only, no = NA, err = no source found. */
export function kindOf(row: Row, key: string): Kind {
  const value = row[key]
  const text = value == null ? '' : String(value).trim().toUpperCase()
  if (text === 'ERR' || (text === '' && provenanceOf(row, key).status === 'not_found')) return 'err'
  if (text === '' || ['NA', 'N/A', 'NONE', 'NO', '-'].includes(text)) return 'no'
  if (text.includes('OPTION')) return 'option'
  return 'yes'
}
/** How a trim has a feature, in the deck's PWR / MAN / NA and O / OPTION / NA vocabulary ("O" is standard). */
export type Cat = 'PWR' | 'Standard' | 'PWR option' | 'Option' | 'MAN' | 'NA' | 'Not found'
export function catOf(row: Row, key: string): Cat {
  const kind = kindOf(row, key)
  if (kind === 'err') return 'Not found'
  if (kind === 'no') return 'NA'
  const t = String(row[key]).toUpperCase()
  if (t.includes('PWR')) return t.includes('OPTION') ? 'PWR option' : 'PWR'
  if (t.includes('OPTION')) return 'Option'
  if (/\bMAN\b/.test(t)) return 'MAN'
  return 'Standard'
}
export const isAvailable = (row: Row, key: string) => ['yes', 'option'].includes(kindOf(row, key))
/** The value (or, with key 'trim', the trim itself) comes only from a third-party site, not the manufacturer. */
export const isUnofficial = (row: Row, key: string) => provenanceOf(row, key).status === 'third_party'

export function valueText(row: Row, key: string) {
  const value = row[key]
  const kind = kindOf(row, key)
  if (kind === 'err') return 'Not found'
  if (kind === 'no') return 'Not available'
  const text = String(value)
  if (text === 'O') return 'Standard'
  if (text === 'OPTION') return 'Option'
  if (key === 'msrp' && !Number.isNaN(Number(text))) return `$${Number(text).toLocaleString()}`
  return text
}

// Stable id for a row across tables (Excel and scraped ids can overlap).
export const rowKey = (row: Row) => `${row.data_source ?? ''}:${row.id ?? `${row.maker}|${row.model}|${row.my}|${row.trim}|${row.pt}`}`
/** A table built in the graph builder, handed to Seat Insights. */
export type InsightScope = { title: string, rowKeys: string[], columns: string[] }

/** A question asked on the home page, carried in the URL (#/insights?q=feature&feature=mid_avs&segment=MPV). */
export type Question = 'feature' | 'compare' | 'overview'
export type InsightPreset = { q?: Question, feature?: string, segment?: string, year?: string, target?: string }
/** Filters and columns handed from Insights to the table builder. */
export type TablePreset = { title: string, filters: Record<string, string[]>, columns: string[] }
const titleCase = (s: string) => s.length > 3 && s === s.toUpperCase() ? s[0] + s.slice(1).toLowerCase() : s
export const modelName = (row: Row) => `${titleCase(String(row.maker ?? ''))} ${row.model ?? ''}`.trim()

export const vehicleName = (row: Row) => `${row.maker ?? ''} ${row.model ?? ''} ${row.my ?? ''}`.trim()
