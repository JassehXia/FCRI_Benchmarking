import { useState, useMemo, useEffect } from 'react'
import {
  FileText,
  Search,
  ExternalLink,
  ShieldCheck,
  Zap,
  Printer,
  ChevronRight,
  Info,
  Check,
  AlertCircle,
  Layers,
  Flame,
  Wind,
  Headphones,
  Sliders,
} from 'lucide-react'
import {
  fullLabel,
  valueText,
  provenanceOf,
  vehicleName,
  type Row,
} from './features'
import { SaveSlideButton } from './SlidesPanel'
import { saveSlide } from './slides'
import { EditButton, ManualTag, ROW_SAVED, editableColumns, isManual, openRowEditor, openValueEditor, type RowSaved } from './editing'

export default function TrimSpecDeepDive({
  rows,
  onOpenEvidence,
  initialMake,
  initialModel,
  initialSearch,
}: {
  rows: Row[]
  onOpenEvidence?: (row: Row, field: string) => void
  initialMake?: string
  initialModel?: string
  initialSearch?: string
}) {
  const initialIndex = useMemo(() => {
    if (initialModel) {
      const idx = rows.findIndex(r => new RegExp(initialModel, 'i').test(String(r.model)))
      if (idx !== -1) return idx
    }
    return 0
  }, [rows, initialModel])

  const [selectedIdx, setSelectedIdx] = useState<number>(initialIndex)
  const [searchFilter, setSearchFilter] = useState<string>(initialSearch ?? '')
  const [selectedMake, setSelectedMake] = useState<string>(initialMake ?? '')

  useEffect(() => {
    if (initialModel && rows.length > 0) {
      const idx = rows.findIndex(r => new RegExp(initialModel, 'i').test(String(r.model)))
      if (idx !== -1) setSelectedIdx(idx)
    }
  }, [rows, initialModel])

  useEffect(() => {
    if (initialMake) setSelectedMake(initialMake)
  }, [initialMake])

  // A trim added from here is selected once it arrives in the rows.
  const [pendingId, setPendingId] = useState<unknown>(null)
  useEffect(() => {
    const onSaved = (e: Event) => { const { row, created } = (e as CustomEvent<RowSaved>).detail; if (created) setPendingId(row.id) }
    window.addEventListener(ROW_SAVED, onSaved)
    return () => window.removeEventListener(ROW_SAVED, onSaved)
  }, [])
  useEffect(() => {
    if (pendingId == null) return
    const idx = rows.findIndex(r => r.id === pendingId)
    if (idx !== -1) { setSelectedMake(''); setSearchFilter(''); setSelectedIdx(idx); setPendingId(null) }
  }, [rows, pendingId])

  useEffect(() => {
    if (initialSearch !== undefined) setSearchFilter(initialSearch)
  }, [initialSearch])

  // Unique makes
  const makes = useMemo(() => {
    return Array.from(new Set(rows.map(r => String(r.maker ?? '')).filter(Boolean))).sort()
  }, [rows])

  // Filtered vehicle options
  const filteredVehicles = useMemo(() => {
    return rows
      .map((r, i) => ({
        index: i,
        id: String(r.id ?? i),
        make: String(r.maker ?? ''),
        model: String(r.model ?? ''),
        trim: String(r.trim ?? ''),
        pt: String(r.pt ?? ''),
        my: String(r.my ?? ''),
        msrp: r.msrp,
        label: `${r.maker ?? ''} ${r.model ?? ''} ${r.trim ?? ''} (${r.pt ?? ''})`,
        row: r,
      }))
      .filter(v => {
        if (selectedMake && v.make.toLowerCase() !== selectedMake.toLowerCase()) return false
        if (searchFilter) {
          const q = searchFilter.toLowerCase()
          return v.label.toLowerCase().includes(q)
        }
        return true
      })
  }, [rows, selectedMake, searchFilter])

  // The make filter uses the data's own spelling ("Honda" preset -> "HONDA"), so the dropdown shows what is filtered.
  useEffect(() => {
    if (!selectedMake) return
    const match = makes.find(m => m.toLowerCase() === selectedMake.toLowerCase())
    if (match && match !== selectedMake) setSelectedMake(match)
  }, [makes, selectedMake])

  // The trim shown (and edited) is always one in the dropdown: if the filters leave it out, show the first match.
  useEffect(() => {
    if (filteredVehicles.length && !filteredVehicles.some(v => v.index === selectedIdx)) setSelectedIdx(filteredVehicles[0].index)
  }, [filteredVehicles, selectedIdx])

  const currentVehicle = rows[selectedIdx] ?? rows[0]

  // Helper to render spec row with clickable proof
  function renderSpecItem(field: string, label?: string) {
    if (!currentVehicle) return null
    const val = valueText(currentVehicle, field)
    const p = provenanceOf(currentVehicle, field)
    const hasProof = p.quote != null || p.source_url != null

    return (
      <div
        key={field}
        onClick={() => onOpenEvidence?.(currentVehicle, field)}
        className="flex items-center justify-between p-2.5 rounded-lg hover:bg-slate-100/80 cursor-pointer transition-colors border border-transparent hover:border-slate-200 group"
      >
        <div className="pr-2">
          <div className="font-semibold text-slate-800 text-xs">{label ?? fullLabel(field)}</div>
          <div className="text-[10px] text-slate-400 font-mono">{field}</div>
        </div>

        <div className="text-right shrink-0">
          <span className="opacity-0 group-hover:opacity-100 transition-opacity mr-1 align-middle">
            <EditButton label={`Edit ${label ?? fullLabel(field)}`} onClick={() => openValueEditor(currentVehicle, field)} />
          </span>
          <span className="font-bold text-xs text-slate-900 bg-white px-2 py-0.5 rounded border border-slate-200 group-hover:border-blue-400">
            {val}
          </span>
          {isManual(currentVehicle, field) && <ManualTag />}
          {hasProof && (
            <div className="text-[9px] text-blue-600 font-medium mt-0.5 flex items-center justify-end gap-0.5">
              <span>Proof</span>
              <ChevronRight className="w-2.5 h-2.5" />
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="h-full overflow-y-auto bg-slate-50 text-slate-800 p-4 sm:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-blue-600" />
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">Trim Spec Deep Dive & Architecture</h1>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Complete vehicle seat architecture breakdown with factory specs, motor articulation, and verified proof.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {currentVehicle && (
            <button
              onClick={() => openRowEditor(currentVehicle)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 shadow-2xs cursor-pointer"
            >
              ✎ Edit trim
            </button>
          )}
          <button
            onClick={() => openRowEditor(null, currentVehicle
              ? { maker: currentVehicle.maker, model: currentVehicle.model, my: currentVehicle.my, class: currentVehicle.class }
              : {}, rows[0] ? editableColumns(rows[0]) : [])}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-blue-600 hover:bg-blue-500 border border-blue-600 rounded-lg text-white shadow-2xs cursor-pointer"
          >
            + Add trim
          </button>
          {currentVehicle && (
            <SaveSlideButton
              onSave={async () => {
                saveSlide({
                  title: `${vehicleName(currentVehicle)} ${currentVehicle.trim} Seating Architecture`,
                  subtitle: `MSRP: ${currentVehicle.msrp ? `$${Number(currentVehicle.msrp).toLocaleString()}` : '—'} | Powertrain: ${String(currentVehicle.pt ?? '—')} | Segment: ${String(currentVehicle.class ?? '—')}`,
                  origin: 'Seat Insights',
                  table: {
                    headers: ['Module', 'Feature Specification', 'Equipped Value'],
                    rows: [
                      ['Driver Adjustment', 'Driver Power Slide', valueText(currentVehicle, 'dr_slide')],
                      ['Driver Adjustment', 'Driver Power Recline', valueText(currentVehicle, 'dr_recline')],
                      ['Driver Adjustment', 'Driver Height Adjustment', valueText(currentVehicle, 'dr_height')],
                      ['Driver Adjustment', 'Driver Power Lumbar', valueText(currentVehicle, 'dr_lumbar')],
                      ['Driver Premium', 'Memory Presets', valueText(currentVehicle, 'dr_memory')],
                      ['Driver Premium', 'Massage Function', valueText(currentVehicle, 'dr_massage')],
                      ['Passenger Seat', 'Passenger Slide', valueText(currentVehicle, 'as_slide')],
                      ['Passenger Seat', 'Passenger Recline', valueText(currentVehicle, 'as_recline')],
                      ['Passenger Seat', 'Passenger Height', valueText(currentVehicle, 'as_height')],
                      ['Thermal & Climate', 'Front Heated Seats', valueText(currentVehicle, 'fr_heat')],
                      ['Thermal & Climate', 'Front Ventilated Seats', valueText(currentVehicle, 'fr_avs')],
                      ['Thermal & Climate', 'Rear Heated Seats', valueText(currentVehicle, 'rr_heat')],
                      ['2nd Row Architecture', '2nd Row Recline', valueText(currentVehicle, 'mid_recline')],
                      ['2nd Row Architecture', '2nd Row Fold Flat', valueText(currentVehicle, 'mid_f_d')],
                    ],
                  },
                })
              }}
            />
          )}
          <button
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 shadow-2xs cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-slate-500" />
            <span>Print Spec Sheet</span>
          </button>
        </div>
      </div>

      {/* Vehicle Selector Toolbar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[10px] uppercase font-mono text-slate-500 mb-1 font-semibold">Filter Make</label>
            <select
              value={selectedMake}
              onChange={e => setSelectedMake(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs text-slate-900 font-medium focus:bg-white"
            >
              <option value="">All Makes ({makes.length})</option>
              {makes.map(m => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] uppercase font-mono text-slate-500 mb-1 font-semibold">Quick Model Search</label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                type="text"
                placeholder="Search CR-V, RAV4, Limited..."
                value={searchFilter}
                onChange={e => setSearchFilter(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-lg pl-8 pr-2 py-1.5 text-xs text-slate-900 focus:bg-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] uppercase font-mono text-slate-500 mb-1 font-semibold">
              Select Vehicle Trim ({filteredVehicles.length} matches)
            </label>
            <select
              value={selectedIdx}
              onChange={e => setSelectedIdx(Number(e.target.value))}
              className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-bold text-blue-900 focus:bg-white"
            >
              {filteredVehicles.map(v => (
                <option key={v.index} value={v.index}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {currentVehicle && (
        <div className="space-y-6">
          {/* Identity & Hero Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-blue-600 bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-200">
                  {currentVehicle.maker} {currentVehicle.my}
                </span>
                <h2 className="text-2xl font-black text-slate-900 mt-1.5">
                  {currentVehicle.model} <span className="font-medium text-slate-600">{currentVehicle.trim}</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Powertrain: <span className="font-semibold text-slate-800">{String(currentVehicle.pt ?? '—')}</span> ·
                  Class: <span className="font-semibold text-slate-800">{String(currentVehicle.class ?? 'Compact SUV')}</span>
                </p>
              </div>

              <div className="flex items-center gap-3">
                <div className="text-right bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <span className="text-[10px] uppercase font-mono text-slate-400 block font-semibold">Starting MSRP</span>
                  <span className="text-xl font-extrabold text-slate-900">
                    {currentVehicle.msrp ? `$${Number(currentVehicle.msrp).toLocaleString()}` : '—'}
                  </span>
                </div>

                <div className="text-right bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <span className="text-[10px] uppercase font-mono text-slate-400 block font-semibold">Total Seat Mass</span>
                  <span className="text-xl font-extrabold text-slate-900">
                    {currentVehicle.total_weight ? `${currentVehicle.total_weight} kg` : '—'}
                  </span>
                </div>
              </div>
            </div>

            {/* Quick Badge Summary */}
            <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-center gap-2 text-xs">
              <span className="bg-slate-100 text-slate-700 px-2.5 py-1 rounded-md font-medium">
                Trim Material: <strong>{String(currentVehicle.trim_matl ?? 'Leatherette')}</strong>
              </span>
              <span className="bg-slate-100 text-slate-700 px-2.5 py-1 rounded-md font-medium">
                Seating Capacity: <strong>{String(currentVehicle.positions ?? '5')} positions</strong>
              </span>
              <span className="bg-slate-100 text-slate-700 px-2.5 py-1 rounded-md font-medium">
                Driver Weight: <strong>{String(currentVehicle.dr_wt ?? '—')} kg</strong>
              </span>
              <span className="bg-slate-100 text-slate-700 px-2.5 py-1 rounded-md font-medium">
                Passenger Weight: <strong>{String(currentVehicle.as_wt ?? '—')} kg</strong>
              </span>
            </div>
          </div>

          {/* Architecture Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Driver Seat Architecture */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
              <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-slate-100">
                <Sliders className="w-4 h-4 text-blue-600" />
                <h3 className="font-bold text-sm text-slate-900">Driver Seat Articulation & Features</h3>
              </div>
              <div className="space-y-1">
                {renderSpecItem('dr_slide', 'Power Fore/Aft Slide')}
                {renderSpecItem('dr_recline', 'Power Seatback Recline')}
                {renderSpecItem('dr_height', 'Power Vertical Height')}
                {renderSpecItem('dr_tilt', 'Power Cushion Tilt')}
                {renderSpecItem('dr_lumbar', 'Power Lumbar Support')}
                {renderSpecItem('dr_cush_ext', 'Thigh Cushion Extension')}
                {renderSpecItem('dr_bolster_adj', 'Side Bolster Adjustment')}
                {renderSpecItem('dr_memory', 'Position Memory Presets')}
                {renderSpecItem('dr_massage', 'Driver Massage System')}
              </div>
            </div>

            {/* Front Passenger Seat Architecture */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
              <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-slate-100">
                <Layers className="w-4 h-4 text-emerald-600" />
                <h3 className="font-bold text-sm text-slate-900">Front Passenger Seat Architecture</h3>
              </div>
              <div className="space-y-1">
                {renderSpecItem('as_slide', 'Passenger Fore/Aft Slide')}
                {renderSpecItem('as_recline', 'Passenger Seatback Recline')}
                {renderSpecItem('as_height', 'Passenger Height Adjust')}
                {renderSpecItem('as_tilt', 'Passenger Cushion Tilt')}
                {renderSpecItem('as_lumbar', 'Passenger Power Lumbar')}
                {renderSpecItem('as_memory', 'Passenger Memory Presets')}
                {renderSpecItem('as_massage', 'Passenger Massage System')}
                {renderSpecItem('as_cush_ext', 'Thigh Cushion Extension')}
              </div>
            </div>

            {/* Thermal, Climate & Audio */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
              <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-slate-100">
                <Flame className="w-4 h-4 text-amber-500" />
                <h3 className="font-bold text-sm text-slate-900">Thermal Comfort & Acoustics</h3>
              </div>
              <div className="space-y-1">
                {renderSpecItem('fr_heat', 'Front Heated Seats')}
                {renderSpecItem('fr_avs', 'Front Ventilated / Cooled Seats')}
                {renderSpecItem('rr_heat', '2nd Row Heated Outboard')}
                {renderSpecItem('fr_hr_speaker', 'Headrest Integrated Audio')}
                {renderSpecItem('fr_haptics', 'Safety Haptic Vibration')}
                {renderSpecItem('fr_res', 'Rear Seat Entertainment')}
              </div>
            </div>

            {/* Second Row & Cargo Versatility */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
              <div className="flex items-center gap-2 pb-2.5 mb-3 border-b border-slate-100">
                <Zap className="w-4 h-4 text-purple-600" />
                <h3 className="font-bold text-sm text-slate-900">2nd Row & Rear Seat Versatility</h3>
              </div>
              <div className="space-y-1">
                {renderSpecItem('mid_arrangement', 'Seating Layout & Arrangement')}
                {renderSpecItem('mid_recline', '2nd Row Multi-Stage Recline')}
                {renderSpecItem('mid_slide', '2nd Row Fore/Aft Slide Mechanism')}
                {renderSpecItem('mid_f_d', '60/40 Split Fold-Flat Mechanism')}
                {renderSpecItem('mid_row_wt', '2nd Row Assembly Weight')}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

