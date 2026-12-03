import { BarChart3, Columns2, Database, Home, Image, LineChart, MessageSquareQuote, Plus, Trophy, X, FileText, ArrowRight, Sparkles } from 'lucide-react'
import type { ComponentType, ReactNode } from 'react'
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { WindowId, WindowConfig } from '../../types/workspace'
import { ALL_WINDOWS, PRESET_LAUNCH_CARDS } from './windowRegistry'

type HomeCard = { id: WindowId; title: string; label: string; Icon: ComponentType<{ className?: string }>; tone: string; config?: WindowConfig }
/** The home page: six large buttons in three groups. */
const HOME_GROUPS: { title: string; cards: HomeCard[] }[] = [
  { title: 'Analysis', cards: [
    { id: 'insights', title: 'Executive Overview', label: 'Macro View', Icon: BarChart3, tone: 'home-card-insights', config: { maker: '', year: '2025' } },
    { id: 'winloss', title: 'Wins and Losses', label: 'Comparisons', Icon: Trophy, tone: 'home-card-wins', config: { targetModelPattern: 'cr-v', compModelPattern: 'rav4' } },
  ] },
  { title: 'Data', cards: [
    { id: 'raw', title: 'Database', label: 'All Records', Icon: Database, tone: 'home-card-database' },
    { id: 'graphdashboard', title: 'Graphs', label: 'Build Graphs', Icon: LineChart, tone: 'home-card-graphs' },
  ] },
  { title: 'In Practice', cards: [
    { id: 'verbatims', title: 'Voice of Customer', label: 'Commentary', Icon: MessageSquareQuote, tone: 'home-card-voice', config: { sentiment: 'negative', topic: 'cushion' } },
    { id: 'pictures', title: 'Feature Pictures', label: 'Pictures', Icon: Image, tone: 'home-card-pictures' },
  ] },
]

/** What the tab strip needs to draw one tab. */
export interface PaneTab {
  key: string
  title: string
  Icon?: ComponentType<{ className?: string }>
  /** Took another tab's place: shown at full size at once instead of growing in. */
  replaced?: boolean
}

interface EditorPaneProps {
  /** 1-based position of this pane among the open panes. */
  paneNumber: number
  paneCount: number
  /** Relative width; panes share the row in proportion to their sizes. */
  size: number
  isFocused: boolean
  onFocus: () => void
  tabs: PaneTab[]
  activeKey: string | null
  onSelectTab: (key: string | null) => void
  onCloseTab: (key: string) => void
  onCloseAll: () => void
  onSplit: () => void
  onClosePane: () => void
  /** A tab is being dragged somewhere in the workspace (it can be dropped on any pane's strip). */
  isDragging: boolean
  onTabDragStart: (index: number) => void
  /** The tab being dragged (from any pane), drawn in the gap where it would land. */
  dragPreview?: (PaneTab & { fromPane: number; fromIndex: number }) | null
  /** Drop at `index` in this pane, or at the end when null. */
  onTabDrop: (index: number | null) => void
  /** A tab dropped on the left or right edge of this pane: split it off into a new pane on that side. */
  onTabSplit: (side: 'left' | 'right') => void
  onTabDragEnd: () => void
  onOpenWindow: (id: WindowId, pane?: number, split?: boolean, config?: WindowConfig) => void
  /** The active tab's window, or null for the welcome screen. */
  content: ReactNode
  renderLanding?: () => ReactNode
}

export default function EditorPane({
  paneNumber,
  paneCount,
  size,
  isFocused,
  onFocus,
  tabs,
  activeKey,
  onSelectTab,
  onCloseTab,
  onCloseAll,
  onSplit,
  onClosePane,
  isDragging,
  onTabDragStart,
  dragPreview,
  onTabDrop,
  onTabSplit,
  onTabDragEnd,
  onOpenWindow,
  content,
  renderLanding,
}: EditorPaneProps) {
  // Where a dragged tab would land in this pane's strip (a tab index, 'end', or nothing).
  const [dropAt, setDropAt] = useState<number | 'end' | null>(null)
  // Which edge of the content a dragged tab is over (drop there to split the screen), or none.
  const [splitSide, setSplitSide] = useState<'left' | 'right' | null>(null)
  useEffect(() => { if (!isDragging) setSplitSide(null) }, [isDragging])
  useEffect(() => { if (!isDragging) setDropAt(null) }, [isDragging])
  const isSplit = paneCount > 1
  const showContent = activeKey !== null

  // While a tab is dragged over this strip, the other tabs part and a copy of it sits where it would land.
  // `dropAt` is an index in `tabs` (land before that tab), 'end', or null (not over this strip).
  const sourceIndex = isDragging && dragPreview?.fromPane === paneNumber ? dragPreview.fromIndex : null
  const target = isDragging && dragPreview && dropAt !== null ? (dropAt === 'end' ? tabs.length : dropAt) : null
  // Dropping a tab right where it already is changes nothing, so no gap is shown
  const gapAt = target !== null && !(sourceIndex !== null && (target === sourceIndex || target === sourceIndex + 1)) ? target : null

  // Tabs glide (not jump) to new places when dragged or reordered. Opening, closing and resizing animate in CSS;
  // switching tabs never moves them.
  const tabEls = useRef(new Map<string, HTMLElement>())
  const lastLeft = useRef(new Map<string, number>())
  const lastOrder = useRef('')
  useLayoutEffect(() => {
    const order = tabs.map(t => t.key)
    const reordered = lastOrder.current !== order.join('|') && lastOrder.current.split('|').sort().join('|') === [...order].sort().join('|')
    lastOrder.current = order.join('|')
    const next = new Map<string, number>()
    tabEls.current.forEach((el, key) => {
      const left = el.getBoundingClientRect().left
      next.set(key, left)
      const before = lastLeft.current.get(key)
      if (!(isDragging || reordered) || before === undefined || before === left) return
      el.style.transition = 'none'
      el.style.transform = `translateX(${before - left}px)`
      void el.offsetWidth
      el.style.transition = ''
      el.style.transform = ''
    })
    // While a tab is dragged, the gap shows where it will land: remember the tab as being there (not at its
    // folded old spot), so on drop it is already in place and does not slide across from where it started
    const gap = tabEls.current.get('drag-gap')
    // Its resting place (offsetLeft), not where it is drawn: the gap itself may be mid-glide
    const gapParent = gap?.offsetParent as HTMLElement | null
    if (gap && gapParent && sourceIndex !== null && tabs[sourceIndex]) {
      next.set(tabs[sourceIndex].key, gapParent.getBoundingClientRect().left + gap.offsetLeft - (gap.parentElement?.scrollLeft ?? 0))
    }
    lastLeft.current = next
  })

  // Closing: the tab shrinks away while the others slide over, then it is removed
  const [closing, setClosing] = useState<string[]>([])
  const closeTab = (key: string) => {
    if (closing.includes(key)) return
    setClosing(current => [...current, key])
    window.setTimeout(() => {
      onCloseTab(key)
      setClosing(current => current.filter(item => item !== key))
    }, 240) // just after its 0.22s shrink ends, so it is gone the moment it reaches zero width
  }

  // Every tab is as wide as the longest title needs (so titles show in full); with many tabs they all shrink
  // together from there and titles end in "…". Capped so one very long name doesn't make every tab huge.
  // Measured across every pane, so split panes share one tab size; measured again once the app font has loaded.
  const [tabBasis, setTabBasis] = useState<number>()
  // Home turning into the picked window: tabs take their new size in the same frame as the new name, no glide
  const seenReplaced = useRef(new Set<string>())
  const [instant, setInstant] = useState(false)
  useLayoutEffect(() => {
    const fresh = tabs.filter(tab => tab.replaced && !seenReplaced.current.has(tab.key))
    if (!fresh.length) return
    fresh.forEach(tab => seenReplaced.current.add(tab.key))
    setInstant(true)
    const timer = setTimeout(() => setInstant(false), 350)
    return () => clearTimeout(timer)
  }, [tabs])
  const [, setFontsLoaded] = useState(false)
  // Re-measure once a tab finishes growing in or resizing (until then its width is not final)
  const [, setSettled] = useState(0)
  const settle = () => setSettled(n => n + 1)
  useEffect(() => { void document.fonts?.ready.then(() => setFontsLoaded(true)) }, [])
  useLayoutEffect(() => {
    // Sizes stay put while a tab is dragged, so the other tabs only slide, never resize
    if (isDragging) return
    let widest = 0
    // A closing tab doesn't count: the others take their new size while it shrinks away, in one motion, not after it
    const measured = [...document.querySelectorAll<HTMLElement>('.tab-strip-tabs > .workspace-tab:not(.is-closing)')]
    // What a tab needs: its "chrome" (padding and borders, icon, close button and the gaps between them) plus its title's
    // own text width. The chrome is taken from the most settled tab: one still growing in has its padding and close
    // button squeezed mid-animation, and measuring that would size every tab a little small and make them resize twice.
    // Nothing here depends on a tab's current width, so tabs measured while squeezed still get their full size.
    let chrome = 0
    let text = 0
    measured.forEach(el => {
      const label = el.querySelector<HTMLElement>('.tab-title')
      if (!label) return
      const style = getComputedStyle(el)
      const frame = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'].reduce((sum, key) => sum + (parseFloat(style[key as 'paddingLeft']) || 0), 0)
      const parts = [...el.children].filter(child => getComputedStyle(child).position !== 'absolute')
      // getBoundingClientRect, not offsetWidth: the icon is an SVG, which has no offsetWidth
      const others = parts.filter(child => child !== label).reduce((sum, child) => sum + child.getBoundingClientRect().width, 0)
      const gaps = Math.max(0, parts.length - 1) * (parseFloat(style.columnGap) || 0)
      chrome = Math.max(chrome, frame + others + gaps)
      const range = document.createRange()
      range.selectNodeContents(label)
      text = Math.max(text, range.getBoundingClientRect().width)
    })
    if (text) widest = chrome + text
    // No wider than the most crowded pane can fit, so tabs are the same size in every pane
    let fits = Infinity
    document.querySelectorAll<HTMLElement>('.tab-strip-tabs').forEach(strip => {
      const tabsHere = strip.querySelectorAll<HTMLElement>(':scope > .workspace-tab:not(.is-drag-folded):not(.is-closing)')
      const count = tabsHere.length
      const extras = [...strip.children].filter(child => !child.classList.contains('workspace-tab')).reduce((sum, child) => sum + (child as HTMLElement).offsetWidth, 0)
      // Each tab also has a small gap on its left
      const gap = count ? parseFloat(getComputedStyle(tabsHere[0]).marginLeft) || 0 : 0
      if (count) fits = Math.min(fits, (strip.clientWidth - Math.min(extras, 60)) / count - gap - 1)
    })
    const next = widest ? Math.max(56, Math.floor(Math.min(Math.ceil(widest) + 4, 320, fits))) : undefined
    if (next !== tabBasis) setTabBasis(next)
  })

  /** A new tab waits (invisible, its grow-in paused) until the page that opened with it has finished drawing, then
   * grows in one smooth motion. Started at once, the grow-in stalled partway while that page drew (the tab showed
   * part of its name, paused, then jumped to full width). */
  const holdGrowIn = (el: HTMLElement | null) => {
    if (!el || el.dataset.grown) return
    el.dataset.grown = '1'
    el.dataset.enter = 'hold'
    const go = () => { delete el.dataset.enter }
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o: { timeout: number }) => number }).requestIdleCallback
    requestAnimationFrame(() => (idle ? idle(go, { timeout: 160 }) : window.setTimeout(go, 80)))
  }

  /** Hovering a tab: land before it on its left half, after it on its right half. */
  // Uses where the tab sits in the layout, not where it is drawn mid-slide, so a tab gliding under the pointer
  // cannot flip the decision back and forth
  const overTab = (index: number, e: { clientX: number; currentTarget: HTMLElement }) => {
    const el = e.currentTarget
    const strip = el.parentElement
    const parent = el.offsetParent as HTMLElement | null
    const left = (parent?.getBoundingClientRect().left ?? 0) + el.offsetLeft - (strip?.scrollLeft ?? 0)
    setDropAt(e.clientX > left + el.offsetWidth / 2 ? index + 1 : index)
  }
  const gapTab = dragPreview && (() => {
    const Icon = dragPreview.Icon ?? FileText
    return <div key="drag-gap" ref={el => { if (el) tabEls.current.set('drag-gap', el); else tabEls.current.delete('drag-gap') }}
      className="workspace-tab is-active is-drag-gap shrink-0 mt-1 ml-0.5 px-3 flex items-center gap-2 rounded-t-lg border border-b-0 border-slate-800 text-xs font-medium"
      onDragOver={e => { e.preventDefault(); e.stopPropagation() }}
      aria-hidden="true">
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span className="tab-title whitespace-nowrap">{dragPreview.title}</span>
      <span className="w-4 h-4" />
    </div>
  })()

  return (
    <div
      onMouseDownCapture={onFocus}
      style={{ flexGrow: size, flexBasis: 0 }}
      className={`flex flex-col min-w-0 min-h-0 bg-slate-900 overflow-hidden${isSplit && isFocused ? ' theme-focused-pane' : ''}`}
    >
      {/* Tab strip segment. Every pane's segment is the same height, so side by side they read as one
          strip with a divider line between panes. Hidden on the chat landing (its own screen, not a tab)
          and on an unsplit screen with no tabs. */}
      {!renderLanding && <div
        className="tab-row h-9 bg-slate-950 flex items-stretch justify-between border-b border-slate-800 shrink-0 select-none"
        onDragOver={e => {
          if (!isDragging) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
          if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.dropEnd) setDropAt('end')
        }}
        onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropAt(null) }}
        onDrop={e => {
          e.preventDefault()
          onTabDrop(typeof dropAt === 'number' ? dropAt : null)
          setDropAt(null)
        }}
      >
        <div className={`tab-strip-tabs flex items-stretch min-w-0 overflow-x-auto${instant ? ' is-instant' : ''}`} style={tabBasis ? { ['--tab-basis' as string]: `${tabBasis}px` } : undefined}>
          {/* One flat list (gap included) so the gap moves between tabs instead of being rebuilt each time */}
          {tabs.flatMap((tab, index) => {
            const active = activeKey === tab.key
            const Icon = tab.Icon ?? FileText
            // The dragged tab folds away while its copy shows in the gap
            const folded = index === sourceIndex && gapAt !== null
            return [
              gapAt === index ? gapTab : null,
              <div
                key={tab.key}
                ref={el => { if (el) { tabEls.current.set(tab.key, el); holdGrowIn(el) } else tabEls.current.delete(tab.key) }}
                onAnimationEnd={settle}
                onTransitionEnd={e => { if (e.propertyName === 'flex-basis') settle() }}
                draggable
                onDragStart={e => {
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', tab.key)
                  onTabDragStart(index)
                }}
                onDragOver={e => {
                  if (!isDragging) return
                  e.preventDefault()
                  e.stopPropagation()
                  if (index !== sourceIndex) overTab(index, e)
                }}
                onDragEnd={() => { setDropAt(null); onTabDragEnd() }}
                onClick={() => onSelectTab(tab.key)}
                title={`${tab.title} (drag to reorder or move to another pane)`}
                className={`workspace-tab shrink-0 mt-1 ml-0.5 px-3 flex items-center gap-2 rounded-t-lg border border-b-0 border-slate-800 cursor-pointer text-xs relative group transition-colors ${
                  active ? 'is-active' : 'text-slate-400 hover:text-slate-200'
                }${closing.includes(tab.key) ? ' is-closing' : ''}${tab.replaced ? ' is-replacing' : ''}${folded ? ' is-drag-folded' : ''}${index === sourceIndex && gapAt === null ? ' is-drag-source' : ''}`}
              >
                <Icon className={`w-3.5 h-3.5 shrink-0${active ? '' : ' text-slate-500'}`} />
                <span className="tab-title whitespace-nowrap">{tab.title}</span>
                <button
                  onClick={e => {
                    e.stopPropagation()
                    closeTab(tab.key)
                  }}
                  className="w-4 h-4 rounded flex items-center justify-center text-[10px] text-slate-500 hover:text-white hover:bg-slate-800 cursor-pointer opacity-60 group-hover:opacity-100 transition-opacity"
                  title={`Close ${tab.title} (Ctrl+W)`}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>,
              index === tabs.length - 1 && gapAt === tabs.length ? gapTab : null,
            ]
          })}
          {!tabs.length && gapAt === 0 && gapTab}

          {/* Home tab: stands for the home screen while it shows; opening a window from it takes its place.
              With other tabs open, its X goes back to the last one. */}
          {!showContent && <div ref={holdGrowIn} className="workspace-tab is-active font-medium shrink-0 mt-1 ml-0.5 px-3 flex items-center gap-2 rounded-t-lg border border-b-0 border-slate-800 text-xs relative group cursor-default" title="Home"
            // Measured again once it has grown in: measured mid-animation it would keep a squeezed size
            onAnimationEnd={settle} onTransitionEnd={e => { if (e.propertyName === 'flex-basis') settle() }}>
            <Home className="w-3.5 h-3.5 shrink-0" />
            <span className="tab-title whitespace-nowrap">Home</span>
            {tabs.length > 0 && <button
              onClick={e => { e.stopPropagation(); onSelectTab(tabs[tabs.length - 1].key) }}
              className="w-4 h-4 rounded flex items-center justify-center text-slate-500 hover:text-white hover:bg-slate-800 cursor-pointer opacity-60 group-hover:opacity-100 transition-opacity"
              title="Close Home"
            >
              <X className="w-3 h-3" />
            </button>}
            {/* With nothing to close, an empty space where the close button goes keeps Home the same size as ever */}
            {tabs.length === 0 && <span className="w-4 h-4 shrink-0" aria-hidden="true" />}
          </div>}

          {/* '+' Button: open the home screen in this pane to pick another window (always shown; from Home it moves the Home tab to the end) */}
          <button
            onClick={e => {
              e.stopPropagation()
              onOpenWindow('home', paneNumber)
            }}
            className="tab-plus shrink-0 px-1.5 flex items-center text-xs text-slate-400 cursor-pointer"
            title="Open the home screen"
            aria-label="Open the home screen"
          >
            <span className="tab-plus-circle"><Plus className="w-3.5 h-3.5" /></span>
          </button>
          {/* Empty strip space: dropping a tab here moves it to the end of this pane */}
          <div data-drop-end="true" className="flex-1 min-w-6" />
        </div>

        {/* Pane controls: icons only, so narrow panes keep the strip on one line */}
        <div className="flex shrink-0 items-center gap-0.5 px-1.5 text-slate-400">
          {tabs.length > 0 && !isSplit && (
            <button
              onClick={onCloseAll}
              className="px-2 py-0.5 hover:text-rose-400 hover:bg-slate-900 rounded cursor-pointer text-[11px] font-mono transition-colors"
              title="Close all windows"
            >
              Close All
            </button>
          )}
          <button
            onClick={onSplit}
            className="p-1 hover:text-white hover:bg-slate-900 rounded cursor-pointer transition-colors"
            title="Split screen: open another pane next to this one (click again for more)"
            aria-label="Split screen"
          >
            <Columns2 className="w-3.5 h-3.5" />
          </button>
          {isSplit && (
            <button
              onClick={onClosePane}
              className="p-1 hover:text-white hover:bg-slate-900 rounded cursor-pointer transition-colors"
              title="Close this pane"
              aria-label="Close this pane"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>}

      {/* Pane Content Viewport. While a tab is dragged, its outer quarters are split targets (a red line shows the side);
          the middle and the tab strip only reorder or move tabs. */}
      <div className="relative flex-1 min-h-0 flex flex-col"
        onDragOver={e => {
          if (!isDragging) return
          const rect = e.currentTarget.getBoundingClientRect()
          const edge = Math.max(60, rect.width * 0.25)
          const side = e.clientX < rect.left + edge ? 'left' : e.clientX > rect.right - edge ? 'right' : null
          setSplitSide(side)
          if (side) { e.preventDefault(); e.dataTransfer.dropEffect = 'move' }
        }}
        onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setSplitSide(null) }}
        onDrop={e => {
          if (!splitSide) return
          e.preventDefault()
          onTabSplit(splitSide)
          setSplitSide(null)
        }}
      >
      {splitSide && <div aria-hidden="true" className={`split-drop-hint is-${splitSide}`} />}
      {/* The full-screen Adam chat comes first: it opens over the Home tab when no other window is open */}
      <div className={`flex-1 min-h-0 overflow-y-auto ${showContent && !renderLanding ? 'theme-view bg-white text-slate-800' : 'bg-slate-950 text-slate-100'}`}>
        {renderLanding ? (
          renderLanding()
        ) : showContent ? (
          content
        ) : (
          <HomeScreen paneNumber={paneNumber} onOpenWindow={onOpenWindow} />
        )}
      </div>
      </div>
    </div>
  )
}

/** The home screen: the title and the six large buttons. Shown in the Home tab (and in an empty pane). */
export function HomeScreen({ paneNumber, onOpenWindow }: { paneNumber: number; onOpenWindow: EditorPaneProps['onOpenWindow'] }) {
  return (
      <div className="home-canvas h-full bg-slate-950 flex flex-col items-center justify-start overflow-y-auto p-6 sm:p-10 select-none text-slate-200">
        <div className="home-content max-w-5xl w-full my-auto space-y-6 py-2">
          {/* Header / Intro */}
          <div className="home-heading text-center space-y-2">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Explore the FCRI benchmark data
            </h1>
            <p className="text-xs sm:text-sm text-slate-400">
              Pick a view below, or ask Adam anything.
            </p>
          </div>

          {/* Six large buttons: three groups side by side (Analysis, Data, In Practice), each a pair stacked top to bottom */}
          <div className="home-groups" data-tour="home-cards">
            {HOME_GROUPS.map(group => (
              <section key={group.title} aria-label={group.title}>
                <h2 className="home-group-title">{group.title}</h2>
                <div className="home-group-cards">
                  {group.cards.map(({ id, title, label, Icon, tone, config }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onOpenWindow(id, paneNumber, false, config)}
                      className={`home-card ${tone} group relative overflow-hidden rounded-2xl p-5 text-left flex flex-col justify-between cursor-pointer transition-all duration-200 hover:-translate-y-1`}
                    >
                      {/* Oversized faint icon for texture. Faded as a whole (opacity on the icon), not per line: a see-through
                          line color would double up wherever two lines cross and draw darker spots */}
                      <Icon
                        aria-hidden="true"
                        className="pointer-events-none absolute -right-6 -bottom-6 w-36 h-36 text-white opacity-10 transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6"
                      />
                      <div className="relative flex items-center justify-between">
                        <span className="w-10 h-10 rounded-xl bg-white/15 ring-1 ring-white/25 flex items-center justify-center">
                          <Icon className="w-5 h-5 text-white" />
                        </span>
                        <span className="text-[10px] uppercase font-mono tracking-wider px-2 py-0.5 rounded-full bg-white/15 text-white/90">
                          {label}
                        </span>
                      </div>
                      <div className="relative flex items-end justify-between gap-2">
                        <h3 className="text-lg font-bold tracking-tight text-white">{title}</h3>
                        <span className="w-8 h-8 shrink-0 rounded-full bg-white/20 flex items-center justify-center transition-all group-hover:bg-white/30 group-hover:translate-x-0.5">
                          <ArrowRight className="w-4 h-4 text-white" />
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      </div>
  )
}
