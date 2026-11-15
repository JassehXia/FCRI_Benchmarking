// The numbers behind the Benchmark Report (BenchmarkReport.tsx). Everything here is read straight from the
// database rows: no model call, so every figure in the PDF can be traced to a row in the Database.
import { catOf, featureLabel, groupOf, isFeatureKey, isSeatInsightKey, isUnofficial, modelName, type Cat, type Row } from './features'

/** How well a trim offers a feature: power/standard beats option beats manual beats none (as on Wins and Losses). */
export const LEVEL: Record<Cat, number | null> = { PWR: 3, Standard: 3, 'PWR option': 2, Option: 2, MAN: 1, NA: 0, 'Not found': null }
/** Short code shown in the report's tables, in the FCRI deck's vocabulary ("O" is standard). */
export const CODE: Record<Cat, string> = { PWR: 'PWR', Standard: 'O', 'PWR option': 'PWR opt', Option: 'OPT', MAN: 'MAN', NA: '–', 'Not found': '?' }
export const CAT_FILL: Record<Cat, string> = {
  PWR: '#1f6fb2', Standard: '#2e8b57', 'PWR option': '#7b4fa8', Option: '#e0a526', MAN: '#c4572a', NA: '#eceeeb', 'Not found': '#fde2e4',
}
export const CAT_INK: Record<Cat, string> = { PWR: '#fff', Standard: '#fff', 'PWR option': '#fff', Option: '#2b2410', MAN: '#fff', NA: '#6b716c', 'Not found': '#b4233c' }

export const SEAT_ROWS = [
  { id: 'fr', title: '1st row', groups: ['Driver seat', 'Passenger seat', 'Front row'] },
  { id: 'mid', title: '2nd row', groups: ['2nd row'] },
  { id: 'rr', title: '3rd row', groups: ['3rd row'] },
]

export const msrpOf = (r: Row) => Number(r.msrp) || 0 // 0 (a failed read) counts as no price
const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9+]/g, '')
// Trim names as scrapes write them ("XLE FWD", "LX [gas]") and as the Excel does ("XLE", "LX")
const trimKey = (v: unknown) => norm(String(v ?? '').toLowerCase().replace(/\[(gas|ice)\]|\b(fwd|awd|rwd|4wd|2wd|4x4|4x2)\b/g, ''))
const knownPt = (v: unknown) => { const pt = norm(v); return pt && pt !== 'unknown' && pt !== 'null' ? pt : '' }
const ACRONYMS = new Set(['BMW', 'GMC', 'MDX', 'RDX', 'TLX', 'ZDX', 'ADX', 'RAM', 'SUV', 'EV'])
/** "Honda PILOT" → "Honda Pilot", "KIA TELLURIDE" → "Kia Telluride"; codes such as CX-90 and QX60 stay as they are. */
export const displayName = (name: string) => name.split(' ').map(w =>
  /^[A-Z]{3,}$/.test(w) && !ACRONYMS.has(w) ? w[0] + w.slice(1).toLowerCase() : w).join(' ')
const yearOf = (r: Row) => String(r.my ?? '')
const median = (list: number[]) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0 }
const mostCommon = (list: string[]) => [...list.reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map<string, number>())]
  .sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''

// Not a field to copy between rows: what identifies the row and where it came from
const OWN = new Set(['id', 'data_source', 'created_at', 'updated_at', 'provenance', 'verbatim_citations', 'source_url', 'maker', 'model', 'my', 'trim', 'market'])
const missing = (r: Row, k: string) => {
  const v = r[k], text = String(v ?? '').trim().toUpperCase()
  return v == null || text === '' || text === 'ERR' || (k === 'msrp' && !(Number(v) > 0)) || (k === 'pt' && !knownPt(v))
}

/**
 * One row per trim. Where the Excel and a scrape list the same trim (same model, year and trim, ignoring the drive
 * written into scraped names, and the same powertrain where both state one), they become one row: the scraped
 * values are used, and the Excel fills only what the scrape found nothing for. The Excel row is then left out,
 * so a trim is never counted twice.
 */
export function dedupe(rows: Row[]) {
  const scraped = rows.filter(r => r.data_source === 'scraped')
  const same = (e: Row, s: Row) => modelName(e) === modelName(s) && yearOf(e) === yearOf(s) && trimKey(e.trim) === trimKey(s.trim) &&
    (!knownPt(e.pt) || !knownPt(s.pt) || knownPt(e.pt) === knownPt(s.pt))
  const excelFor = new Map<Row, Row[]>()
  const merged = new Set<Row>()
  for (const e of rows.filter(r => r.data_source === 'excel')) {
    const hits = scraped.filter(s => same(e, s))
    if (!hits.length) continue
    merged.add(e)
    for (const s of hits) excelFor.set(s, [...(excelFor.get(s) ?? []), e])
  }
  let filled = 0
  const out = rows.filter(r => !merged.has(r)).map(r => {
    const excel = excelFor.get(r)
    if (!excel) return r
    const row: Row = { ...r }
    let filledHere = 0
    for (const e of excel) for (const k of Object.keys(e)) {
      if (OWN.has(k) || !missing(row, k) || missing(e, k)) continue
      row[k] = e[k]
      if (isFeatureKey(k)) filledHere++
    }
    filled += filledHere
    // Kept on the row so the report counts only the combined trims it uses
    row.__combined = true
    row.__filled = filledHere
    return row
  })
  return { rows: out, replaced: merged.size, filled }
}

/** The model years a model has in the data, newest first. */
export const yearsOf = (rows: Row[], model: string) =>
  [...new Set(rows.filter(r => modelName(r) === model).map(yearOf).filter(Boolean))].sort().reverse()

/** A model's trims for the report year, or for its newest year when it has none for that year. */
function trimsFor(rows: Row[], model: string, year: string) {
  const own = rows.filter(r => modelName(r) === model)
  const used = own.some(r => yearOf(r) === year) ? year : yearsOf(own, model)[0] ?? ''
  return { year: used, trims: own.filter(r => yearOf(r) === used) }
}

/** Default competitors: models in the target's segment, closest in price first. */
export function suggestCompetitors(rows: Row[], target: string, year: string, count = 6) {
  const mine = trimsFor(rows, target, year).trims
  const segment = mostCommon(mine.map(r => String(r.class ?? '')).filter(s => s && s !== 'null'))
  const price = median(mine.map(msrpOf).filter(Boolean))
  const others = [...new Set(rows.map(modelName))].filter(m => m !== target)
  const inSegment = segment ? others.filter(m => rows.some(r => modelName(r) === m && String(r.class ?? '') === segment)) : others
  const priceOf = (m: string) => median(trimsFor(rows, m, year).trims.map(msrpOf).filter(Boolean))
  return (inSegment.length ? inSegment : others)
    .map(m => ({ m, gap: price && priceOf(m) ? Math.abs(priceOf(m) - price) : Infinity }))
    .sort((a, b) => a.gap - b.gap || a.m.localeCompare(b.m))
    .slice(0, count).map(x => x.m)
}

export type Vehicle = {
  /** model is the key used across the app; name is how the report writes it */
  model: string; name: string; year: string; isTarget: boolean; segment: string; trims: Row[]
  msrpMin: number | null; msrpMax: number | null; excel: number; scraped: number
}
export type Cell = { cat: Cat; offered: number; total: number }
export type FeatureLine = { key: string; group: string; label: string; cells: Cell[]; outcome: 'W' | 'L' | '-' | ''; leaders: string[]; margin: number }
export type Report = {
  vehicles: Vehicle[]
  rows: { id: string; title: string; lines: FeatureLine[] }[]
  wins: FeatureLine[]; losses: FeatureLine[]; ties: FeatureLine[]
  stats: { trims: number; excel: number; scraped: number; combined: number; filled: number; values: number; notFound: number; unofficial: number; lastUpdated: string }
}

/** Everything the report shows, for one target model against its competitors. */
export function buildReport(allRows: Row[], target: string, year: string, comps: string[]): Report | null {
  const { rows } = dedupe(allRows)
  const models = [target, ...comps.filter(m => m !== target)]
  const vehicles: Vehicle[] = models.map(model => {
    const { year: used, trims } = trimsFor(rows, model, year)
    const prices = trims.map(msrpOf).filter(Boolean)
    return {
      model, name: displayName(model), year: used, isTarget: model === target, trims,
      segment: mostCommon(trims.map(r => String(r.class ?? '')).filter(s => s && s !== 'null')),
      msrpMin: prices.length ? Math.min(...prices) : null, msrpMax: prices.length ? Math.max(...prices) : null,
      excel: trims.filter(r => r.data_source === 'excel').length, scraped: trims.filter(r => r.data_source === 'scraped').length,
    }
  }).filter(v => v.trims.length)
  if (!vehicles.length || !vehicles[0].isTarget) return null

  const used = vehicles.flatMap(v => v.trims)
  const keys = [...new Set(used.flatMap(r => Object.keys(r).filter(isFeatureKey)))].filter(isSeatInsightKey)
  // The best level each model offers on any of its trims, and on how many trims it is offered at all
  const cellOf = (v: Vehicle, key: string): Cell => {
    const cats = v.trims.map(r => catOf(r, key))
    const known = cats.filter(c => LEVEL[c] != null)
    const best = known.length ? known.reduce((a, b) => (LEVEL[b]! > LEVEL[a]! ? b : a)) : 'Not found'
    return { cat: best, offered: cats.filter(c => (LEVEL[c] ?? 0) > 0).length, total: cats.length }
  }
  const seatRows = SEAT_ROWS.map(seat => ({
    id: seat.id, title: seat.title,
    lines: keys.filter(k => seat.groups.includes(groupOf(k)))
      .sort((a, b) => seat.groups.indexOf(groupOf(a)) - seat.groups.indexOf(groupOf(b)))
      .map((key): FeatureLine => {
        const cells = vehicles.map(v => cellOf(v, key))
        const mine = LEVEL[cells[0].cat]
        const theirs = cells.slice(1).map(c => LEVEL[c.cat])
        const known = theirs.filter((l): l is number => l != null)
        const leaders = vehicles.slice(1).filter((_, i) => mine != null && theirs[i] != null && theirs[i]! > mine).map(v => v.name)
        const outcome = mine == null || !known.length ? '' : leaders.length ? 'L' : known.some(l => l < mine) ? 'W' : '-'
        const margin = mine == null || !known.length ? 0 : outcome === 'L' ? Math.max(...known) - mine : mine - Math.max(...known)
        return { key, group: groupOf(key), label: featureLabel(key), cells, outcome, leaders, margin }
      })
      // Left out: features no vehicle in the report is known to offer
      .filter(line => line.cells.some(c => (LEVEL[c.cat] ?? 0) > 0)),
  })).filter(seat => seat.lines.length)

  const lines = seatRows.flatMap(s => s.lines)
  const values = used.length * keys.length
  const dates = used.map(r => String(r.created_at ?? '').slice(0, 10)).filter(Boolean).sort()
  return {
    vehicles, rows: seatRows,
    wins: lines.filter(l => l.outcome === 'W'), losses: lines.filter(l => l.outcome === 'L'), ties: lines.filter(l => l.outcome === '-'),
    stats: {
      trims: used.length, excel: used.filter(r => r.data_source === 'excel').length, scraped: used.filter(r => r.data_source === 'scraped').length,
      combined: used.filter(r => r.__combined).length, filled: used.reduce((n, r) => n + (Number(r.__filled) || 0), 0), values,
      notFound: used.reduce((n, r) => n + keys.filter(k => catOf(r, k) === 'Not found').length, 0),
      unofficial: used.reduce((n, r) => n + keys.filter(k => isUnofficial(r, k)).length, 0),
      lastUpdated: dates[dates.length - 1] ?? '',
    },
  }
}

export const money = (n: number) => `$${Math.round(n).toLocaleString()}`
export const priceRange = (v: Vehicle) => v.msrpMin == null ? 'No price' : v.msrpMin === v.msrpMax ? money(v.msrpMin) : `${money(v.msrpMin)} – ${money(v.msrpMax!)}`
const list = (items: string[]) => items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
const named = (l: FeatureLine) => `${lower(l.group)} ${lower(l.label)}`

/** A first draft of the summary, written from the numbers above (the user can edit it before printing). */
export function draftSummary(report: Report) {
  const [me, ...comps] = report.vehicles
  const name = `${me.year} ${me.name}`
  const compared = report.wins.length + report.losses.length + report.ties.length
  const best = (items: FeatureLine[]) => [...items].sort((a, b) => b.margin - a.margin).slice(0, 3)
  const parts = [
    `This report compares the ${name} with ${comps.length} competitor${comps.length === 1 ? '' : 's'}: ${list(comps.map(c => c.name))}.`,
    compared ? `Across ${compared} seat features with data, the ${me.name} matches or leads every competitor on ${report.wins.length + report.ties.length} and trails at least one competitor on ${report.losses.length}.` : '',
    report.wins.length ? `Its clearest advantages are ${list(best(report.wins).map(named))}.` : '',
    report.losses.length ? `The main gaps are ${list(best(report.losses).map(l => `${named(l)} (${list(l.leaders.slice(0, 2))}${l.leaders.length > 2 ? ' and others' : ''})`))}.` : '',
    me.msrpMin != null ? `The ${me.name} is priced ${priceRange(me)}${comps.some(c => c.msrpMin != null) ? `, against ${money(Math.min(...comps.filter(c => c.msrpMin != null).map(c => c.msrpMin!)))} – ${money(Math.max(...comps.filter(c => c.msrpMax != null).map(c => c.msrpMax!)))} for the competitors` : ''}.` : '',
  ]
  return parts.filter(Boolean).join(' ')
}
