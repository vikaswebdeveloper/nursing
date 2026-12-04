// Result of running the repository's tests in the sandbox, before and after a fix.
import type { StageResult, TestRun } from '../api'
import { Spinner } from './ui'
import { formatDate } from '../format'
import { InlineMarkdown } from './Markdown'

const STATUS: Record<TestRun['status'], [string, string]> = {
  queued: ['Waiting', 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200'],
  running: ['Running', 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300'],
  passed: ['Passed ✓', 'bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-300'],
  failed: ['Failed ✕', 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300'],
  error: ['Error', 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'],
  unsupported: ['Not available', 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200'],
}

function Outcome({ label, value }: { label: string; value: string | null }) {
  if (!value || value === 'skipped') return null
  const style =
    value === 'passed'
      ? 'text-green-700 dark:text-green-400'
      : value === 'failed'
        ? 'text-red-700 dark:text-red-400'
        : 'text-amber-700 dark:text-amber-400'
  return (
    <span className="text-xs">
      {label}: <strong className={style}>{value}</strong>
    </span>
  )
}

const MARK: Record<StageResult['before'], [string, string]> = {
  failed: ['✕ failed', 'text-red-700 dark:text-red-400'],
  passed: ['✓ passed', 'text-green-700 dark:text-green-400'],
  missing: ['- not found', 'text-slate-500 dark:text-slate-400'],
  unclear: ['? unclear', 'text-amber-700 dark:text-amber-400'],
}

/** Step-wise tests: one row per stage. Proven = its test failed on the original code and passes with the fix. */
function Stages({ stages }: { stages: StageResult[] }) {
  const proven = stages.filter((s) => s.proven).length
  return (
    <div className="space-y-1">
      <div className="text-xs font-medium">
        Step-wise tests: {proven} of {stages.length} stage{stages.length === 1 ? '' : 's'} proven
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="text-slate-500 dark:text-slate-400">
            <tr>
              <th className="py-1 pr-3 font-medium">Stage</th>
              <th className="py-1 pr-3 font-medium">Without fix</th>
              <th className="py-1 pr-3 font-medium">With fix</th>
              <th className="py-1 font-medium" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
            {stages.map((s, i) => (
              <tr key={s.test}>
                <td className="py-1.5 pr-3 align-top">
                  <div>
                    {i + 1}. <InlineMarkdown text={s.stage} />
                  </div>
                  <code className="text-[11px] text-slate-500 dark:text-slate-400">{s.test}</code>
                </td>
                <td className={`py-1.5 pr-3 align-top whitespace-nowrap ${MARK[s.before][1]}`}>{MARK[s.before][0]}</td>
                <td className={`py-1.5 pr-3 align-top whitespace-nowrap ${MARK[s.after][1]}`}>{MARK[s.after][0]}</td>
                <td className="py-1.5 align-top whitespace-nowrap">
                  {s.proven ? (
                    <span className="rounded bg-green-100 px-1.5 py-0.5 font-medium text-green-800 dark:bg-green-500/15 dark:text-green-300">
                      Proven
                    </span>
                  ) : (
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300" title="A proven stage fails on the original code and passes with the fix">
                      Not proven
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export default function TestRunPanel({ run }: { run: TestRun }) {
  const [label, style] = STATUS[run.status]
  const active = run.status === 'queued' || run.status === 'running'
  return (
    <div className="space-y-2 rounded-lg p-3 ring-1 ring-slate-200 dark:ring-slate-700">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-semibold">Tests in sandbox</h4>
        <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium ${style}`}>
          {active && <Spinner />} {label}
        </span>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          fix v{run.fix_version ?? '?'}
          {run.project && ` · ${run.project}`}
          {run.finished_at && ` · ${formatDate(run.finished_at)}`}
        </span>
        <span className="flex-1" />
        <Outcome label="Without fix" value={run.before} />
        <Outcome label="With fix" value={run.after} />
      </div>
      {active ? (
        <p className="text-slate-600 dark:text-slate-400">{run.step || 'Waiting for a free sandbox…'}</p>
      ) : (
        run.summary && <p className="text-slate-700 dark:text-slate-300"><InlineMarkdown text={run.summary} /></p>
      )}
      {!active && run.stages?.length > 0 && <Stages stages={run.stages} />}
      {run.output && (
        <details>
          <summary className="text-xs font-medium text-teal-600 dark:text-teal-400">Test output</summary>
          <pre className="scroll-dark mt-2 max-h-80 overflow-auto rounded-md p-3 text-xs whitespace-pre-wrap bg-slate-50 text-slate-800 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-100 dark:ring-slate-700">{run.output}</pre>
        </details>
      )}
    </div>
  )
}
