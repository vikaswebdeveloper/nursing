import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, type RecentScan } from '../api'
import { Card, EmptyState, ErrorBox, PageHeader, Skeleton, StatusBadge } from '../components/ui'
import { formatDate } from '../format'
import TargetLink from '../components/TargetLink'
import { useLive } from '../live'

export default function ScansPage() {
  const [scans, setScans] = useState<RecentScan[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    api.listScans().then(setScans).catch((e: Error) => setError(e.message))
  }, [])
  useEffect(load, [load])
  useLive(['scans'], load)

  return (
    <div className="space-y-4">
      <PageHeader title="Scan history">Every scan of your repositories and websites, newest first.</PageHeader>
      <ErrorBox message={error} />
      <Card>
        {scans === null ? (
          <div className="space-y-2 p-4" aria-busy="true" aria-label="Loading…">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        ) : scans.length === 0 ? (
          <EmptyState>No scans yet. Start one from Repositories.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-300 text-slate-500 dark:border-slate-700 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-2 font-medium">Scan</th>
                  <th className="px-4 py-2 font-medium">Target</th>
                  <th className="px-4 py-2 font-medium">Type</th>
                  <th className="px-4 py-2 font-medium">Started by</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                  <th className="px-4 py-2 text-right font-medium">Findings</th>
                  <th className="px-4 py-2 font-medium">Started</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                {scans.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-4 py-2">
                      <Link to={`/scans/${s.id}`} className="font-medium text-teal-600 hover:underline dark:text-teal-300">
                        #{s.id}
                      </Link>
                      {s.demo && <span className="ml-2 text-xs text-amber-700 dark:text-amber-300">demo</span>}
                    </td>
                    <td className="max-w-xs truncate px-4 py-2"><TargetLink s={s} /></td>
                    <td className="px-4 py-2">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600 capitalize dark:bg-slate-800 dark:text-slate-300">
                        {s.target_type}
                      </span>
                    </td>
                    <td className="max-w-48 truncate px-4 py-2" title={s.started_by}>
                      {s.started_by}
                    </td>
                    <td className="px-4 py-2">
                      <StatusBadge status={s.status} />
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">{s.status === 'completed' ? s.finding_count : '-'}</td>
                    <td className="px-4 py-2 text-slate-500 dark:text-slate-400">{formatDate(s.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
