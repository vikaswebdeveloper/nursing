import { useState } from 'react'
import { Link } from 'react-router-dom'
import { SITE } from '../site'

// The logo icon on its own (used in the navbar and on the login card).
export function LogoMark({ size = 'md', onAnimationEnd }: { size?: 'md' | 'lg'; onAnimationEnd?: () => void }) {
  const box = size === 'lg' ? 'h-10 w-10 rounded-xl' : 'h-8 w-8 rounded-lg'
  const icon = size === 'lg' ? 'h-6 w-6' : 'h-5 w-5'
  return (
    <span
      className={`logo-mark inline-flex items-center justify-center bg-gradient-to-br from-teal-400 to-emerald-600 text-white shadow-[0_0_14px_-3px_rgba(13,148,136,0.8)] ${box}`}
      onAnimationEnd={onAnimationEnd}
    >
      <svg viewBox="0 0 24 24" className={icon} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 12.5h3.5l1.5-4 2.5 7.5 1.8-4.5 1.2 2H21" />
      </svg>
    </span>
  )
}

// Navbar logo: wiggles on hover, beats like a heartbeat on click (see .logo styles in index.css).
export default function Logo({ to = '/' }: { to?: string }) {
  const [beating, setBeating] = useState(false)

  return (
    <Link
      to={to}
      onClick={() => setBeating(true)}
      className={`logo flex items-center gap-2 rounded-md font-bold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-500 ${beating ? 'is-beating' : ''}`}
      aria-label={`${SITE.name} home`}
    >
      <LogoMark onAnimationEnd={() => setBeating(false)} />
      <span className="text-lg">{SITE.name}</span>
    </Link>
  )
}
