import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import Reveal from './Reveal'

// Readable long-form text (docs and policies) in light and dark mode.
export function Prose({ title, intro, updated, children }: { title: string; intro?: ReactNode; updated?: string; children: ReactNode }) {
  return (
    <article className="relative mx-auto max-w-3xl">
      {/* subtle depth matching the rest of the site - a dot grid that fades out behind the heading */}
      <div aria-hidden className="dot-grid pointer-events-none absolute inset-x-0 -top-16 -z-10 h-56" />
      <Reveal>
        <h1 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">{title}</h1>
        {updated && <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Last updated: {updated}</p>}
        {intro && <p className="mt-4 text-lg text-slate-600 text-pretty dark:text-slate-300">{intro}</p>}
      </Reveal>
      <Reveal delay={120}>
        <div className="mt-8 space-y-6 leading-7 text-slate-700 dark:text-slate-300 [&_a]:text-teal-600 [&_a]:underline dark:[&_a]:text-teal-300 [&_code]:rounded [&_code]:bg-slate-100 [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-sm dark:[&_code]:bg-slate-800 [&_h2]:mt-10 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-slate-900 dark:[&_h2]:text-white [&_h3]:font-semibold [&_h3]:text-slate-900 dark:[&_h3]:text-white [&_li]:ml-5 [&_ol]:list-decimal [&_ol]:space-y-2 [&_ul]:list-disc [&_ul]:space-y-2">
          {children}
        </div>
      </Reveal>
    </article>
  )
}

export function Callout({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-md bg-teal-50 px-4 py-3 text-sm text-teal-900 ring-1 ring-teal-200 dark:bg-teal-500/10 dark:text-teal-200 dark:ring-teal-500/30">
      {children}
    </div>
  )
}

export function NextLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1 font-medium">
      {children} →
    </Link>
  )
}

// A call-to-action button that renders as a link. The trailing "!" is Tailwind v4's important
// modifier - it beats Prose's "[&_a]:underline / text-teal-600" so the button never shows an underline.
export function ButtonLink({ to, children, variant = 'primary' }: { to: string; children: ReactNode; variant?: 'primary' | 'secondary' }) {
  const base = 'inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold no-underline! transition active:scale-[0.98]'
  const look =
    variant === 'primary'
      ? 'bg-gradient-to-br from-teal-500 to-emerald-600 text-white! shadow-[0_6px_22px_-6px_rgba(13,148,136,0.75)] hover:shadow-[0_10px_28px_-6px_rgba(13,148,136,0.9)]'
      : 'bg-white/70 text-slate-700! ring-1 ring-slate-300 hover:bg-white hover:ring-slate-400 dark:bg-slate-900/70 dark:text-slate-200! dark:ring-slate-600 dark:hover:bg-slate-800'
  return (
    <Link to={to} className={`${base} ${look}`}>
      {children}
    </Link>
  )
}
