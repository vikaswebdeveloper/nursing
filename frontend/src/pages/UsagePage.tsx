// Admin only: how much of the AI key each person used (every AI request is counted for whoever caused it).
import { useCallback, useEffect, useState } from 'react'
import { api, type UsageSummary } from '../api'
import { Card, EmptyState, ErrorBox, PageHeader } from '../components/ui'
import { formatDate } from '../format'
import DonutChart from '../components/DonutChart'
import TrendChart from '../components/TrendChart'
import { useLive } from '../live'

type Period = UsageSummary['period']
const PERIODS: [Period, string][] = [
  ['today', 'Today'],
  ['7d', '7 days'],
  ['30d', '30 days'],
  ['all', 'All time'],
]

const n = (x: number) => x.toLocaleString()

// Reference categorical palette (first slots validate all-pairs in both modes); shown with legend + labels.
const CATEGORICAL: { light: string; dark: string }[] = [
  { light: '#2a78d6', dark: '#3987e5' }, // blue
  { light: '#eb6834', dark: '#d95926' }, // orange
  { light: '#1baf7a', dark: '#199e70' }, // aqua
  { light: '#eda100', dark: '#c98500' }, // yellow
  { light: '#0d9488', dark: '#2dd4bf' }, // teal
]
const OTHER_GREY = { light: '#94a3b8', dark: '#64748b' } // "Other" is a neutral, not a categorical hue
// Colours for the trend chart's series, in order: top models reuse the categorical ramp (matching the "By model"
// donut), "Other" is grey.
const seriesColors = (names: string[]) =>
  names.map((name, i) => (name === 'Other' ? OTHER_GREY : CATEGORICAL[Math.min(i, CATEGORICAL.length - 1)]))

function compact(x: number): string {
  if (x >= 1_000_000) return `${(x / 1_000_000).toFixed(1)}M`
  if (x >= 1_000) return `${(x / 1_000).toFixed(x >= 10_000 ? 0 : 1)}k`
  return String(x)
}

function Breakdown({ title, rows, mono }: { title: string; rows: UsageSummary['models']; mono?: boolean }) {
  const total = rows.reduce((sum, r) => sum + r.total_tokens, 0)
  return (
    <Card className="p-5">
      <h2 className="mb-3 font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Nothing yet.</p>
      ) : (
        <DonutChart
          ariaLabel={title}
          centerLabel={compact(total)}
          centerSub="tokens"
          format={(v) => `${n(v)} tokens`}
          slices={rows.map((r, i) => ({ label: r.name, value: r.total_tokens, mono, ...CATEGORICAL[Math.min(i, CATEGORICAL.length - 1)] }))}
        />
      )}
    </Card>
  )
}

export default function UsagePage() {
  const [period, setPeriod] = useState<Period>('30d')
  const [data, setData] = useState<UsageSummary | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    api.usage(period).then(setData).catch((e: Error) => setError(e.message))
  }, [period])
  useEffect(load, [load])
  useLive(['usage', 'users'], load) // new AI requests show up as they happen

  const max = Math.max(1, ...(data?.people.map((p) => p.total_tokens) ?? [1]))

  return (
    <div className="space-y-4">
      <PageHeader
        title="AI usage"
        actions={
          <div className="flex rounded-md ring-1 ring-slate-300 dark:ring-slate-600" role="group" aria-label="Period">
            {PERIODS.map(([p, label]) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`px-3 py-1.5 text-sm font-medium first:rounded-l-md last:rounded-r-md ${period === p ? 'bg-teal-600 text-white' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}
              >
                {label}
              </button>
            ))}
          </div>
        }
      >
        How much of the AI key each person used, including you. Every AI request (scans, fixes, tests, PR text) is
        counted for whoever started it. Only you can see this page.
      </PageHeader>
      <ErrorBox message={error} />
      {!data ? (
        <EmptyState>Loading…</EmptyState>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ['Tokens', data.total.total_tokens],
              ['Requests', data.total.requests],
              ['Input tokens', data.total.input_tokens],
              ['Output tokens', data.total.output_tokens],
            ].map(([label, value]) => (
              <Card key={label as string} className="p-4">
                <div className="text-sm text-slate-500 dark:text-slate-400">{label}</div>
                <div className="mt-1 text-2xl font-semibold tabular-nums">{n(value as number)}</div>
              </Card>
            ))}
          </div>

          <Card className="p-5">
            <h2 className="mb-1 font-semibold">Usage over time</h2>
            <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
              Tokens per {data.series.unit === 'hour' ? 'hour' : 'day'}, by model. Hover (or focus the chart and use ← / →) for a breakdown.
            </p>
            <TrendChart data={data.series} colors={seriesColors(data.series.series)} format={(v) => `${n(v)} tokens`} />
          </Card>

          <Card className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-2 font-medium">Person</th>
                  <th className="px-4 py-2 font-medium">Role</th>
                  <th className="px-4 py-2 font-medium">Tokens used</th>
                  <th className="px-4 py-2 text-right font-medium">Requests</th>
                  <th className="px-4 py-2 text-right font-medium">Input</th>
                  <th className="px-4 py-2 text-right font-medium">Output</th>
                  <th className="px-4 py-2 font-medium">Last used</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                {data.people.map((p) => (
                  <tr key={`${p.user_id}-${p.email}`}>
                    <td className="px-4 py-2">
                      <div className="font-medium">{p.name || p.email}</div>
                      {p.name && <div className="text-xs text-slate-500 dark:text-slate-400">{p.email}</div>}
                    </td>
                    <td className="px-4 py-2 capitalize">{p.role || '-'}</td>
                    <td className="w-56 px-4 py-2">
                      <div className="flex items-center gap-2">
                        <span className="h-2 flex-1 rounded bg-slate-100 dark:bg-slate-800">
                          {p.total_tokens > 0 && (
                            <span className="block h-2 rounded bg-teal-500" style={{ width: `${(p.total_tokens / max) * 100}%`, minWidth: '3px' }} />
                          )}
                        </span>
                        <span className="w-20 text-right tabular-nums">{n(p.total_tokens)}</span>
                      </div>
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">{n(p.requests)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{n(p.input_tokens)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{n(p.output_tokens)}</td>
                    <td className="px-4 py-2 text-slate-500 dark:text-slate-400">{p.last_used ? formatDate(p.last_used) : 'never'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Breakdown title="By model" rows={data.models} mono />
            <Breakdown title="By agent" rows={data.agents} />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Groq’s free tier costs nothing but has daily token limits per model; Claude is paid per token. Usage is
            counted from {data.since ? formatDate(data.since) : 'the start'}.
          </p>
        </>
      )}
    </div>
  )
}
