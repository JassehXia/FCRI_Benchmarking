import { Component, type ReactNode } from 'react'

/**
 * Keeps a crash inside one tab. Without it, an error while drawing any window unmounts the whole app and
 * the entire screen goes blank; with it, only that tab shows the message and the rest keeps working.
 */
export default class TabErrorBoundary extends Component<{ children: ReactNode; name: string }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error) {
    console.error(`${this.props.name} crashed:`, error)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div role="alert" className="h-full flex flex-col items-center justify-center gap-3 p-8 text-center bg-slate-950 text-slate-300">
        <p className="text-sm font-semibold text-slate-100">{this.props.name} ran into a problem and stopped.</p>
        <p className="text-xs text-slate-400 max-w-md">Your other tabs are fine. Reload this tab to try again.</p>
        <button type="button" onClick={() => this.setState({ error: null })} className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer">
          Reload tab
        </button>
      </div>
    )
  }
}
