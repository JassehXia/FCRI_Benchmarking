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
export const GROUPS = [
  { title: 'Vehicle', match: (k: string) => k in VEHICLE },
  { title: 'Driver seat', match: (k: string) => k.startsWith('dr_') },
  { title: 'Passenger seat', match: (k: string) => k.startsWith('as_') },
  { title: 'Front row', match: (k: string) => k.startsWith('fr_') },
  { title: '2nd row', match: (k: string) => k.startsWith('mid_') },
  { title: '3rd row', match: (k: string) => k.startsWith('rr_') },
]

export const isFeatureKey = (key: string) => GROUPS.some(g => g.match(key))
export const groupOf = (key: string) => GROUPS.find(g => g.match(key))?.title ?? ''
export const featureLabel = (key: string) => VEHICLE[key] ?? PARTS[key.split('_').slice(1).join('_')] ?? key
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
export const isAvailable = (row: Row, key: string) => ['yes', 'option'].includes(kindOf(row, key))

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

export const vehicleName = (row: Row) => `${row.maker ?? ''} ${row.model ?? ''} ${row.my ?? ''}`.trim()
