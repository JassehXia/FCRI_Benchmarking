// Walkthroughs of the workspace. The quick tour opens by itself on a browser's first visit; the title bar's ? button
// opens a menu with the quick tour and one tour per page. Each step points at the first visible element matching its
// `target` (a CSS selector, usually [data-tour="..."]); a step whose target is not on screen is shown as a centered card.
// A tour or step can ask the workspace to open a page or side panel first (`prep`), so the things it points at exist.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronRight, X } from 'lucide-react'
import type { ActivityId, WindowId } from './types/workspace'

// "Seen" is remembered per browser. Bump the version to show the quick tour again to everyone after a big UI change.
const SEEN_KEY = 'fcri.tutorial.v1'

export const tutorialSeen = () => { try { return localStorage.getItem(SEEN_KEY) === 'done' } catch { return false } }
const markSeen = () => { try { localStorage.setItem(SEEN_KEY, 'done') } catch { /* private window: shows again next visit */ } }

/** What the workspace opens before a tour or step: a page and/or a side panel (null closes the side panel). */
export type TourPrep = { window?: WindowId, side?: ActivityId | null }
type Step = { target?: string, title: string, body: string, prep?: TourPrep }
type Tour = { id: string, title: string, summary: string, prep?: TourPrep, steps: Step[] }

const tour = (name: string) => `[data-tour="${name}"]`

const QUICK: Tour = {
  id: 'quick',
  title: 'Quick tour',
  summary: 'Where everything is, in about a minute.',
  steps: [
    {
      title: 'Welcome to FCRI Benchmarking Studio',
      body: 'Compare seating features across makes, models and trims, with a source quote behind every value. This quick tour shows where everything is.',
    },
    {
      target: tour('activity-chat'),
      title: 'Chat with Adam',
      body: 'Click here to open Adam, the assistant. Ask about seats, trims or head-to-head comparisons, or ask him to scrape a model, e.g. "scrape the 2026 Toyota RAV4". He confirms before collecting anything.',
    },
    {
      target: tour('activity-explorer'),
      title: 'Open analysis windows',
      body: 'Executive Overview, Wins and Losses, Database, Graphs and more. Windows open as tabs; drag a tab or split a pane to compare side by side.',
    },
    {
      target: tour('activity-filters'),
      title: 'Filter everything at once',
      body: 'Set a maker and model year here to narrow the data across your open windows.',
    },
    {
      title: 'Check the evidence',
      body: 'Scraped values keep the quote and source page they came from. In the Database, click a value to see where it came from.',
    },
    {
      title: 'Fix or add data',
      body: 'In the Database, click a value to see its source and edit it, or add a trim. In the trim form, + Add feature adds a new feature to a group, and Save & scrape the rest fills the empty fields from the official site. Changes are saved for everyone, with your name and note in the edit history.',
    },
    {
      target: tour('command-bar'),
      title: 'Search',
      body: 'Click Search or press Ctrl+P (Cmd+P on Mac) to find and open windows quickly.',
    },
    {
      target: tour('tutorial-button'),
      title: 'Replay anytime',
      body: 'That\'s the tour. Click here on any page for a step-by-step tour of that page, or here on Home to see this tour again.',
    },
  ],
}

const PAGE_TOURS: Tour[] = [
  {
    id: 'home',
    title: 'Home screen and workspace',
    summary: 'Tabs, split panes, side panels, slides and your account.',
    prep: { window: 'home', side: null },
    steps: [
      { target: tour('home-cards'), title: 'Pick a page', body: 'The six pages are grouped by what you are doing. Analysis: Executive Overview and Wins and Losses. Data: the Database and Graphs. In Practice: Voice of Customer and Feature Pictures.' },
      { target: '[aria-label="Open the home screen"]', title: 'Open more tabs', body: 'Each page opens as a tab. The + button brings the home screen back so you can open another page next to the ones you have.' },
      { target: '[aria-label="Split screen"]', title: 'Split the screen', body: 'Show two pages side by side, for example the Database next to the Executive Overview. Click again for more panes. You can also drag a tab to the left or right edge of a pane.' },
      { target: tour('activity-explorer'), title: 'Workbench', body: 'A list of every page with what it is for. Open one here, or open them all at once.', prep: { side: 'explorer' } },
      { target: '.side-panel-resizer', title: 'Resize the side panel', body: 'Drag this edge to make the panel wider or narrower. Double-click it, or close the panel, to go back to the usual width.', prep: { side: 'explorer' } },
      { target: tour('activity-filters'), title: 'Global filters', body: 'Pick a make and model year here to narrow every open page at once. Each page also has its own filters along its top.', prep: { side: 'filters' } },
      { target: tour('slides-button'), title: 'Slides', body: 'Charts, tables and pictures you save with "Save to slides" collect here. Reorder or remove them, then download the deck.', prep: { side: null } },
      { target: tour('theme-toggle'), title: 'Light and dark', body: 'Switch the whole workspace between light and dark.' },
      { target: tour('profile-button'), title: 'Your account', body: 'Your name and color mark your edits and your chat history. Switch account here when someone else uses this computer.' },
      { target: tour('status-last-added'), title: 'Status bar', body: 'When data was last added and how many trims are in the database. While a scrape runs, its progress shows here too.' },
    ],
  },
  {
    id: 'insights',
    title: 'Executive Overview',
    summary: 'The charts: trim walks, database growth, thermal comfort and application splits.',
    prep: { window: 'insights', side: null },
    steps: [
      { target: tour('page-header'), title: 'Executive Overview', body: 'A deck of charts about seat content across the market. The line under the title says how many trims and models the charts are using right now.' },
      { target: tour('page-filters'), title: 'Page filters', body: 'Every chart on this page uses these filters: make, model, MSRP, model year, segment and powertrain. The circular arrow resets them.' },
      { target: tour('insights-report'), title: 'Report', body: 'Builds a PDF report for one vehicle against its competitors, from the data the filters select.' },
      { target: tour('page-actions'), title: 'Save to slides', body: 'Saves the chart that fills most of the screen to your slides. Scroll to a chart first, then click.' },
      { target: tour('insights-walk'), title: 'Trim walk', body: 'One model, every trim from cheapest to most expensive, and what each seat function is on each trim (power, standard, option, manual, not available). Pick the model on the right. A "?" means no source said.' },
      { target: tour('insights-growth'), title: 'Database growth', body: 'How many trims were added each week, split by make, model, segment, powertrain, MSRP band or model year. The starting Excel import is hidden unless you tick the box.' },
      { target: tour('insights-thermal'), title: 'Seat thermal comfort by row', body: 'How common heated and ventilated seats are in each row.' },
      { target: tour('insights-split'), title: 'Feature application split', body: 'For each seat function, how it is applied across trims: power, manual, standard, option or not available.' },
      { target: tour('insights-pen'), title: 'Application count', body: 'The number and share of trims for each application type, broken out by group.' },
      { title: 'Ask Adam for a view', body: 'When you ask Adam a question, this page can open with just the charts that answer it, such as MSRP ranges or a target against its competitors, with his answer on top. For a full head-to-head, open Wins and Losses.' },
    ],
  },
  {
    id: 'winloss',
    title: 'Wins and Losses',
    summary: 'Two vehicles head to head, feature by feature.',
    prep: { window: 'winloss', side: null },
    steps: [
      { target: tour('wl-pickers'), title: 'Pick the two vehicles', body: 'The target vehicle (usually yours) on the left, the competitor on the right. Each list shows every trim in the database.' },
      { target: tour('wl-kpis'), title: 'The score', body: 'Wins are features where the target is better, losses where the competitor is better, and parity where they match. Net advantage is wins minus losses.' },
      { target: tour('wl-categories'), title: 'Narrow by area', body: 'Look at one area at a time: driver seat, front passenger, thermal and comfort, 2nd row and cargo, or materials and mass.' },
      { target: tour('wl-table'), title: 'Feature by feature', body: 'Each row is one seating feature, with both vehicles\' values and the result: win, loss or tied.' },
      { target: tour('wl-summaries'), title: 'Strengths and gaps', body: 'The wins and the losses listed on their own, ready to talk through.' },
      { target: tour('wl-views'), title: 'Differential Matrix', body: 'Switch to see the target against several competitors at once on one chart. Left of zero means the target wins; right of zero means it falls behind.' },
      { target: tour('page-actions'), title: 'Share it', body: 'Print Report makes a printable version of this page. Save to slides adds the current view to your slides.' },
    ],
  },
  {
    id: 'raw',
    title: 'Database',
    summary: 'Every record: search, filter, check sources, edit, add and export.',
    prep: { window: 'raw', side: null },
    steps: [
      { target: tour('page-header'), title: 'The FCRI Database', body: 'Every trim collected so far: the original research spreadsheet plus everything scraped since. The line under the title shows how many records match your filters.' },
      { target: tour('page-filters'), title: 'Filters', body: 'Narrow by make, model, MSRP, year, segment and powertrain. Date Added shows only what was added in a period (for example the last 30 days). Groups shows only some column groups, such as Driver Seat.' },
      { target: tour('db-table'), title: 'The table', body: 'One row per trim. Click a column name to sort. Click a value to see the quote and page it came from, and to correct it. Scroll sideways for all the seat fields.' },
      { target: '.subset-row-edit', title: 'Edit a trim', body: 'Opens the whole trim in a form. "+ Add feature" adds a new feature to a group. "Save & scrape the rest" fills the empty fields from the carmaker\'s site. Every change is saved for everyone with your name and note.' },
      { target: tour('db-add'), title: 'Add Data', body: 'Add a trim by hand. You can fill what you know and let the scraper fill the rest.' },
      { target: tour('table-zoom'), title: 'Zoom', body: 'Make the table smaller to see more columns at once. Ctrl or Cmd + scroll works too.' },
      { target: tour('download-csv'), title: 'Download CSV', body: 'Downloads exactly what the table shows (after filters) as a spreadsheet file.' },
    ],
  },
  {
    id: 'graphdashboard',
    title: 'Graphs',
    summary: 'Build your own graphs from any part of the data.',
    prep: { window: 'graphdashboard', side: null },
    steps: [
      { target: tour('graphs-new'), title: 'Make a graph', body: 'Starts a new graph. Each graph is saved here, so you can come back to it and compare it with others.' },
      { title: 'Building a graph', body: 'Inside a graph, name it at the top, then use the same filters as the Database to pick the trims. "+ Add section" picks the seat fields to compare. Switch between Data and Graphs to see the table or the chart, and Save to slides when it is ready.' },
      { target: tour('graphs-search'), title: 'Find a graph', body: 'Search your saved graphs by title.' },
    ],
  },
  {
    id: 'verbatims',
    title: 'Voice of Customer',
    summary: 'What owners and reviewers say about the seats.',
    prep: { window: 'verbatims', side: null },
    steps: [
      { target: tour('page-header'), title: 'Voice of Customer', body: 'Quotes from owners and expert reviewers about seat comfort. They are collected during scrapes from reviews, forums and social posts, up to ten per vehicle, each linked to its source.' },
      { target: tour('page-filters'), title: 'Filters', body: 'Narrow by make, model, year, topic (for example cushion firmness) and sentiment. The page opens on seat cushion pain points; the circular arrow shows everything.' },
      { target: tour('voc-search'), title: 'Search', body: 'Find quotes by any word, trim or topic.' },
      { target: tour('voc-kpis'), title: 'Sentiment at a glance', body: 'How many quotes match, and how many are positive, pain points or neutral.' },
      { target: tour('voc-list'), title: 'The quotes', body: 'Each card is one quote with the vehicle, topic, sentiment and a link to where it was said.' },
      { target: tour('page-actions'), title: 'Add a quote', body: 'Add a quote by hand, for example from a clinic or a dealer visit. Hand-added quotes stay in this browser and are marked unverified.' },
    ],
  },
  {
    id: 'pictures',
    title: 'Feature Pictures',
    summary: 'Photos and manual pages that show each seat feature.',
    prep: { window: 'pictures', side: null },
    steps: [
      { target: tour('page-header'), title: 'Feature Pictures', body: 'Pictures that show seat features, from carmaker sites and owner\'s manuals. To find a new one, click a value in the Database and choose "Find image".' },
      { target: tour('page-filters'), title: 'Pick a car or group', body: 'Show one car, or one picture group, such as front seat controls.' },
      { target: tour('pictures-group'), title: 'Picture groups', body: 'Features that one picture can show are grouped together. "Covers" lists every feature in the group.' },
      { target: tour('pictures-card'), title: 'One picture', body: 'Click the picture to open it full size. The link underneath opens the source (the website or the owner\'s manual page), and Save to slides adds it to your slides.' },
    ],
  },
  {
    id: 'chat',
    title: 'Adam, the assistant',
    summary: 'Ask questions, start scrapes and find past chats.',
    prep: { side: 'chat' },
    steps: [
      { target: tour('chat-input'), title: 'Ask anything', body: 'Ask about the data in plain words: "Which 2026 minivans have ventilated 2nd row seats?" or "Compare the CR-V and RAV4 driver seats". Adam can also open the right page for you.' },
      { target: tour('chat-scrape'), title: 'Start a scrape', body: 'Collect a new vehicle from the carmaker\'s site. Fill in the make, model and year, or just ask Adam ("scrape the 2027 Toyota Sienna"). He confirms first. A run takes about five minutes, and you can keep working while it runs.' },
      { target: tour('chat-history'), title: 'History', body: 'Your past chats. Switch to Everyone to see all chats from every account, with who asked.' },
      { target: tour('chat-fullscreen'), title: 'Full screen', body: 'Give Adam the whole screen for a longer conversation. Esc shrinks him back.' },
    ],
  },
]

const ALL_TOURS = [QUICK, ...PAGE_TOURS]
/** false: closed; 'menu': the list of tours; otherwise the id of the tour to start. */
export type TutorialOpen = false | 'menu' | string

/** The tour for the page on screen: Home (or nothing open) gets the quick tour. */
export function tourForPage(page: WindowId | 'chat' | null): string {
  if (page === 'builder') return 'graphdashboard'
  return page && page !== 'home' && PAGE_TOURS.some(t => t.id === page) ? page : 'quick'
}

const PAD = 6        // space between the target and the spotlight ring
const GAP = 12       // space between the spotlight and the card
const CARD_W = 340

/** The first matching element that is on screen (other tabs stay mounted but hidden, at zero size). */
function findTarget(selector: string) {
  for (const el of document.querySelectorAll<HTMLElement>(selector)) {
    const r = el.getBoundingClientRect()
    if (r.width > 0 && r.height > 0) return el
  }
  return null
}

export default function Tutorial({ open, onClose, onPrepare }: { open: TutorialOpen, onClose: () => void, onPrepare: (prep: TourPrep) => void }) {
  const [tourId, setTourId] = useState<string | null>(null)
  const [index, setIndex] = useState(0)
  const [rect, setRect] = useState<DOMRect | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const [cardH, setCardH] = useState(220)
  const active = ALL_TOURS.find(t => t.id === tourId) ?? null
  const step = active?.steps[index]
  const last = !!active && index === active.steps.length - 1
  const scrolledFor = useRef<Step | null>(null)
  const prepare = useRef(onPrepare)
  prepare.current = onPrepare

  useEffect(() => {
    if (!open) return
    setTourId(open === 'menu' || !ALL_TOURS.some(t => t.id === open) ? null : open)
    setIndex(0)
  }, [open])

  // Open what the tour and the step need: the tour's page when it starts, then any panel a step asks for
  useEffect(() => {
    if (!open || !active) return
    const prep = { ...(index === 0 ? active.prep : undefined), ...step?.prep }
    if (prep.window || prep.side !== undefined) prepare.current(prep)
  }, [open, active, index, step])

  // Track the target's position; it can move when the window resizes, the layout changes or the page scrolls.
  useLayoutEffect(() => {
    if (!open || !step) { setRect(null); return }
    const measure = () => {
      const el = step.target ? findTarget(step.target) : null
      if (el && scrolledFor.current !== step) {
        scrolledFor.current = step
        const r = el.getBoundingClientRect()
        if (r.top < 90 || r.bottom > window.innerHeight - 40) el.scrollIntoView({ block: r.height > window.innerHeight * 0.6 ? 'start' : 'center', behavior: 'smooth' })
      }
      const r = el?.getBoundingClientRect()
      const next = r && r.width > 0 && r.height > 0 ? r : null
      setRect(prev => (prev && next && ['left', 'top', 'width', 'height'].every(k => prev[k as 'left'] === next[k as 'left']) ? prev : next))
    }
    measure()
    const soon = setTimeout(measure, 60)
    window.addEventListener('resize', measure)
    const timer = setInterval(measure, 150)
    return () => { clearTimeout(soon); window.removeEventListener('resize', measure); clearInterval(timer) }
  }, [open, step])

  // The card's real height, so it is never placed partly off the bottom of the screen
  useLayoutEffect(() => {
    const h = cardRef.current?.offsetHeight
    if (h && h !== cardH) setCardH(h)
  })

  function finish() {
    markSeen()
    onClose()
  }
  function start(id: string) {
    scrolledFor.current = null
    setTourId(id)
    setIndex(0)
  }
  const next = () => (last ? finish() : setIndex(i => i + 1))

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish()
      else if (active && e.key === 'ArrowRight') next()
      else if (active && e.key === 'ArrowLeft') setIndex(i => Math.max(0, i - 1))
      else return
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, active, last])

  if (!open) return null

  // Menu: the quick tour, then one tour per page
  if (!active) return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="tutorial-menu-title">
      <div className="absolute inset-0 bg-slate-950/65" onClick={finish} />
      <div className="relative w-full max-w-lg max-h-[calc(100vh-2rem)] overflow-y-auto bg-slate-950 text-slate-300 border border-slate-700 rounded-xl shadow-2xl p-5 text-xs animate-in fade-in">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="tutorial-menu-title" className="font-bold text-base text-white">Tutorials</h3>
            <p className="mt-0.5 text-slate-400">Pick the quick tour, or a page to have it explained step by step.</p>
          </div>
          <button onClick={finish} aria-label="Close tutorials" className="text-slate-400 hover:text-white cursor-pointer p-0.5 rounded hover:bg-slate-900 transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>
        <button type="button" onClick={() => start('quick')}
          className="mt-4 w-full flex items-center gap-3 rounded-lg border border-blue-500/50 bg-blue-600/15 hover:bg-blue-600/25 px-3.5 py-3 text-left cursor-pointer transition-colors">
          <span className="flex-1 min-w-0">
            <span className="block font-semibold text-sm text-white">{QUICK.title}</span>
            <span className="block text-slate-400">{QUICK.summary}</span>
          </span>
          <span className="text-[11px] font-mono text-slate-400 shrink-0">{QUICK.steps.length} steps</span>
          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
        </button>
        <h4 className="mt-5 mb-2 text-[11px] font-mono uppercase tracking-wider text-slate-500">Explain a page</h4>
        <ul className="space-y-1">
          {PAGE_TOURS.map(t => <li key={t.id}>
            <button type="button" onClick={() => start(t.id)}
              className="w-full flex items-center gap-3 rounded-lg border border-slate-800 hover:border-slate-600 hover:bg-slate-900 px-3.5 py-2.5 text-left cursor-pointer transition-colors">
              <span className="flex-1 min-w-0">
                <span className="block font-semibold text-[13px] text-slate-100">{t.title}</span>
                <span className="block text-slate-400">{t.summary}</span>
              </span>
              <span className="text-[11px] font-mono text-slate-500 shrink-0">{t.steps.length} steps</span>
              <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
            </button>
          </li>)}
        </ul>
      </div>
    </div>
  )

  // Put the card beside the target where it fits: right, below, above, then left; always inside the viewport.
  const vw = window.innerWidth, vh = window.innerHeight
  const cardW = Math.min(CARD_W, vw - 32)
  let cardStyle: React.CSSProperties = { left: (vw - cardW) / 2, top: vh / 2, transform: 'translateY(-50%)' }
  if (rect) {
    const clampX = (x: number) => Math.min(Math.max(x, 16), vw - cardW - 16)
    const clampY = (y: number) => Math.min(Math.max(y, 16), vh - cardH - 16)
    if (rect.right + PAD + GAP + cardW < vw - 16)
      cardStyle = { left: rect.right + PAD + GAP, top: clampY(rect.top - PAD) }
    else if (rect.bottom + PAD + GAP + cardH < vh - 16)
      cardStyle = { left: clampX(rect.left), top: rect.bottom + PAD + GAP }
    else if (rect.top - PAD - GAP - cardH > 16)
      cardStyle = { left: clampX(rect.left), bottom: vh - rect.top + PAD + GAP }
    else if (rect.left - PAD - GAP - cardW > 16)
      cardStyle = { left: rect.left - PAD - GAP - cardW, top: clampY(rect.top - PAD) }
    else // The target fills the screen (e.g. a big table): keep the card in the lower right corner, over it
      cardStyle = { right: 24, bottom: 24 }
  }
  const total = active.steps.length

  return (
    <div className="fixed inset-0 z-[100]" role="dialog" aria-modal="true" aria-labelledby="tutorial-title">
      {/* Clicks outside the card are swallowed so the tour isn't lost by accident */}
      <div className="absolute inset-0" onClick={e => e.stopPropagation()} />
      {rect ? (
        <div
          className="absolute rounded-lg ring-2 ring-blue-500 pointer-events-none transition-all duration-200"
          style={{
            left: rect.left - PAD, top: Math.max(rect.top - PAD, 0), width: rect.width + PAD * 2,
            height: Math.min(rect.bottom + PAD, vh) - Math.max(rect.top - PAD, 0),
            boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.65)',
          }}
        />
      ) : (
        <div className="absolute inset-0 bg-slate-950/65 pointer-events-none" />
      )}

      <div
        ref={cardRef}
        className="absolute bg-slate-950 text-slate-300 border border-slate-700 rounded-xl shadow-2xl p-4 text-xs animate-in fade-in"
        style={{ ...cardStyle, width: cardW }}
      >
        {/* First step: which tour this is, with a way to pick another one */}
        {index === 0 ? (
          <div className="flex items-center justify-between gap-2 -mt-1 mb-2.5 pb-2.5 border-b border-slate-800">
            <span className="text-[10px] font-mono uppercase tracking-wider text-blue-300/80 truncate">{active.title}</span>
            <button type="button" onClick={() => setTourId(null)}
              className="shrink-0 flex items-center gap-1 rounded-md border border-slate-700 hover:border-slate-500 hover:bg-slate-900 px-2 py-0.5 text-[11px] text-slate-200 cursor-pointer transition-colors">
              Change tutorial
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>
        ) : active !== QUICK && <p className="text-[10px] font-mono uppercase tracking-wider text-blue-300/80 mb-1">{active.title}</p>}
        <div className="flex items-start justify-between gap-3 mb-1.5">
          <h3 id="tutorial-title" className="font-bold text-sm text-white">{step!.title}</h3>
          <button onClick={finish} aria-label="Close tutorial" className="text-slate-400 hover:text-white cursor-pointer p-0.5 rounded hover:bg-slate-900 transition-colors">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <p className="leading-relaxed text-slate-300">{step!.body}</p>
        {/* Progress: one dot per step */}
        <div className="flex gap-1 mt-3" aria-hidden="true">
          {active.steps.map((_, i) => <span key={i} className={`h-1 flex-1 rounded-full ${i <= index ? 'bg-blue-500' : 'bg-slate-800'}`} />)}
        </div>
        <div className="flex items-center justify-between mt-3">
          <button onClick={() => setTourId(null)} className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-white cursor-pointer" title="Pick another tour">
            <ArrowLeft className="w-3 h-3" />
            <span>All tours</span>
            <span className="ml-1.5 font-mono text-slate-500">{index + 1} of {total}</span>
          </button>
          <div className="flex items-center gap-1.5">
            {!last && (
              <button onClick={finish} className="px-2.5 py-1 text-slate-400 hover:text-white rounded-lg cursor-pointer">Skip</button>
            )}
            {index > 0 && (
              <button onClick={() => setIndex(i => i - 1)} className="px-2.5 py-1 border border-slate-700 hover:bg-slate-900 text-slate-200 rounded-lg cursor-pointer transition-colors">Back</button>
            )}
            <button
              onClick={next}
              className="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-medium cursor-pointer transition-colors"
            >
              {last ? 'Done' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
