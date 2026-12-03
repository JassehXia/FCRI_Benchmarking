// Every seat feature picture found so far, by picture group (front seat controls, seat material, ...). Pictures are
// found from the citation popup ("Find image"); this window only shows what is saved, so it costs nothing to open.
import { useEffect, useMemo, useState } from 'react'
import { fullLabel } from './features'
import { asSlideImage } from './FeatureImage'
import { saveSlide } from './slides'
import { SaveSlideButton } from './SlidesPanel'
import { Image as ImageIcon } from 'lucide-react'
import SheetHeader from './SheetHeader'

type Picture = {
  maker: string, model: string, my: string, trim?: string | null
  picture_group: string, variant: string
  image_url: string, source_url?: string | null, source_type?: string | null
  caption?: string | null, page_number?: number | null, shows?: string[] | null, created_at: string
}
type Group = { key: string, title: string, members: string[] }

const SOURCE_NAME: Record<string, string> = { official: 'Official site', press: 'Press release', manual: "Owner's manual", web: 'Website' }
const title = (s: string) => s.toLowerCase().replace(/\b\w/g, c => c.toUpperCase())
const carOf = (p: Picture) => `${p.my} ${title(p.maker)} ${p.model}`
/** 'power' -> 'Power seats', 'softex-synthetic-suede' -> 'Softex synthetic suede'; '' is one picture for every trim. */
const versionOf = (p: Picture) => !p.variant ? '' : p.variant === 'power' || p.variant === 'manual'
  ? `${title(p.variant)} seats` : title(p.variant.replace(/-/g, ' '))

export default function FeaturePictures() {
  const [pictures, setPictures] = useState<Picture[]>([])
  const [groups, setGroups] = useState<Group[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState('')
  const [car, setCar] = useState('')
  const [groupKey, setGroupKey] = useState('')

  useEffect(() => {
    fetch('/api/media/gallery')
      .then(async r => {
        const body = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(body.detail || `Could not load pictures (HTTP ${r.status})`)
        setPictures(body.pictures ?? []); setGroups(body.groups ?? []); setState('ready')
      })
      .catch(e => { setError(e instanceof Error ? e.message : String(e)); setState('error') })
  }, [])

  const cars = useMemo(() => [...new Set(pictures.map(carOf))].sort(), [pictures])
  const shown = pictures.filter(p => (!car || carOf(p) === car) && (!groupKey || p.picture_group === groupKey))
  const sections = groups.map(g => ({ group: g, items: shown.filter(p => p.picture_group === g.key) })).filter(s => s.items.length)
  const select = 'rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800'

  return (
    <div className="page-sheet min-h-full bg-[#f8fafc] text-slate-800">
      {/* Heading: same white bar as Insights, Graphs and Wins and Losses */}
      <SheetHeader
        leading={{ icon: <ImageIcon className="h-4 w-4" aria-hidden="true" />, label: 'Feature Pictures', tone: 'brand' }}
        title="Feature Pictures"
        subtitle={state === 'ready' ? `${shown.length} picture${shown.length === 1 ? '' : 's'} · ${cars.length} car${cars.length === 1 ? '' : 's'} · find a new one from a Database cell (“Find image”)` : 'Loading pictures…'}
      >
        <div className="database-filter-row" aria-label="Picture filters">
          <select className={select} value={car} onChange={e => setCar(e.target.value)} aria-label="Car">
            <option value="">All cars ({cars.length})</option>
            {cars.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <select className={select} value={groupKey} onChange={e => setGroupKey(e.target.value)} aria-label="Group">
            <option value="">All groups</option>
            {groups.map(g => <option key={g.key} value={g.key}>{g.title}</option>)}
          </select>
        </div>
      </SheetHeader>
      <main className="max-w-6xl mx-auto px-4 sm:px-8 py-6 space-y-6">

        {state === 'loading' && <p className="text-sm text-slate-500 animate-pulse">Loading pictures…</p>}
        {state === 'error' && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        {state === 'ready' && !sections.length && <p className="text-sm text-slate-500">No pictures saved yet{car || groupKey ? ' for this filter' : ''}.</p>}

        {sections.map(({ group, items }, i) => (
          <section key={group.key} className="space-y-3" data-tour={i === 0 ? 'pictures-group' : undefined}>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-slate-200 pb-1.5">
              <h2 className="text-lg font-semibold text-slate-900">{group.title}</h2>
              <span className="text-xs text-slate-500">{items.length} picture{items.length === 1 ? '' : 's'}</span>
              <span className="text-xs text-slate-500 basis-full">Covers: {group.members.map(fullLabel).join(', ')}</span>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {items.map(p => <PictureCard key={`${p.maker}${p.model}${p.my}${p.variant}`} picture={p} group={group} />)}
            </div>
          </section>
        ))}
      </main>
    </div>
  )
}

function PictureCard({ picture: p, group }: { picture: Picture, group: Group }) {
  const where = (SOURCE_NAME[p.source_type ?? ''] ?? 'Source') + (p.page_number ? `, p. ${p.page_number}` : '')
  const link = p.source_url && (p.page_number ? `${p.source_url}#page=${p.page_number}` : p.source_url)
  const shows = (p.shows ?? []).filter(f => group.members.includes(f))
  const version = versionOf(p)
  const save = async () => saveSlide({
    title: `${group.title} — ${carOf(p)}`,
    subtitle: [version, shows.length ? `Shows: ${shows.map(fullLabel).join(', ')}` : ''].filter(Boolean).join(' · '),
    origin: 'Feature pictures',
    image: await asSlideImage(p.image_url),
    caption: `${carOf(p)} · ${group.title}${version ? ` (${version})` : ''}${p.caption ? ` — ${p.caption}` : ''}`,
    note: `Picture: ${where}${p.source_url ? ` (${p.source_url})` : ''}`,
  })
  return (
    <figure className="flex flex-col rounded-xl border border-slate-200 bg-white p-3 shadow-sm" data-tour="pictures-card">
      <a href={p.image_url} target="_blank" rel="noopener noreferrer" title="Open full picture">
        <img src={p.image_url} alt={p.caption || group.title} loading="lazy"
          className="h-48 w-full rounded-lg border border-slate-100 bg-slate-50 object-contain" />
      </a>
      <figcaption className="mt-2 flex flex-1 flex-col gap-1 text-xs text-slate-600">
        <span className="text-sm font-semibold text-slate-900">{carOf(p)}</span>
        <span className="flex flex-wrap gap-1">
          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700">{group.title}</span>
          {version && <span className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-800">{version}</span>}
        </span>
        {p.caption && <span>{p.caption}</span>}
        {shows.length > 0 && <span className="text-slate-500">Shows: {shows.map(fullLabel).join(', ')}</span>}
        {link && <a className="mt-auto pt-1 underline text-blue-800" href={link} target="_blank" rel="noopener noreferrer">{where} ↗</a>}
      </figcaption>
      <div className="mt-2"><SaveSlideButton onSave={save} /></div>
    </figure>
  )
}
