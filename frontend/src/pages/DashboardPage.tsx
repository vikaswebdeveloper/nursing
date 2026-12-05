import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, type MaintenanceTarget } from '../api'
import { useAuth } from '../authContext'
import { EmptyState, ErrorBox, PageHeader, Skeleton } from '../components/ui'
import { Counter } from '../components/motion'
import Reveal from '../components/Reveal'
import { formatDate } from '../format'
import { useLive } from '../live'

const STATUS: Record<string, { label: string; cls: string; dot: string }> = {
  ok: { label: 'Healthy', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/25', dot: 'bg-emerald-500' },
  recovered: { label: 'Recovered', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/25', dot: 'bg-emerald-500' },
  down: { label: 'Down', cls: 'bg-red-50 text-red-700 ring-red-200 dark:bg-red-500/15 dark:text-red-300 dark:ring-red-500/25', dot: 'bg-red-500' },
  fixing: { label: 'Auto-fixing', cls: 'bg-teal-50 text-teal-700 ring-teal-200 dark:bg-teal-500/15 dark:text-teal-300 dark:ring-teal-500/25', dot: 'bg-teal-500' },
  fixed: { label: 'Fix pushed', cls: 'bg-teal-50 text-teal-700 ring-teal-200 dark:bg-teal-500/15 dark:text-teal-300 dark:ring-teal-500/25', dot: 'bg-teal-500' },
  error: { label: 'Error', cls: 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/25', dot: 'bg-amber-500' },
  pending: { label: 'Not checked yet', cls: 'bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700', dot: 'bg-slate-400' },
}

const ONLINE = new Set(['ok', 'recovered'])
const ATTENTION = new Set(['down', 'fixing', 'fixed', 'error'])
// What kind of attention each status means, shown next to the site's name.
const ATTENTION_TYPE: Record<string, { label: string; hint: string }> = {
  down: { label: 'Site is down', hint: 'Nursing is checking what went wrong.' },
  fixing: { label: 'Auto-fix in progress', hint: 'Nursing is working on it. You will be emailed at each step.' },
  fixed: { label: 'Fix pushed', hint: 'Waiting for the site to come back.' },
  error: { label: 'Needs you', hint: 'Nursing could not fix this by itself. Open Monitoring to see why.' },
}

function StatusPill({ status }: { status: string }) {
  const s = STATUS[status] ?? STATUS.pending
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${s.cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot} ${status === 'down' || status === 'fixing' ? 'status-pulse' : ''}`} />
      {s.label}
    </span>
  )
}

function Metric({ label, value, suffix = '', accent }: { label: string; value: number | null; suffix?: string; accent?: boolean }) {
  return (
    <div className="bg-white px-5 py-4 transition-colors hover:bg-slate-50/50 dark:bg-slate-900 dark:hover:bg-slate-800/40">
      <div className="text-sm font-medium text-slate-500 dark:text-slate-400">{label}</div>
      <div className={`mt-1 text-2xl font-bold tabular-nums tracking-tight ${accent ? 'text-gradient' : ''}`}>
        {value == null ? '-' : <Counter value={value} suffix={suffix} />}
      </div>
    </div>
  )
}

/** A normal user doesn't run monitoring; they review fixes. Keep their landing simple and current. */
function UserDashboard({ name }: { name?: string }) {
  return (
    <div className="space-y-6">
      <PageHeader title="Dashboard">Welcome back{name ? `, ${name}` : ''}.</PageHeader>
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-teal-50 to-emerald-50 p-8 ring-1 ring-teal-100 dark:from-teal-500/10 dark:to-emerald-500/5 dark:ring-teal-500/20">
        <h2 className="text-lg font-semibold">Your fixes</h2>
        <p className="mt-2 max-w-md text-sm text-slate-600 dark:text-slate-300">
          Fixes you submit are sent to an admin to review and deploy. Track their status any time.
        </p>
        <Link
          to="/reviews"
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-[0_6px_22px_-6px_rgba(13,148,136,0.75)] transition hover:from-teal-400 hover:to-emerald-500 active:scale-[0.98]"
        >
          View my submitted fixes
        </Link>
      </div>
    </div>
  )
}

export default function DashboardPage() {
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'
  const [targets, setTargets] = useState<MaintenanceTarget[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    api.maintenanceTargets().then(setTargets).catch((e: Error) => setError(e.message))
  }, [])
  useEffect(() => {
    if (isAdmin) load()
  }, [isAdmin, load])
  useLive(['maintenance', 'scans', 'submissions'], isAdmin ? load : () => {})

  if (!isAdmin) return <UserDashboard name={user?.full_name} />

  if (error) return <ErrorBox message={error} />
  if (!targets)
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard…">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    )

  const total = targets.length
  const online = targets.filter((t) => ONLINE.has(t.status)).length
  const attention = targets.filter((t) => ATTENTION.has(t.status)).length
  const withUptime = targets.filter((t) => t.uptime_pct != null)
  const avgUptime = withUptime.length ? Math.round(withUptime.reduce((n, t) => n + (t.uptime_pct ?? 0), 0) / withUptime.length) : null
  const fixesDeployed = targets.reduce((n, t) => n + t.fixes_merged, 0)

  // Sites needing attention float to the top.
  const sorted = [...targets].sort((a, b) => Number(ATTENTION.has(b.status)) - Number(ATTENTION.has(a.status)))

  return (
    <div className="space-y-8">
      <PageHeader
        title="Monitoring overview"
        actions={
          <Link
            to="/maintenance"
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-[0_6px_22px_-6px_rgba(13,148,136,0.75)] transition hover:from-teal-400 hover:to-emerald-500 active:scale-[0.98]"
          >
            Manage monitoring
          </Link>
        }
      >
        Welcome back{user?.full_name ? `, ${user.full_name}` : ''}. Live health across every watched site.
      </PageHeader>

      {attention > 0 && (
        <div className="flex items-start gap-3 rounded-2xl bg-red-50 px-5 py-4 ring-1 ring-red-200 dark:bg-red-500/10 dark:ring-red-500/25">
          <svg viewBox="0 0 24 24" className="mt-0.5 h-5 w-5 shrink-0 text-red-500" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 9v4 M12 17h.01 M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg>
          <ul className="space-y-1 text-sm text-red-800 dark:text-red-200">
            {sorted.filter((t) => ATTENTION.has(t.status)).map((t) => (
              <li key={t.id}>
                <strong>{t.name || t.url}</strong> needs your attention
                <span className="mx-1.5 rounded-md bg-red-100 px-1.5 py-0.5 text-xs font-medium dark:bg-red-500/20">{ATTENTION_TYPE[t.status]?.label ?? 'Needs attention'}</span>
                <span className="text-red-700/90 dark:text-red-300/90">{ATTENTION_TYPE[t.status]?.hint}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Metric bar: one surface with hairline dividers, not separate cards. */}
      <Reveal className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-slate-200/70 ring-1 ring-slate-200/80 sm:grid-cols-4 dark:bg-slate-800 dark:ring-slate-700">
        <Metric label="Sites watched" value={total} />
        <Metric label="Online now" value={online} accent />
        <Metric label="Needs attention" value={attention} />
        <Metric label="Avg uptime" value={avgUptime} suffix="%" />
      </Reveal>

      {/* Watched sites as a table, the way real monitoring tools show it. */}
      <Reveal as="section" delay={120}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold tracking-tight">Watched sites</h2>
          <span className="text-sm text-slate-500 dark:text-slate-400">{fixesDeployed} fix{fixesDeployed === 1 ? '' : 'es'} deployed</span>
        </div>

        {total === 0 ? (
          <div className="rounded-2xl ring-1 ring-slate-200/80 dark:ring-slate-700">
            <EmptyState>
              No sites watched yet.{' '}
              <Link to="/maintenance" className="font-semibold text-teal-600 hover:underline dark:text-teal-300">Add your first site</Link> to start.
            </EmptyState>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200/80 dark:bg-slate-900 dark:ring-slate-700">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200/70 text-left text-xs uppercase tracking-wider text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  <th className="px-4 py-3 font-semibold">Site</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="hidden px-4 py-3 text-right font-semibold sm:table-cell">Uptime</th>
                  <th className="hidden px-4 py-3 text-right font-semibold md:table-cell">Incidents</th>
                  <th className="hidden px-4 py-3 text-right font-semibold md:table-cell">Fixes</th>
                  <th className="hidden px-4 py-3 text-right font-semibold lg:table-cell">Last check</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {sorted.map((t) => (
                  <tr key={t.id} className="transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="max-w-0 px-4 py-3">
                      <div className="truncate font-medium">{t.name}</div>
                      <div className="truncate text-xs text-slate-500 dark:text-slate-400">{t.url}</div>
                    </td>
                    <td className="px-4 py-3"><StatusPill status={t.status} /></td>
                    <td className="hidden px-4 py-3 text-right tabular-nums md:text-slate-700 sm:table-cell dark:text-slate-300">{t.uptime_pct == null ? '-' : `${t.uptime_pct}%`}</td>
                    <td className="hidden px-4 py-3 text-right tabular-nums text-slate-600 md:table-cell dark:text-slate-300">{t.incidents}</td>
                    <td className="hidden px-4 py-3 text-right tabular-nums text-slate-600 md:table-cell dark:text-slate-300">{t.fixes_merged}</td>
                    <td className="hidden px-4 py-3 text-right text-xs text-slate-500 lg:table-cell dark:text-slate-400">{t.last_check_at ? formatDate(t.last_check_at) : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Reveal>
    </div>
  )
}
