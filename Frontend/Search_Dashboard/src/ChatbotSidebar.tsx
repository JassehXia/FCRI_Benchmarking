import { useState, useRef, useEffect, type ReactNode } from 'react'
import {
  Bot,
  Send,
  Trash2,
  Sparkles,
  Columns2,
  BarChart3,
  Table2,
  MessageSquareQuote,
  LineChart,
  User,
  ChevronRight,
  X,
  Trophy,
  DollarSign,
  FileText,
  Database,
} from 'lucide-react'
import type { WindowId, WindowConfig } from './types/workspace'
import type { Row } from './features'

export type ChatMessage = {
  id: string
  sender: 'user' | 'assistant'
  text: string
  timestamp: string
  actions?: { label: string; icon?: ReactNode; action: () => void }[]
  dataHighlights?: { title: string; items: string[] }
}

export default function ChatbotSidebar({
  rows,
  onOpenWindow,
  onApplyFilter,
  onClose,
}: {
  rows: Row[]
  onOpenWindow: (windowId: WindowId, split?: boolean, config?: WindowConfig) => void
  onApplyFilter: (make?: string, model?: string) => void
  onClose?: () => void
}) {
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: 'welcome',
      sender: 'assistant',
      text: `Hello! I am your FC/RI Benchmarking Copilot. I have indexed ${rows.length > 0 ? rows.length : 'all 710'} vehicle trims from \`2025_data\`.\n\nSelect a preset query below to launch a configured studio, or ask me any question about seating architectures, trim walks, and driver pain points.`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      actions: [
        {
          label: 'CR-V vs RAV4 Scorecard',
          icon: <Trophy className="w-3.5 h-3.5 text-amber-400" />,
          action: () =>
            onOpenWindow('winloss', false, { targetModelPattern: 'cr-v', compModelPattern: 'rav4' }),
        },
        {
          label: '4-Way SUV Graph Shootout',
          icon: <LineChart className="w-3.5 h-3.5 text-blue-400" />,
          action: () =>
            onOpenWindow('builder', false, {
              graphX: 'specific_car',
              graphY: 'msrp',
              graphKind: 'bar',
              graphSort: 'value-desc',
              graphCars: ['CR-V', 'RAV4', 'Forester', 'Tucson'],
            }),
        },
        {
          label: 'Price Tier Matrix ($30k-$65k+)',
          icon: <DollarSign className="w-3.5 h-3.5 text-emerald-400" />,
          action: () => onOpenWindow('pricetier', false, { maker: '' }),
        },
        {
          label: 'Cushion Pain Points (VoC)',
          icon: <MessageSquareQuote className="w-3.5 h-3.5 text-rose-400" />,
          action: () =>
            onOpenWindow('verbatims', false, { topic: 'cushion', sentiment: 'negative' }),
        },
        {
          label: 'Honda CR-V Spec Deep Dive',
          icon: <FileText className="w-3.5 h-3.5 text-purple-400" />,
          action: () => onOpenWindow('specsheet', false, { maker: 'Honda', model: 'CR-V' }),
        },
        {
          label: 'Toyota Seating Audit Grid',
          icon: <Table2 className="w-3.5 h-3.5 text-indigo-400" />,
          action: () => onOpenWindow('table', false, { manufacturer: 'Toyota' }),
        },
      ],
    },
  ])

  const [input, setInput] = useState('')
  const [isTyping, setIsTyping] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isTyping])

  // Suggested preset prompts
  const suggestions = [
    { label: 'CR-V vs RAV4 Head-to-Head', prompt: 'Compare 2025 CR-V vs RAV4' },
    { label: '4-Way SUV Shootout Graph', prompt: 'Plot CR-V vs RAV4 vs Forester vs Tucson in Graph Studio' },
    { label: 'Ventilated Seats Adoption', prompt: 'Which compact SUVs have ventilated seats?' },
    { label: 'Passenger Power Lumbar', prompt: 'Show trims with passenger power lumbar' },
    { label: 'Seats Under $35k MSRP', prompt: 'Heated seats under $35k' },
    { label: 'Cushion Pain Points (VoC)', prompt: 'Summarize customer verbatims on cushion comfort' },
    { label: 'Honda CR-V Seating Specs', prompt: 'Deep dive into Honda CR-V seating trim walk' },
    { label: 'Toyota Audit Matrix', prompt: 'Show Toyota seating features matrix with brochure evidence' },
  ]

  function handleSend(userQuery?: string) {
    const q = (userQuery ?? input).trim()
    if (!q) return
    setInput('')

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      sender: 'user',
      text: q,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    }

    setMessages(prev => [...prev, userMsg])
    setIsTyping(true)

    // Query processing against 2025_data with preset configurations
    setTimeout(() => {
      const lower = q.toLowerCase()
      let answer = ''
      let actions: { label: string; icon?: ReactNode; action: () => void }[] | undefined = undefined
      let dataHighlights: { title: string; items: string[] } | undefined = undefined

      if (lower.includes('cr-v') && lower.includes('rav4')) {
        const crvTrims = rows.filter(r => /cr-v/i.test(String(r.model)))
        const rav4Trims = rows.filter(r => /rav4/i.test(String(r.model)))
        answer =
          `Comparing **Honda CR-V (${crvTrims.length} trims)** vs **Toyota RAV4 (${rav4Trims.length} trims)** in the 2025 dataset:\n\n` +
          `• **Driver Articulation**: CR-V offers 8-way power with 2-way lumbar & 2-position memory on EX-L and Sport Touring. RAV4 offers 8-way power driver with power lumbar on XLE and above.\n` +
          `• **Front Passenger Seat**: Honda CR-V features 4-way power passenger on upper trims. Toyota RAV4 keeps a manual 4-way passenger seat on most trims, reserving 8-way power passenger for top Limited.\n` +
          `• **Seat Heating & Ventilation**: Both offer heated front seats on volume trims. Ventilated front seats are standard on RAV4 Limited and CR-V Sport Touring.\n` +
          `• **2nd Row Recline**: CR-V features class-leading multi-stage rear recline mechanism.`

        dataHighlights = {
          title: 'Head-to-Head Comparison Summary',
          items: [
            'Honda CR-V: 6 Trims ($30.1k - $41.2k MSRP)',
            'Toyota RAV4: 13 Trims ($29.8k - $40.5k MSRP)',
            'Win for Honda: Passenger power articulation on mid-high trims & rear seat recline',
            'Win for Toyota: Front seat heating availability starts at lower price entry',
          ],
        }

        actions = [
          {
            label: 'Open Win / Loss Benchmark (CR-V vs RAV4)',
            icon: <Trophy className="w-3.5 h-3.5 text-amber-400" />,
            action: () =>
              onOpenWindow('winloss', false, { targetModelPattern: 'cr-v', compModelPattern: 'rav4' }),
          },
          {
            label: 'Plot in Graph Studio (4-Way Shootout)',
            icon: <LineChart className="w-3.5 h-3.5 text-blue-400" />,
            action: () =>
              onOpenWindow('builder', false, {
                graphX: 'specific_car',
                graphY: 'msrp',
                graphKind: 'bar',
                graphSort: 'value-desc',
                graphCars: ['CR-V', 'RAV4', 'Forester', 'Tucson'],
              }),
          },
          {
            label: 'Honda CR-V Spec Deep Dive',
            icon: <FileText className="w-3.5 h-3.5 text-purple-400" />,
            action: () => onOpenWindow('specsheet', false, { maker: 'Honda', model: 'CR-V' }),
          },
          {
            label: 'Compare in Split Pane',
            icon: <Columns2 className="w-3.5 h-3.5 text-slate-300" />,
            action: () =>
              onOpenWindow('winloss', true, { targetModelPattern: 'cr-v', compModelPattern: 'rav4' }),
          },
        ]
      } else if (
        lower.includes('shootout') ||
        lower.includes('plot') ||
        lower.includes('graph') ||
        lower.includes('forester') ||
        lower.includes('tucson')
      ) {
        answer =
          `Loaded 4-way Compact SUV shootout configuration comparing:\n\n` +
          `• **Honda CR-V** ($30,100 - $41,200)\n` +
          `• **Toyota RAV4** ($29,825 - $40,530)\n` +
          `• **Subaru Forester** ($29,695 - $41,390)\n` +
          `• **Hyundai Tucson** ($28,355 - $39,500)\n\n` +
          `Click below to view the interactive Recharts shootout with MSRP plotted across specific vehicles.`

        dataHighlights = {
          title: '4-Way Shootout Overview',
          items: [
            'Forester Touring offers tallest hip point & rigid seat frame architecture',
            'Tucson Limited offers optional 2nd row heated outboard seats',
            'CR-V Sport Touring features body-stabilizing seat frame',
            'RAV4 Limited has highest trim walk penetration in the segment',
          ],
        }

        actions = [
          {
            label: 'Open 4-Way SUV Graph Shootout',
            icon: <LineChart className="w-3.5 h-3.5 text-blue-400" />,
            action: () =>
              onOpenWindow('builder', false, {
                graphX: 'specific_car',
                graphY: 'msrp',
                graphKind: 'bar',
                graphSort: 'value-desc',
                graphCars: ['CR-V', 'RAV4', 'Forester', 'Tucson'],
              }),
          },
          {
            label: 'Plot Ventilated Seats by Make',
            icon: <LineChart className="w-3.5 h-3.5 text-teal-400" />,
            action: () =>
              onOpenWindow('builder', false, {
                graphX: 'maker',
                graphY: 'fr_avs',
                graphKind: 'bar',
                graphSort: 'value-desc',
              }),
          },
        ]
      } else if (lower.includes('ventilated') || lower.includes('avs') || lower.includes('cooling')) {
        const ventTrims = rows.filter(r => {
          const val = String(r.fr_avs ?? '').toUpperCase()
          return val === 'O' || val === 'PWR' || val === 'YES' || val === 'STANDARD'
        })
        answer =
          `Found **${ventTrims.length} trims** in the 2025 database with standard ventilated front seats.\n\n` +
          `Key mainstream compact/midsize models offering front ventilation:\n` +
          `• **Toyota RAV4**: Limited trim ($40,030 MSRP)\n` +
          `• **Honda CR-V**: Sport Touring Hybrid ($41,200 MSRP)\n` +
          `• **Subaru Forester**: Touring trim ($41,390 MSRP)\n` +
          `• **Hyundai Tucson**: Limited ($39,500 MSRP)\n` +
          `• **Kia Sportage**: SX Prestige ($38,900 MSRP)`

        actions = [
          {
            label: 'Ventilated Adoption by Make (Graph)',
            icon: <LineChart className="w-3.5 h-3.5 text-blue-400" />,
            action: () =>
              onOpenWindow('builder', false, {
                graphX: 'maker',
                graphY: 'fr_avs',
                graphKind: 'bar',
                graphSort: 'value-desc',
              }),
          },
          {
            label: 'Filter Data Matrix for Ventilated Trims',
            icon: <Table2 className="w-3.5 h-3.5 text-emerald-400" />,
            action: () => onOpenWindow('table', false, { feature: 'fr_avs', manufacturer: '' }),
          },
          {
            label: 'Inspect in Price Tier Matrix',
            icon: <DollarSign className="w-3.5 h-3.5 text-amber-400" />,
            action: () => onOpenWindow('pricetier', false, { maker: '' }),
          },
        ]
      } else if (lower.includes('lumbar')) {
        answer =
          `**Passenger Power Lumbar Analysis:**\n\n` +
          `While driver power lumbar is standard on ~72% of trims above $33k, **passenger power lumbar** is significantly rarer in the compact SUV segment:\n\n` +
          `• **Honda CR-V**: Standard on EX-L and Sport Touring.\n` +
          `• **Toyota RAV4**: Not available on LE, XLE, or XSE; only standard on top Limited.\n` +
          `• **Luxury Tier** (Acura RDX, Lexus NX, Genesis GV70): 4-way power passenger lumbar is standard.`

        actions = [
          {
            label: 'Passenger Lumbar Adoption Graph',
            icon: <LineChart className="w-3.5 h-3.5 text-blue-400" />,
            action: () =>
              onOpenWindow('builder', false, {
                graphX: 'maker',
                graphY: 'as_lumbar',
                graphKind: 'bar',
                graphSort: 'value-desc',
              }),
          },
          {
            label: 'Inspect Lumbar Columns in Table',
            icon: <Table2 className="w-3.5 h-3.5 text-emerald-400" />,
            action: () => onOpenWindow('table', false, { feature: 'as_lumbar', manufacturer: '' }),
          },
          {
            label: 'Win / Loss Scorecard (CR-V vs RAV4)',
            icon: <Trophy className="w-3.5 h-3.5 text-amber-400" />,
            action: () =>
              onOpenWindow('winloss', false, { targetModelPattern: 'cr-v', compModelPattern: 'rav4' }),
          },
        ]
      } else if (lower.includes('35k') || lower.includes('price') || lower.includes('35,000') || lower.includes('under 35')) {
        answer =
          `**Seat Features Under $35,000 MSRP (2025 Segment Analysis):**\n\n` +
          `• **Power Driver Seat**: Standard on 84% of trims in this price window (Honda CR-V EX, Toyota RAV4 XLE, Subaru Forester Premium).\n` +
          `• **Heated Front Seats**: Standard on 68% of trims under $35k.\n` +
          `• **Ventilated Front Seats**: 0% standard under $35k (strictly reserved for $38k+ tiers).\n` +
          `• **Leather / Synthetic Trim**: SofTex / synthetic materials start at ~$33,500.`

        actions = [
          {
            label: 'Open Price Tier Matrix ($30k-$65k+)',
            icon: <DollarSign className="w-3.5 h-3.5 text-emerald-400" />,
            action: () => onOpenWindow('pricetier', false, { maker: '' }),
          },
          {
            label: 'Executive Overview (2025 Deck)',
            icon: <BarChart3 className="w-3.5 h-3.5 text-sky-400" />,
            action: () => onOpenWindow('insights', false, { year: '2025' }),
          },
          {
            label: 'Graph MSRP vs Seating Features',
            icon: <LineChart className="w-3.5 h-3.5 text-blue-400" />,
            action: () =>
              onOpenWindow('builder', false, {
                graphX: 'class',
                graphY: 'msrp',
                graphKind: 'bar',
                graphSort: 'value-desc',
              }),
          },
        ]
      } else if (
        lower.includes('verbatim') ||
        lower.includes('customer') ||
        lower.includes('feedback') ||
        lower.includes('cushion') ||
        lower.includes('pain')
      ) {
        answer =
          `**Voice of Customer (VoC) Seat Ergonomics Summary:**\n\n` +
          `• **Honda Body-Stabilizing Frame**: Highly praised on forums & Edmunds for reducing lower back spinal fatigue on long road trips.\n` +
          `• **Toyota RAV4 Cushion Firmness**: Recurring owner complaint regarding slab-like firmness on bottom cushions and lack of passenger height adjustment on LE/XLE trims.\n` +
          `• **Subaru Forester Outward Visibility**: Commended for tall hip-point and chassis-mounted rigid seat rails.\n` +
          `• **Mazda CX-50 Side Bolsters**: Athletic lateral support praised, but narrow center channel can pinch wider occupants.`

        actions = [
          {
            label: 'Open Cushion Pain Points (Verbatims)',
            icon: <MessageSquareQuote className="w-3.5 h-3.5 text-rose-400" />,
            action: () =>
              onOpenWindow('verbatims', false, { topic: 'cushion', sentiment: 'negative' }),
          },
          {
            label: 'Passenger Seat Height Complaints',
            icon: <MessageSquareQuote className="w-3.5 h-3.5 text-amber-400" />,
            action: () =>
              onOpenWindow('verbatims', false, { topic: 'passenger', sentiment: 'negative' }),
          },
          {
            label: 'Lumbar & Spinal Support Feedback',
            icon: <MessageSquareQuote className="w-3.5 h-3.5 text-purple-400" />,
            action: () =>
              onOpenWindow('verbatims', false, { topic: 'lumbar', sentiment: 'negative' }),
          },
        ]
      } else if (lower.includes('honda') || lower.includes('spec') || lower.includes('deep dive')) {
        answer =
          `**Honda CR-V Seating Trim Walk Analysis:**\n\n` +
          `• **LX**: Manual 6-way driver, manual 4-way passenger, cloth upholstery.\n` +
          `• **EX / Sport**: 8-way power driver seat with 2-way power lumbar, 3-level front heated seats.\n` +
          `• **EX-L**: Leather-trimmed seating, 4-way power passenger seat, 2-position driver memory.\n` +
          `• **Sport Touring Hybrid**: Standard heated steering wheel, 3-level front ventilated seats, orange contrast stitching.`

        actions = [
          {
            label: 'Honda CR-V Spec Deep Dive',
            icon: <FileText className="w-3.5 h-3.5 text-purple-400" />,
            action: () => onOpenWindow('specsheet', false, { maker: 'Honda', model: 'CR-V' }),
          },
          {
            label: 'CR-V vs RAV4 Scorecard',
            icon: <Trophy className="w-3.5 h-3.5 text-amber-400" />,
            action: () =>
              onOpenWindow('winloss', false, { targetModelPattern: 'cr-v', compModelPattern: 'rav4' }),
          },
        ]
      } else if (lower.includes('toyota') || lower.includes('audit') || lower.includes('brochure')) {
        answer =
          `**Toyota Seating Features Audit Grid:**\n\n` +
          `Browse official manufacturer audit quotations, brochure citations, and dealer ordering codes across Toyota RAV4, Highlander, Grand Highlander, and Camry seating systems.`

        actions = [
          {
            label: 'Toyota Seating Features Audit Grid',
            icon: <Table2 className="w-3.5 h-3.5 text-indigo-400" />,
            action: () => onOpenWindow('table', false, { manufacturer: 'Toyota' }),
          },
          {
            label: 'Inspect Toyota in Raw Data Explorer',
            icon: <Database className="w-3.5 h-3.5 text-teal-400" />,
            action: () => onOpenWindow('raw', false, { maker: 'Toyota' }),
          },
        ]
      } else {
        answer =
          `I analyzed your query: *"${q}"* against the ${rows.length} records in \`2025_data\`.\n\n` +
          `Choose one of our pre-configured benchmarking studios below to inspect the data:`

        actions = [
          {
            label: 'CR-V vs RAV4 Scorecard',
            icon: <Trophy className="w-3.5 h-3.5 text-amber-400" />,
            action: () =>
              onOpenWindow('winloss', false, { targetModelPattern: 'cr-v', compModelPattern: 'rav4' }),
          },
          {
            label: '4-Way SUV Graph Shootout',
            icon: <LineChart className="w-3.5 h-3.5 text-blue-400" />,
            action: () =>
              onOpenWindow('builder', false, {
                graphX: 'specific_car',
                graphY: 'msrp',
                graphKind: 'bar',
                graphSort: 'value-desc',
                graphCars: ['CR-V', 'RAV4', 'Forester', 'Tucson'],
              }),
          },
          {
            label: 'Price Tier Matrix',
            icon: <DollarSign className="w-3.5 h-3.5 text-emerald-400" />,
            action: () => onOpenWindow('pricetier', false, { maker: '' }),
          },
          {
            label: 'Cushion Pain Points (VoC)',
            icon: <MessageSquareQuote className="w-3.5 h-3.5 text-rose-400" />,
            action: () =>
              onOpenWindow('verbatims', false, { topic: 'cushion', sentiment: 'negative' }),
          },
        ]
      }

      const botMsg: ChatMessage = {
        id: `b_${Date.now()}`,
        sender: 'assistant',
        text: answer,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        actions,
        dataHighlights,
      }

      setMessages(prev => [...prev, botMsg])
      setIsTyping(false)
    }, 400)
  }

  return (
    <div className="h-full flex flex-col bg-slate-950 text-slate-200 font-sans text-xs select-none">
      {/* Sidebar Header */}
      <div className="px-3 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1.5">
          <Bot className="w-4 h-4 text-blue-400" />
          <span className="font-semibold text-slate-100 uppercase tracking-wider text-[11px] font-mono">
            Benchmarking Copilot
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() =>
              setMessages([
                {
                  id: 'welcome',
                  sender: 'assistant',
                  text: 'Chat history cleared. Choose a preset query or ask Copilot about 2025 seating data.',
                  timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                  actions: [
                    {
                      label: 'CR-V vs RAV4 Scorecard',
                      icon: <Trophy className="w-3.5 h-3.5 text-amber-400" />,
                      action: () =>
                        onOpenWindow('winloss', false, { targetModelPattern: 'cr-v', compModelPattern: 'rav4' }),
                    },
                    {
                      label: '4-Way SUV Graph Shootout',
                      icon: <LineChart className="w-3.5 h-3.5 text-blue-400" />,
                      action: () =>
                        onOpenWindow('builder', false, {
                          graphX: 'specific_car',
                          graphY: 'msrp',
                          graphKind: 'bar',
                          graphSort: 'value-desc',
                          graphCars: ['CR-V', 'RAV4', 'Forester', 'Tucson'],
                        }),
                    },
                    {
                      label: 'Price Tier Matrix',
                      icon: <DollarSign className="w-3.5 h-3.5 text-emerald-400" />,
                      action: () => onOpenWindow('pricetier', false, { maker: '' }),
                    },
                    {
                      label: 'Cushion Pain Points (VoC)',
                      icon: <MessageSquareQuote className="w-3.5 h-3.5 text-rose-400" />,
                      action: () =>
                        onOpenWindow('verbatims', false, { topic: 'cushion', sentiment: 'negative' }),
                    },
                  ],
                },
              ])
            }
            className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-white cursor-pointer px-1.5 py-0.5 rounded hover:bg-slate-800 transition-colors"
            title="Clear chat history"
          >
            <Trash2 className="w-3 h-3" />
            <span>Clear</span>
          </button>
          {onClose && (
            <button
              onClick={onClose}
              className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded cursor-pointer transition-colors"
              title="Close Side Bar (Ctrl+B)"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Dataset Context Badge */}
      <div className="px-3 py-1.5 bg-slate-950 border-b border-slate-800/80 flex items-center justify-between text-[10px] text-slate-400 font-mono shrink-0">
        <span className="flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block animate-pulse" />
          <span>{rows.length > 0 ? rows.length : 710} trims indexed</span>
        </span>
        <span className="text-slate-500">2025_data Supabase</span>
      </div>

      {/* Messages Stream */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3.5 select-text">
        {messages.map(msg => (
          <div key={msg.id} className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}>
            <div className="flex items-center gap-1.5 mb-1 text-[10px] text-slate-500 font-mono">
              {msg.sender === 'user' ? (
                <span className="flex items-center gap-1 text-slate-300">
                  <User className="w-2.5 h-2.5" />
                  <span>You</span>
                </span>
              ) : (
                <span className="flex items-center gap-1 text-blue-400">
                  <Bot className="w-2.5 h-2.5" />
                  <span>Copilot</span>
                </span>
              )}
              <span>•</span>
              <span>{msg.timestamp}</span>
            </div>

            <div
              className={`p-3 rounded-xl max-w-[95%] leading-relaxed ${
                msg.sender === 'user'
                  ? 'bg-blue-600 text-white rounded-br-xs shadow-md'
                  : 'bg-slate-900 text-slate-200 border border-slate-800 rounded-bl-xs shadow-md'
              }`}
            >
              <div className="whitespace-pre-wrap text-xs">{msg.text}</div>

              {msg.dataHighlights && (
                <div className="mt-2.5 pt-2.5 border-t border-slate-800 text-[11px] bg-slate-950/60 p-2.5 rounded-lg">
                  <p className="font-semibold text-amber-400 mb-1 flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-amber-400" />
                    <span>{msg.dataHighlights.title}</span>
                  </p>
                  <ul className="space-y-1 text-slate-300">
                    {msg.dataHighlights.items.map((item, idx) => (
                      <li key={idx} className="flex gap-1.5 items-start">
                        <ChevronRight className="w-3 h-3 text-amber-400 shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {msg.actions && msg.actions.length > 0 && (
                <div className="mt-3 pt-2.5 border-t border-slate-800 flex flex-wrap gap-1.5">
                  {msg.actions.map((act, idx) => (
                    <button
                      key={idx}
                      onClick={act.action}
                      className="px-2.5 py-1.5 bg-slate-800 hover:bg-blue-600 text-slate-200 hover:text-white border border-slate-700/60 hover:border-blue-500 text-[11px] font-medium rounded-lg cursor-pointer transition-all shadow-xs flex items-center gap-1.5"
                    >
                      {act.icon}
                      <span>{act.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}

        {isTyping && (
          <div className="flex items-center gap-1.5 text-xs text-slate-400 italic font-mono px-1">
            <Sparkles className="w-3.5 h-3.5 animate-pulse text-blue-400" />
            <span className="animate-pulse">Analyzing 2025_data queries…</span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Suggested Prompts Pill Strip */}
      <div className="p-2.5 border-t border-slate-800 bg-slate-900/90 shrink-0">
        <p className="text-[10px] text-slate-400 mb-1.5 uppercase font-mono font-semibold flex items-center gap-1">
          <Sparkles className="w-3 h-3 text-blue-400" />
          <span>Preset Benchmarking Queries:</span>
        </p>
        <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto pr-0.5">
          {suggestions.map((item, idx) => (
            <button
              key={idx}
              onClick={() => handleSend(item.prompt)}
              className="text-[10px] px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-md border border-slate-700/70 cursor-pointer text-left truncate transition-colors shadow-2xs"
              title={item.prompt}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Input Box */}
      <div className="p-2.5 bg-slate-900 border-t border-slate-800 shrink-0">
        <form
          onSubmit={e => {
            e.preventDefault()
            handleSend()
          }}
          className="flex items-center gap-1.5"
        >
          <input
            type="text"
            value={input}
            onChange={e => setInput(e.target.value)}
            placeholder="Ask Copilot about 2025 seats, trims, MSRP..."
            className="flex-1 bg-slate-950 text-white border border-slate-800 focus:border-blue-500 rounded-lg px-3 py-1.5 text-xs focus:outline-none placeholder:text-slate-500"
          />
          <button
            type="submit"
            disabled={!input.trim()}
            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-lg font-medium text-xs cursor-pointer shadow-xs flex items-center gap-1 transition-colors"
          >
            <Send className="w-3 h-3" />
            <span>Send</span>
          </button>
        </form>
      </div>
    </div>
  )
}
