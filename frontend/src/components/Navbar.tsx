// Two navbars:
// - Home page navbar (the public site pages: home, docs, FAQ, about, contact, legal; and visitors everywhere):
//   Help, Legal, and Log in; signed-in people also get a Dashboard link and account menu.
// - App navbar (signed in, on the app's pages: dashboard, monitoring, scans…): the appLinks for the
//   role (Dashboard, Monitoring and more) plus the account menu (no Help menu).
// The logo always goes to the home page.
import { useEffect, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import type { User } from '../api'
import { useAuth } from '../authContext'
import { ACCOUNT, ADMIN, appLinks, LEGAL, PUBLIC_LINKS, RESOURCES } from '../nav'
import Dropdown, { type MenuItem } from './Dropdown'
import Logo from './Logo'
import ThemeToggle from './ThemeToggle'

/** The public site's pages: they keep the home page navbar even when signed in. */
const SITE_PAGES = ['/docs', '/faq', '/about', '/contact', '/pricing', '/legal', '/login']
function isSitePage(path: string) {
  return path === '/' || SITE_PAGES.some((p) => path === p || path.startsWith(`${p}/`))
}

function TopLink({ to, children }: { to: string; children: string }) {
  return (
    <NavLink
      to={to}
      end={to === '/' || to === '/docs'}
      className={({ isActive }) =>
        `rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
          isActive
            ? 'bg-teal-50 text-teal-700 ring-1 ring-teal-200/70 dark:bg-teal-500/15 dark:text-teal-300 dark:ring-teal-500/25'
            : 'navlink text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
        }`
      }
    >
      {children}
    </NavLink>
  )
}

function MobileGroup({ title, items }: { title: string; items: MenuItem[] }) {
  return (
    <div>
      <div className="px-3 pt-3 pb-1 text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">{title}</div>
      {items.map((i) => (
        <NavLink
          key={i.to + i.label}
          to={i.to}
          end
          className={({ isActive }) =>
            `block rounded-md px-3 py-2 text-sm ${isActive ? 'bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'}`
          }
        >
          {i.label}
        </NavLink>
      ))}
    </div>
  )
}

function MenuButton({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className="rounded-md p-2 text-slate-600 hover:bg-slate-100 md:hidden dark:text-slate-300 dark:hover:bg-slate-800"
      onClick={onClick}
      aria-expanded={open}
      aria-label="Menu"
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
      </svg>
    </button>
  )
}

function AccountMenu({ user, isAdmin, logoutButton }: { user: User; isAdmin: boolean; logoutButton: React.ReactNode }) {
  const label = (
    <span className="flex items-center gap-2">
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-teal-100 text-xs font-semibold text-teal-700 dark:bg-teal-500/20 dark:text-teal-300">
        {(user.full_name || user.email || '?').charAt(0).toUpperCase()}
      </span>
      <span className="hidden max-w-40 truncate lg:inline">{user.full_name || user.email}</span>
    </span>
  )
  return (
    <Dropdown
      label={label}
      items={isAdmin ? [] : ACCOUNT}
      groups={isAdmin ? [{ title: 'Admin', items: [...ACCOUNT, ...ADMIN] }] : []}
      align="right"
      header={
        <div className="mb-1 flex items-center gap-2 border-b border-slate-200 px-3 pt-1.5 pb-2.5 dark:border-slate-700">
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800 dark:text-slate-100" title={user.email}>
            {user.email}
          </span>
          <span
            className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold ${
              isAdmin
                ? 'bg-teal-100 text-teal-700 dark:bg-teal-500/20 dark:text-teal-300'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {isAdmin ? 'Admin' : 'User'}
          </span>
        </div>
      }
    >
      {logoutButton}
    </Dropdown>
  )
}

export default function Navbar() {
  const { user, logout } = useAuth()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const location = useLocation()

  // Scroll-aware: the floating bar compacts and lifts slightly once the page scrolls.
  useEffect(() => {
    let raf = 0
    const onScroll = () => {
      cancelAnimationFrame(raf)
      // Hysteresis: compact past 48px, expand again only near the top, so it never flickers at the threshold.
      raf = requestAnimationFrame(() => setScrolled((was) => (was ? window.scrollY > 6 : window.scrollY > 48)))
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    onScroll()
    return () => {
      window.removeEventListener('scroll', onScroll)
      cancelAnimationFrame(raf)
    }
  }, [])
  const [lastPath, setLastPath] = useState(location.pathname)
  if (lastPath !== location.pathname) {
    setLastPath(location.pathname)
    setMobileOpen(false)
  }

  const isAdmin = user?.role === 'admin'
  const appMode = !!user && !isSitePage(location.pathname)
  const navMode = !user ? 'guest' : appMode ? 'app' : 'site'
  const links = appMode
    ? appLinks(isAdmin)
    : [...(user ? [{ to: '/dashboard', label: 'Dashboard' }] : []), ...PUBLIC_LINKS]

  const logoutButton = (
    <button
      type="button"
      onClick={logout}
      className="mt-1 block w-full rounded-md border-t border-slate-200 px-3 py-2 text-left text-sm text-red-600 hover:bg-red-50 dark:border-slate-700 dark:text-red-400 dark:hover:bg-red-500/10"
    >
      Log out
    </button>
  )

  return (
    <header className={`sticky top-0 z-40 h-[4.75rem] px-4 print:hidden transition-[padding] duration-300 ${scrolled ? 'pt-1.5' : 'pt-4'}`}>
      {/* Floating bar: detached from the top edge, rounded, glassy, with a soft shadow.
          On scroll it shrinks - narrower, tighter padding, a lifted shadow. */}
      <div
        className={`nav-float mx-auto rounded-2xl border backdrop-blur-xl transition-all duration-300 ${
          scrolled
            ? 'max-w-4xl border-slate-200/80 bg-white/85 shadow-[0_16px_44px_-16px_rgba(15,23,42,0.45)] supports-[backdrop-filter]:bg-white/75 dark:border-slate-800 dark:bg-slate-950/85 dark:shadow-[0_16px_44px_-16px_rgba(0,0,0,0.8)] dark:supports-[backdrop-filter]:bg-slate-950/75'
            : 'max-w-6xl border-slate-200/70 bg-white/70 shadow-[0_10px_34px_-14px_rgba(15,23,42,0.3)] supports-[backdrop-filter]:bg-white/60 dark:border-slate-800/80 dark:bg-slate-950/70 dark:shadow-[0_10px_34px_-14px_rgba(0,0,0,0.65)]'
        }`}
      >
        {/* Three columns: logo (left) · main links (centre) · actions (right). */}
        <div className={`grid grid-cols-[auto_1fr_auto] items-center gap-2 transition-all duration-300 ${scrolled ? 'px-2.5 py-1' : 'px-3 py-2.5'}`}>
          <Logo to="/" />

          {/* desktop - centre column */}
          {/* A new key when the navbar switches (visitor / home page / app) replays the swap animation. */}
          <nav key={navMode} className="nav-swap hidden items-center justify-center gap-1 md:flex" aria-label="Main">
          {links.map((l) => (
            <TopLink key={l.to + l.label} to={l.to}>
              {l.label}
            </TopLink>
          ))}
          {!appMode && <Dropdown label="Help" items={RESOURCES} />}
          {!appMode && <Dropdown label="Legal" items={LEGAL} />}
        </nav>

          <div key={`${navMode}-right`} className="nav-swap flex items-center justify-self-end gap-2">
            <ThemeToggle />
            <div className="hidden md:block">
              {user ? (
                <AccountMenu user={user} isAdmin={isAdmin} logoutButton={logoutButton} />
              ) : (
                location.pathname !== '/login' && (
                  <Link to="/login" className="rounded-lg bg-gradient-to-br from-teal-500 to-emerald-600 px-3.5 py-1.5 text-sm font-semibold text-white shadow-[0_4px_16px_-4px_rgba(13,148,136,0.6)] transition hover:from-teal-400 hover:to-emerald-500 hover:shadow-[0_6px_22px_-4px_rgba(13,148,136,0.8)] active:scale-[0.98]">
                    Log in
                  </Link>
                )
              )}
            </div>
            <MenuButton open={mobileOpen} onClick={() => setMobileOpen(!mobileOpen)} />
          </div>
        </div>

        {mobileOpen && (
          <nav className="menu-enter max-h-[75vh] overflow-y-auto border-t border-slate-200/70 px-2 pb-3 md:hidden dark:border-slate-800/80" aria-label="Mobile">
          {user ? (
            <>
              <div className="flex items-center gap-2 px-3 pt-3 text-sm">
                <span className="min-w-0 flex-1 truncate font-medium">{user.email}</span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold dark:bg-slate-800">{isAdmin ? 'Admin' : 'User'}</span>
              </div>
              <MobileGroup title={appMode ? 'App' : 'Nursing'} items={links} />
              {isAdmin ? <MobileGroup title="Admin" items={[...ACCOUNT, ...ADMIN]} /> : <MobileGroup title="Account" items={ACCOUNT} />}
              {!appMode && <MobileGroup title="Help" items={RESOURCES} />}
              {!appMode && <MobileGroup title="Legal" items={LEGAL} />}
              {logoutButton}
            </>
          ) : (
            <>
              <MobileGroup title="Nursing" items={links} />
              <MobileGroup title="Help" items={RESOURCES} />
              <MobileGroup title="Legal" items={LEGAL} />
              <MobileGroup title="Account" items={[{ to: '/login', label: 'Log in' }]} />
            </>
          )}
        </nav>
        )}
      </div>
    </header>
  )
}
