import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router-dom'

export interface MenuItem {
  to: string
  label: string
  description?: string
}

export interface MenuGroup {
  title: string
  items: MenuItem[]
}

// Navbar dropdown: opens on click, closes on outside click, Escape, or navigation.
export default function Dropdown({
  label,
  items,
  groups = [],
  align = 'left',
  header,
  children,
}: {
  label: ReactNode
  items: MenuItem[]
  groups?: MenuGroup[] // more items under small headings (e.g. "Admin" in the account menu)
  align?: 'left' | 'right'
  header?: ReactNode // content at the top (e.g. who is signed in)
  children?: ReactNode // extra content at the bottom (e.g. a Log out button)
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const closeTimer = useRef<number | undefined>(undefined)
  const menuId = useId()
  const location = useLocation()
  const hoverable = typeof window !== 'undefined' && window.matchMedia('(hover: hover)').matches

  // Open on hover (pointer devices); a short close delay lets the cursor travel into the menu.
  const openNow = () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current)
    setOpen(true)
  }
  const closeSoon = () => {
    closeTimer.current = window.setTimeout(() => setOpen(false), 140)
  }
  useEffect(() => () => window.clearTimeout(closeTimer.current), [])
  const all = [...items, ...groups.flatMap((g) => g.items)]
  const active = all.some((i) => location.pathname === i.to || location.pathname.startsWith(i.to + '/'))

  const [lastPath, setLastPath] = useState(location.pathname)
  if (lastPath !== location.pathname) {
    setLastPath(location.pathname)
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div
      className="relative"
      ref={ref}
      onMouseEnter={hoverable ? openNow : undefined}
      onMouseLeave={hoverable ? closeSoon : undefined}
    >
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={menuId}
        className={`flex items-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
          active
            ? 'text-teal-700 dark:text-teal-300'
            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
        }`}
      >
        {label}
        <svg viewBox="0 0 20 20" className={`h-4 w-4 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} fill="currentColor" aria-hidden="true">
          <path d="M5.2 7.2a.75.75 0 0 1 1.06 0L10 10.94l3.74-3.74a.75.75 0 1 1 1.06 1.06l-4.27 4.27a.75.75 0 0 1-1.06 0L5.2 8.26a.75.75 0 0 1 0-1.06z" />
        </svg>
      </button>
      {open && (
        <div
          id={menuId}
          className={`menu-enter absolute z-50 mt-2 w-64 rounded-lg bg-white p-1.5 shadow-lg ring-1 ring-slate-300 dark:bg-slate-900 dark:ring-slate-600 ${align === 'right' ? 'right-0' : 'left-0'}`}
        >
          {header}
          {[{ title: '', items }, ...groups].filter((g) => g.items.length > 0).map((group, i) => (
            <div key={group.title}>
              {group.title && (
                <div className={`px-3 pt-2 pb-1 text-[11px] ${i > 0 ? 'mt-1 border-t border-slate-200 dark:border-slate-700' : ''} font-semibold tracking-wide text-slate-400 uppercase dark:text-slate-500`}>
                  {group.title}
                </div>
              )}
              {group.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end
                  className={({ isActive }) =>
                    `block rounded-md px-3 py-2 text-sm transition-colors ${
                      isActive
                        ? 'bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`
                  }
                >
                  <div className="font-medium">{item.label}</div>
                  {item.description && <div className="text-xs text-slate-500 dark:text-slate-400">{item.description}</div>}
                </NavLink>
              ))}
            </div>
          ))}
          {children}
        </div>
      )}
    </div>
  )
}
