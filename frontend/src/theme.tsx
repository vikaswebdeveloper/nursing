import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { ThemeContext, type Theme } from './themeContext'

const KEY = 'nursing_theme'
const REVEAL_MS = 600

function initialTheme(): Theme {
  // index.html already applied the class before React loaded; read it back.
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(initialTheme)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
  }, [theme])

  // Light is the default (a clean, modern health-monitor look). theme.js applied it before paint; nothing to follow.

  const toggle = useCallback((origin?: { x: number; y: number }) => {
    const root = document.documentElement
    const next: Theme = root.classList.contains('dark') ? 'light' : 'dark'
    try {
      localStorage.setItem(KEY, next)
    } catch {
      /* storage unavailable: theme lasts for this visit */
    }
    const apply = () => {
      flushSync(() => setTheme(next))
      root.classList.toggle('dark', next === 'dark')
    }

    if (prefersReducedMotion()) {
      apply()
      return
    }

    // Circular reveal from the toggle button, where the browser supports View Transitions.
    if (typeof document.startViewTransition === 'function' && origin) {
      const radius = Math.hypot(
        Math.max(origin.x, window.innerWidth - origin.x),
        Math.max(origin.y, window.innerHeight - origin.y),
      )
      const transition = document.startViewTransition(apply)
      transition.ready
        .then(() => {
          root.animate(
            { clipPath: [`circle(0px at ${origin.x}px ${origin.y}px)`, `circle(${radius}px at ${origin.x}px ${origin.y}px)`] },
            { duration: REVEAL_MS, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', pseudoElement: '::view-transition-new(root)' },
          )
        })
        .catch(() => {
          /* transition skipped: theme is still applied */
        })
      return
    }

    // Fallback: fade all colours smoothly for a moment.
    root.classList.add('theme-fade')
    apply()
    window.setTimeout(() => root.classList.remove('theme-fade'), 450)
  }, [])

  return <ThemeContext.Provider value={{ theme, toggle }}>{children}</ThemeContext.Provider>
}
