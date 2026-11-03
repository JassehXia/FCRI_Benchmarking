// Picture of a seat feature in the citation popup. Features are grouped by the picture that shows them (one photo of
// the front seat controls covers recline, slide, height, lumbar...), so a picture found for one feature shows for the
// whole group and every trim of that car. A saved picture shows right away; otherwise nothing is searched until
// someone clicks "Find image". Which features have pictures is decided by the backend (services/media/finder.py).
import { useEffect, useState } from 'react'
import { fullLabel, isAvailable, provenanceOf, type Row } from './features'
import { saveSlide } from './slides'
import { SaveSlideButton } from './SlidesPanel'

type Media = {
  status: 'found' | 'not_found'
  image_url?: string | null
  source_url?: string | null
  source_type?: 'official' | 'web' | 'press' | 'manual' | null
  caption?: string | null
  page_number?: number | null
  shows?: string[] | null
}
type Group = { key: string, title: string, members: string[] }

const text = (v: unknown) => v == null ? '' : String(v).trim()
const SOURCE_NAME: Record<string, string> = { official: 'Official site', press: 'Press release', manual: "Owner's manual" }
/** Offer a picture only for a feature the trim actually has (standard or option), never for NA or not found. */
export const hasPicture = (row: Row, field: string) => isAvailable(row, field)

const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return 'Source' } }
const sourceName = (m: Media) => m.source_type === 'web' && m.source_url ? host(m.source_url) : SOURCE_NAME[text(m.source_type)] ?? 'Source'

/** The picture as a JPEG data URL (at most 1600 px) so the saved slide works offline and fits browser storage. */
export async function asSlideImage(url: string) {
  const blob = await fetch(url).then(r => { if (!r.ok) throw new Error('Could not load the picture.'); return r.blob() })
  const bitmap = await createImageBitmap(blob)
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return { src: canvas.toDataURL('image/jpeg', 0.85), width: canvas.width, height: canvas.height }
}

async function call(path: string, init?: RequestInit): Promise<{ media: Media | null, group: Group | null }> {
  const res = await fetch(path, { ...init, headers: { 'Content-Type': 'application/json' } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.detail || `Picture request failed (HTTP ${res.status})`)
  return { media: body.media ?? null, group: body.group ?? null }
}

export function FeatureImage({ row, field }: { row: Row, field: string }) {
  // trim and pt let the backend tell power from manual seats, cloth from leather (see finder.variant_of).
  const vehicle = { maker: text(row.maker), model: text(row.model), my: text(row.my), field, value: text(row[field]),
    trim: text(row.trim), pt: text(row.pt) }
  const [media, setMedia] = useState<Media | null>(null)
  const [group, setGroup] = useState<Group | null>(null)
  const [state, setState] = useState<'checking' | 'idle' | 'searching'>('checking')
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    setMedia(null); setGroup(null); setError(''); setState('checking')
    call(`/api/media?${new URLSearchParams(vehicle)}`)
      .then(r => { if (live) { setMedia(r.media); setGroup(r.group) } })
      .catch(e => { if (live) setError(e instanceof Error ? e.message : String(e)) })
      .finally(() => { if (live) setState('idle') })
    return () => { live = false }
  }, [vehicle.maker, vehicle.model, vehicle.my, field, vehicle.value, vehicle.trim, vehicle.pt])

  async function find(retry: boolean) {
    setState('searching'); setError('')
    const sources = [provenanceOf(row, field).source_url, row.source_url].map(text).filter(u => /^https?:\/\//i.test(u))
    try {
      const r = await call('/api/media/find', { method: 'POST', body: JSON.stringify({ ...vehicle, source_urls: [...new Set(sources)], retry }) })
      setMedia(r.media); setGroup(r.group)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setState('idle')
    }
  }

  if (!vehicle.maker || !vehicle.model || !vehicle.my || state === 'checking') return null
  if (!group) return error ? <p role="alert" className="text-xs text-rose-700">{error}</p> : null
  const button = 'rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-800 hover:bg-neutral-100 cursor-pointer'

  if (state === 'searching') {
    return <p className="text-xs text-neutral-500 animate-pulse">Looking for a picture of the {group.title.toLowerCase()} on the official site, other websites, owner's manual and press site… this can take up to a minute.</p>
  }
  if (media?.status === 'found' && media.image_url) {
    const where = sourceName(media) + (media.page_number ? `, p. ${media.page_number}` : '')
    const link = media.source_url && (media.page_number ? `${media.source_url}#page=${media.page_number}` : media.source_url)
    const shows = (media.shows ?? []).filter(f => group.members.includes(f))
    const car = [vehicle.my, text(row.maker), vehicle.model].join(' ')
    const save = async () => saveSlide({
      title: `${group.title} — ${car}`,
      subtitle: [text(row.trim), text(row.pt), shows.length ? `Shows: ${shows.map(fullLabel).join(', ')}` : ''].filter(Boolean).join(' · '),
      origin: 'Feature pictures',
      image: await asSlideImage(media.image_url!),
      caption: `${car} ${text(row.trim)} · ${group.title}${media.caption ? ` — ${text(media.caption)}` : ''}`,
      note: `Picture: ${where}${media.source_url ? ` (${media.source_url})` : ''}`,
    })
    return <figure className="space-y-1.5">
      <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">{group.title}</p>
      <a href={media.image_url} target="_blank" rel="noopener noreferrer" title="Open full picture">
        <img src={media.image_url} alt={text(media.caption) || group.title} loading="lazy"
          className="w-full max-h-56 object-contain rounded-lg border border-neutral-200 bg-neutral-50" />
      </a>
      <figcaption className="text-xs text-neutral-600 space-y-0.5">
        <span>{text(media.caption)}{' '}
          {link && <a className="underline text-blue-800" href={link} target="_blank" rel="noopener noreferrer" title={media.source_url ?? ''}>{where} ↗</a>}
        </span>
        {shows.length > 0 && <span className="block text-neutral-500">Shows: {shows.map(fullLabel).join(', ')}</span>}
        {shows.length > 0 && !shows.includes(field) && <span className="block text-amber-700">{fullLabel(field)} may not be visible in this picture.</span>}
      </figcaption>
      <div className="flex flex-wrap items-center gap-2">
        <SaveSlideButton onSave={save} />
        <button type="button" className={button} onClick={() => find(true)} title="Search again; this picture will not be offered again">
          ✕ Wrong picture, search again
        </button>
      </div>
    </figure>
  }
  return <div className="space-y-1.5">
    {media?.status === 'not_found' && <p className="text-xs text-neutral-500">No picture of the {group.title.toLowerCase()} found on the official site, other websites, owner's manual or press site.</p>}
    {error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
    <button type="button" className={button} onClick={() => find(media?.status === 'not_found')}>
      {media?.status === 'not_found' ? '↻ Search again' : `📷 Find image (${group.title.toLowerCase()})`}
    </button>
  </div>
}
