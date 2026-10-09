import { Globe, X } from 'lucide-react'

interface IngestModalProps {
  isOpen: boolean
  onClose: () => void
}

export default function IngestModal({ isOpen, onClose }: IngestModalProps) {
  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-2xs p-4">
      <div className="bg-slate-950 text-slate-300 rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-800">
        <div className="flex items-center justify-between pb-3.5 border-b border-slate-800 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 bg-blue-600/20 text-blue-400 rounded-lg border border-blue-500/30">
              <Globe className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-base text-white">Ingest Model Data from Webpage</h3>
              <p className="text-xs text-slate-400">Extract seat specifications directly from an OEM URL</p>
            </div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white cursor-pointer p-1 rounded-lg hover:bg-slate-900 transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={e => {
            e.preventDefault()
            onClose()
            alert('Ingestion task queued for background agent processing.')
          }}
          className="space-y-3.5 text-xs"
        >
          <div>
            <label className="block text-[11px] font-semibold text-slate-300 mb-1">
              Webpage / Brochure URL *
            </label>
            <input
              required
              type="url"
              className="w-full bg-slate-900 border border-slate-800 text-white rounded-lg p-2.5 text-xs focus:border-blue-500 focus:outline-none font-mono"
              placeholder="https://www.toyota.com/rav4/features/interior"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Target Model & Year *
              </label>
              <input
                required
                className="w-full bg-slate-900 border border-slate-800 text-white rounded-lg p-2 text-xs focus:border-blue-500 focus:outline-none"
                placeholder="e.g. 2026 Toyota RAV4"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Specific Trims
              </label>
              <input
                className="w-full bg-slate-900 border border-slate-800 text-white rounded-lg p-2 text-xs focus:border-blue-500 focus:outline-none"
                placeholder="e.g. XLE, Limited"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3.5 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-900 cursor-pointer transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg cursor-pointer transition-colors shadow-2xs"
            >
              Queue Extraction
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

