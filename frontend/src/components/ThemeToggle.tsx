import { useId, useState, type MouseEvent } from 'react'
import { useTheme } from '../themeContext'

// Day/night toggle. One icon morphs between sun and moon (see "Theme toggle" in index.css):
// the rays retract, a shadow slides across the sun to make a crescent, and stars twinkle in.
export default function ThemeToggle() {
  const { theme, toggle } = useTheme()
  const [switching, setSwitching] = useState(false)
  const maskId = `moon-mask-${useId().replace(/[^a-zA-Z0-9-]/g, '')}`
  const dark = theme === 'dark'

  const onClick = (e: MouseEvent<HTMLButtonElement>) => {
    setSwitching(true)
    // The new theme spreads out from the middle of the button.
    const r = e.currentTarget.getBoundingClientRect()
    toggle({ x: r.left + r.width / 2, y: r.top + r.height / 2 })
  }

  return (
    <button
      type="button"
      onClick={onClick}
      onAnimationEnd={(e) => {
        if (e.animationName === 'tt-spin') setSwitching(false)
      }}
      data-theme={theme}
      className={`theme-toggle relative h-9 w-9 rounded-full ring-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-500 ${switching ? 'is-switching' : ''}`}
      aria-label={dark ? 'Switch to day mode' : 'Switch to night mode'}
      title={dark ? 'Day mode' : 'Night mode'}
    >
      <svg viewBox="0 0 24 24" className="tt-icon absolute inset-0 m-auto h-5 w-5" aria-hidden="true">
        <mask id={maskId}>
          <rect width="24" height="24" fill="white" />
          {/* This dark circle slides over the sun to cut out the crescent moon. */}
          <circle className="tt-shadow" cx="26" cy="7" r="7" fill="black" />
        </mask>
        <circle className="tt-core" cx="12" cy="12" r="5" fill="currentColor" mask={`url(#${maskId})`} />
        <g className="tt-rays" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M12 1.5v2M12 20.5v2M1.5 12h2M20.5 12h2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M4.6 19.4L6 18M18 6l1.4-1.4" />
        </g>
        <g className="tt-stars" fill="currentColor">
          <path className="tt-star tt-star-1" d="M19 2.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z" />
          <path className="tt-star tt-star-2" d="M21.5 8.5l.4.9.9.4-.9.4-.4.9-.4-.9-.9-.4.9-.4z" />
        </g>
      </svg>
    </button>
  )
}
