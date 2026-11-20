// A person's name wherever the app says who did something ("Emalena Brkic started a scrape"), written in that
// person's own color. With no name given it is the signed-in account.
import { useProfile } from './profile'

export default function UserName({ name, color, fallback = 'You', className = '' }: {
  /** Someone else's name and color, as saved with the thing they did; leave out for the signed-in account */
  name?: string
  color?: string
  fallback?: string
  className?: string
}) {
  const me = useProfile()
  const shown = name ?? me?.name
  const ink = name ? color : me?.color
  if (!shown) return <span className={className}>{fallback}</span>
  return <span className={`user-name font-semibold ${className}`} style={ink ? { color: ink } : undefined}>{shown}</span>
}
