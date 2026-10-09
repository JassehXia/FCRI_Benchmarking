export type Row = Record<string, unknown>
export type Kind = 'pwr' | 'standard' | 'option' | 'man' | 'no' | 'err' | 'yes'
export type DetailedKind = 'pwr' | 'standard' | 'option' | 'man' | 'no' | 'err'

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

/** Detailed evaluation differentiating PWR, Standard (O), Option, Manual, NA, and ERR. */
export function detailedKindOf(row: Row, key: string): DetailedKind {
  const value = row[key]
  const text = value == null ? '' : String(value).trim().toUpperCase()
  if (text === 'ERR' || text === '?' || (text === '' && provenanceOf(row, key).status === 'not_found')) return 'err'
  if (text === '' || ['NA', 'N/A', 'NONE', 'NO', '-', '–'].includes(text)) return 'no'
  if (text.includes('OPTION') || text === 'OPT' || text.includes('OPT')) return 'option'
  if (text.includes('PWR')) return 'pwr'
  if (/\bMAN\b/.test(text)) return 'man'
  return 'standard'
}

export function kindOf(row: Row, key: string): DetailedKind {
  return detailedKindOf(row, key)
}

export const isAvailable = (row: Row, key: string) => ['pwr', 'standard', 'option', 'man', 'yes'].includes(kindOf(row, key))

export function valueText(row: Row, key: string) {
  const value = row[key]
  const kind = detailedKindOf(row, key)
  if (kind === 'err') return 'Not found'
  if (kind === 'no') return 'Not available'
  const text = String(value)
  if (text === 'O') return 'Standard'
  if (text === 'OPTION' || text === 'OPT') return 'Option'
  if (text === 'PWR') return 'Power'
  if (text === 'MAN') return 'Manual'
  if (key === 'msrp' && !Number.isNaN(Number(text))) return `$${Number(text).toLocaleString()}`
  return text
}

export function optionDetails(row: Row, key: string): { package?: string; cost?: string; note?: string } | null {
  const val = String(row[key] ?? '').toUpperCase()
  if (!val.includes('OPT') && detailedKindOf(row, key) !== 'option') return null
  const p = provenanceOf(row, key)
  const pkg = p.package ? String(p.package) : undefined
  const quote = p.quote ? String(p.quote) : ''
  const priceMatch = (quote + ' ' + (pkg ?? '')).match(/\$\s*([0-9,]+)/)
  const cost = priceMatch ? `$${priceMatch[1]}` : (val.includes('$') ? val : 'Package / trim option')
  return {
    package: pkg || 'Optional Equipment Package',
    cost: cost,
    note: p.applicability_quote ? String(p.applicability_quote) : (quote || undefined),
  }
}

export const vehicleName = (row: Row) => `${row.maker ?? ''} ${row.model ?? ''} ${row.my ?? ''}`.trim()
