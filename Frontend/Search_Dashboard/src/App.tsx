import { useEffect, useRef, useState, type ReactNode } from 'react'
import VSCodeWorkspace from './VSCodeWorkspace'
import SignInScreen from './SignInScreen'
import { HOME_SCREEN, useProfile } from './profile'

// Opening the app starts at the home screen; the workspace opens once an account is picked or added, fading in when
// it follows the home screen (a reload while signed in shows it straight away).
export default function App() {
  const profile = useProfile()
  const cameFromHome = useRef(!profile)
  // The home screen shown over the running app (Honda logo, Switch account)
  const [homeOver, setHomeOver] = useState(false)
  useEffect(() => {
    const show = () => setHomeOver(true)
    window.addEventListener(HOME_SCREEN, show)
    return () => window.removeEventListener(HOME_SCREEN, show)
  }, [])
  // Signed out (the account removed): the full start screen takes over, not the one over the app
  useEffect(() => { if (!profile) setHomeOver(false) }, [profile])
  if (!profile) cameFromHome.current = true
  if (!profile) return <SignInScreen />
  return <>
    {cameFromHome.current ? <AppEnter><VSCodeWorkspace /></AppEnter> : <VSCodeWorkspace />}
    {homeOver && <SignInScreen overApp onEnter={() => setHomeOver(false)} />}
  </>
}

/** The app fading in after the start screen. Its fade waits (hidden) until the app has finished drawing for the first
 * time, then plays in one smooth go; started straight away, that first draw stalled the fade partway. */
function AppEnter({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o: { timeout: number }) => number }).requestIdleCallback
    const frame = requestAnimationFrame(() => (idle ? idle(() => setReady(true), { timeout: 250 }) : window.setTimeout(() => setReady(true), 120)))
    return () => cancelAnimationFrame(frame)
  }, [])
  return <div className={`app-enter h-full${ready ? ' is-ready' : ''}`}>{children}</div>
}
