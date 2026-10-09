import { X, FileSearch } from 'lucide-react'
import { EvidenceCard } from '../../EvidencePanel'
import type { Row } from '../../features'

interface EvidenceSidebarProps {
  inspectedCell: { row: Row; field: string } | null
  onClearCell: () => void
  onClose: () => void
}

export default function EvidenceSidebar({
  inspectedCell,
  onClearCell,
  onClose,
}: EvidenceSidebarProps) {
  return (
    <div className="h-full flex flex-col text-xs bg-slate-950 text-slate-300">
      <div className="px-3 py-2 bg-slate-900 border-b border-slate-800 font-semibold text-slate-200 uppercase tracking-wider text-[11px] font-mono flex items-center justify-between">
        <span>Audit Citations</span>
        <button
          onClick={onClose}
          className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg cursor-pointer transition-colors"
          title="Close Side Bar (Ctrl+B)"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="p-3 flex-1 overflow-y-auto">
        {inspectedCell ? (
          <EvidenceCard
            row={inspectedCell.row}
            field={inspectedCell.field}
            onClose={onClearCell}
          />
        ) : (
          <div className="text-center py-12 text-slate-500">
            <FileSearch className="w-8 h-8 mx-auto mb-2 opacity-40 text-slate-400" />
            <p className="font-semibold text-slate-200">No Cell Selected</p>
            <p className="text-[11px] mt-1 leading-relaxed text-slate-400">
              Click any feature cell in the Data Matrix or Raw Data Explorer to inspect verified dealer source quotes.
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
