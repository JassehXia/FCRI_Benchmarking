// One "Save to slides" button for a whole page: each graph on the page registers itself, and the button saves
// whichever registered graph takes up the most of the screen when it is clicked.
import { createContext, useContext, useEffect, useMemo, useRef, type RefObject } from 'react'

type Target = { el: RefObject<HTMLElement | null>; save: () => Promise<void> | void }
export type SlideTargets = {
  register: (target: Target) => () => void
  /** Saves the graph most visible below `topEdge` (the bottom of the sticky heading, in viewport pixels). */
  saveFocused: (topEdge: number) => Promise<void>
}

export const SlideTargetsContext = createContext<SlideTargets | null>(null)

export function useSlideTargetsRoot(): SlideTargets {
  const targets = useRef(new Set<Target>())
  return useMemo(() => ({
    register: target => { targets.current.add(target); return () => { targets.current.delete(target) } },
    saveFocused: async topEdge => {
      let best: Target | null = null, bestVisible = 0
      for (const target of targets.current) {
        const rect = target.el.current?.getBoundingClientRect()
        if (!rect) continue
        const visible = Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, topEdge)
        if (visible > bestVisible) { best = target; bestVisible = visible }
      }
      if (!best) throw new Error('Scroll to a graph first, then save it.')
      await best.save()
    },
  }), [])
}

/** Registers a graph (its element and how to save it) with the page's Save to slides button. */
export function useSlideTarget(el: RefObject<HTMLElement | null>, save?: () => Promise<void> | void) {
  const targets = useContext(SlideTargetsContext)
  const latest = useRef(save)
  latest.current = save
  const enabled = Boolean(save)
  useEffect(() => {
    if (!targets || !enabled) return
    return targets.register({ el, save: () => latest.current?.() })
  }, [targets, el, enabled])
}
