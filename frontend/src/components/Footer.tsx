import { Link } from 'react-router-dom'
import { COMPANY, LEGAL, RESOURCES, SCANNING } from '../nav'
import { SITE } from '../site'
import { LogoMark } from './Logo'
import type { MenuItem } from './Dropdown'

const YEAR = new Date().getFullYear()

function Column({ title, items }: { title: string; items: MenuItem[] }) {
  return (
    <div>
      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">{title}</h3>
      <ul className="mt-4 space-y-2.5">
        {items.map((i) => (
          <li key={i.to}>
            {i.to.startsWith('/api/') ? (
              <a href={i.to} className="text-sm text-slate-600 transition-colors hover:text-teal-600 dark:text-slate-300 dark:hover:text-teal-300">
                {i.label}
              </a>
            ) : (
              <Link to={i.to} className="text-sm text-slate-600 transition-colors hover:text-teal-600 dark:text-slate-300 dark:hover:text-teal-300">
                {i.label}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function Footer() {
  return (
    <footer className="mt-24 print:hidden border-t border-slate-200/70 dark:border-slate-800/80">
      <div className="mx-auto max-w-6xl px-4 py-14">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-6">
          {/* Brand */}
          <div className="lg:col-span-2">
            <Link to="/" className="flex items-center gap-2.5">
              <LogoMark />
              <span className="text-lg font-bold tracking-tight">{SITE.name}</span>
            </Link>
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-slate-600 dark:text-slate-400">{SITE.tagline}</p>
            <a
              href={SITE.githubUrl}
              target="_blank"
              rel="noreferrer"
              aria-label="GitHub"
              className="mt-5 inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 ring-1 ring-slate-200 transition hover:text-teal-600 hover:ring-teal-300 dark:text-slate-400 dark:ring-slate-700 dark:hover:text-teal-300"
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
                <path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48l-.01-1.7c-2.78.6-3.37-1.34-3.37-1.34-.46-1.16-1.11-1.47-1.11-1.47-.9-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.9 1.52 2.34 1.08 2.91.83.09-.65.35-1.08.63-1.33-2.22-.25-4.56-1.11-4.56-4.94 0-1.09.39-1.98 1.03-2.68-.1-.26-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02a9.5 9.5 0 0 1 5 0c1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.39.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.68-4.57 4.93.36.31.68.92.68 1.85l-.01 2.75c0 .27.18.58.69.48A10 10 0 0 0 12 2z" />
              </svg>
            </a>
          </div>

          <Column title="Product" items={[...SCANNING, { to: '/pricing', label: 'Pricing' }]} />
          <Column title="Resources" items={[...RESOURCES, { to: '/api/docs', label: 'API reference' }]} />
          <Column title="Company" items={COMPANY} />
          <Column title="Legal" items={LEGAL} />
        </div>
      </div>

      <div className="border-t border-slate-200/70 dark:border-slate-800/80">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-5 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between dark:text-slate-400">
          <span>
            &copy; {YEAR} {SITE.company}. All rights reserved.
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="relative flex h-2 w-2">
              <span className="status-pulse absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            </span>
            All systems operational
          </span>
        </div>
      </div>
    </footer>
  )
}
