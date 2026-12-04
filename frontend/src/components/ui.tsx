// Small shared UI pieces (light + dark).
import { useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { Link } from 'react-router-dom'
import type { Kind, ScanStatus, Severity, SubmissionStatus } from '../api'

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost'

const variants: Record<Variant, string> = {
  primary:
    'btn-liquid bg-gradient-to-br from-teal-500 to-emerald-600 text-white shadow-[0_4px_16px_-4px_rgba(13,148,136,0.6)] hover:shadow-[0_6px_22px_-4px_rgba(13,148,136,0.8)] active:scale-[0.98] disabled:from-teal-300 disabled:to-teal-300 disabled:shadow-none dark:disabled:from-teal-900 dark:disabled:to-teal-900 dark:disabled:text-teal-400',
  secondary:
    'bg-white text-slate-700 ring-1 ring-slate-400 shadow-sm hover:bg-slate-50 hover:shadow-[0_2px_14px_-4px_rgba(13,148,136,0.45)] hover:ring-teal-400 disabled:text-slate-400 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-600 dark:hover:bg-slate-800 dark:hover:ring-teal-500/60',
  danger:
    'bg-red-50 text-red-600 ring-1 ring-red-200 shadow-sm hover:bg-red-100 hover:shadow-[0_2px_14px_-4px_rgba(239,68,68,0.5)] disabled:text-red-300 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-500/30 dark:hover:bg-red-500/20',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:shadow-[0_2px_12px_-4px_rgba(13,148,136,0.35)] dark:text-slate-300 dark:hover:bg-slate-800',
}

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-semibold transition duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-500 disabled:cursor-not-allowed ${variants[variant]} ${className}`}
      {...props}
    />
  )
}

// A glowing "back" link used at the top of detail pages (scan, report…).
export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="group inline-flex w-fit items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-sm font-semibold text-teal-600 ring-1 ring-teal-200 shadow-[0_0_16px_-4px_rgba(13,148,136,0.55)] transition hover:bg-teal-50 hover:ring-teal-300 hover:shadow-[0_0_22px_-3px_rgba(13,148,136,0.8)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-500 dark:bg-slate-900 dark:text-teal-300 dark:ring-teal-500/40 dark:shadow-[0_0_18px_-4px_rgba(13,148,136,0.6)] dark:hover:bg-slate-800 dark:hover:ring-teal-500/60 dark:hover:shadow-[0_0_26px_-2px_rgba(13,148,136,0.85)]"
    >
      <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 transition-transform group-hover:-translate-x-0.5">
        <path d="M15 18l-6-6 6-6" />
      </svg>
      {children}
    </Link>
  )
}

// A shimmering placeholder block. Compose these into page-shaped skeletons below.
export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded bg-slate-200 dark:bg-slate-800 ${className}`} aria-hidden />
}

// A list of card-shaped placeholders, used while a list page loads (repos, scans…).
export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <ul className="space-y-3" aria-busy="true" aria-label="Loading…">
      {Array.from({ length: rows }).map((_, i) => (
        <li key={i} className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80 lg:flex-row lg:items-center dark:bg-slate-900 dark:ring-slate-700">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center gap-2">
              <Skeleton className="h-5 w-16" />
              <Skeleton className="h-4 w-1/2" />
            </div>
            <div className="flex gap-1.5">
              <Skeleton className="h-4 w-14" />
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-4 w-16" />
            </div>
            <Skeleton className="h-3 w-3/4" />
          </div>
          <div className="flex shrink-0 items-center gap-2 lg:flex-col lg:items-end">
            <Skeleton className="h-6 w-20" />
            <Skeleton className="h-8 w-16" />
          </div>
        </li>
      ))}
    </ul>
  )
}

// A single detail-card placeholder (scan / report pages).
export function CardSkeleton() {
  return (
    <div className="space-y-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80 dark:bg-slate-900 dark:ring-slate-700" aria-busy="true" aria-label="Loading…">
      <div className="flex items-center gap-2.5">
        <Skeleton className="h-6 w-20" />
        <Skeleton className="h-6 w-2/3" />
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Skeleton className="h-5 w-16" />
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-5 w-20" />
      </div>
      <Skeleton className="h-3 w-full" />
      <Skeleton className="h-3 w-5/6" />
      <Skeleton className="h-3 w-4/6" />
    </div>
  )
}

// A generic page-shaped placeholder: a heading line, then a card and a short list. Used as the
// route-level fallback while a lazy page's code is still loading, instead of a bare "Loading…".
export function PageSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading…">
      <div className="space-y-2">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-2/3" />
      </div>
      <CardSkeleton />
      <ListSkeleton rows={2} />
    </div>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-2xl bg-white/95 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-12px_rgba(15,23,42,0.12)] ring-1 ring-slate-200/80 backdrop-blur-sm dark:bg-slate-900/80 dark:shadow-none dark:ring-slate-700/70 ${className}`}>
      {children}
    </div>
  )
}

export function PageHeader({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {children && <p className="text-sm text-slate-500 dark:text-slate-400">{children}</p>}
      </div>
      {actions}
    </div>
  )
}

export function Label({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <span className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
      {children}
      {hint && <span className="ml-1 font-normal text-slate-400 dark:text-slate-500">{hint}</span>}
    </span>
  )
}

const inputClass =
  'block w-full rounded-lg border-0 bg-white px-3 py-2 text-sm ring-1 ring-slate-300 shadow-sm transition placeholder:text-slate-400 hover:ring-slate-400 focus:ring-2 focus:ring-teal-500 focus:outline-none dark:bg-slate-950 dark:ring-slate-600 dark:placeholder:text-slate-500'

export function Input({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`${inputClass} ${className}`} {...props} />
}

// Password field with an eye button to show/hide what's typed.
// The eye blinks when clicked, and a slash draws across it while the password is shown;
// the revealed text fades in (animations in index.css, under "Password eye").
export function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [visible, setVisible] = useState(false)
  const [animating, setAnimating] = useState(false)
  const label = visible ? 'Hide password' : 'Show password'
  return (
    <div className="relative">
      <input
        {...props}
        type={visible ? 'text' : 'password'}
        className={`${inputClass} pr-10 ${animating ? 'pw-reveal' : ''}`}
      />
      <button
        type="button"
        onClick={() => {
          setVisible((v) => !v)
          setAnimating(true)
        }}
        onAnimationEnd={() => setAnimating(false)}
        aria-label={label}
        aria-pressed={visible}
        title={label}
        className={`pw-eye absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-slate-400 transition-colors hover:text-teal-600 focus-visible:outline-2 focus-visible:outline-teal-500 dark:text-slate-500 dark:hover:text-teal-300 ${animating ? 'is-blinking' : ''}`}
      >
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <g className="pw-eye-shape">
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
            <circle className="pw-pupil" cx="12" cy="12" r="3" />
          </g>
          {/* slash: drawn in when the password is visible, retracted when hidden */}
          <path className="pw-slash" d="M3.5 3.5l17 17" />
        </svg>
      </button>
    </div>
  )
}

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={inputClass} rows={3} {...props} />
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={inputClass} {...props} />
}

export function ErrorBox({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/30">
      {message}
    </div>
  )
}

export function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800 ring-1 ring-green-200 dark:bg-green-500/10 dark:text-green-300 dark:ring-green-500/30">
      {children}
    </div>
  )
}

export function Spinner() {
  return <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-r-transparent" />
}

const severityStyles: Record<Severity, string> = {
  critical: 'bg-red-600 text-white shadow-[0_0_12px_-1px_rgba(239,68,68,0.75)]',
  high: 'bg-orange-100 text-orange-800 shadow-[0_0_10px_-2px_rgba(249,115,22,0.6)] dark:bg-orange-500/20 dark:text-orange-300',
  medium: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
  low: 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300',
  info: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  return <span className={`rounded px-1.5 py-0.5 text-xs font-semibold uppercase ${severityStyles[severity]}`}>{severity}</span>
}

export function KindBadge({ kind }: { kind: Kind }) {
  return kind === 'security' ? (
    <span className="rounded bg-purple-100 px-1.5 py-0.5 text-xs font-medium text-purple-800 dark:bg-purple-500/20 dark:text-purple-300">
      Security
    </span>
  ) : (
    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-700 dark:text-slate-200">Bug</span>
  )
}

const statusStyles: Record<ScanStatus, string> = {
  queued: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
  running: 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300',
  completed: 'bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-300',
  failed: 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300',
}

export function StatusBadge({ status }: { status: ScanStatus }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium ${statusStyles[status]}`}>
      {(status === 'running' || status === 'queued') && <Spinner />}
      {status}
    </span>
  )
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <div className="px-4 py-10 text-center text-sm text-slate-500 dark:text-slate-400">{children}</div>
}

const prStyles: Record<SubmissionStatus, [string, string]> = {
  open: ['PR open', 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300'],
  merged: ['Merged ✓', 'bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-300'],
  closed: ['Closed ✕', 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300'],
}

export function PrStatusBadge({ status }: { status: SubmissionStatus }) {
  const [label, style] = prStyles[status]
  return <span className={`rounded px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ${style}`}>{label}</span>
}
