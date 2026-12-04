// A compact, live stepper for a one-click (auto) scan. It turns the background chain -
// scan → fix → tests → your review - into a visual the user can watch, instead of
// only a paragraph and a raw log. States are derived from the scan and its findings; nothing here
// claims a step happened that the data doesn't show, and it reads the same for admins and users.
import type { Finding, Scan } from '../api'
import { Spinner } from './ui'

type StepState = 'done' | 'active' | 'todo' | 'failed'

interface Step {
  key: string
  label: string
  hint: string
  state: StepState
}

const lastRun = (f: Finding) => f.test_runs[f.test_runs.length - 1]
const lastReview = (f: Finding) => f.admin_reviews[f.admin_reviews.length - 1]
const TEST_DONE = new Set(['passed', 'failed', 'error', 'unsupported'])

function buildSteps(scan: Scan): Step[] {
  const scanDone = scan.status === 'completed'
  const scanFailed = scan.status === 'failed'
  const scanState: StepState = scanFailed ? 'failed' : scanDone ? 'done' : 'active'

  const fixable = scan.findings.filter((f) => !f.dismissed_at)

  // Before the scan finishes, the later steps are simply waiting.
  const pending = (): StepState => (scanDone ? 'todo' : 'todo')

  // Fix path (code findings).
  const noneLeft = scanDone && fixable.length === 0
  const anyFixRunning = fixable.some((f) => f.fix_status === 'running')
  const fixesReady = fixable.length > 0 && fixable.every((f) => f.fix_status === 'ready')
  const fixState: StepState = !scanDone ? pending() : noneLeft ? 'done' : anyFixRunning || !fixesReady ? 'active' : 'done'

  const anyTestRunning = fixable.some((f) => ['queued', 'running'].includes(lastRun(f)?.status ?? ''))
  const allTested = fixable.length > 0 && fixable.every((f) => TEST_DONE.has(lastRun(f)?.status ?? ''))
  const testState: StepState = !scanDone || noneLeft ? (noneLeft ? 'done' : pending()) : !fixesReady ? 'todo' : anyTestRunning || !allTested ? 'active' : 'done'

  // Everything prepared: fixes ready, tests finished, and (admin + token) a draft PR queued in "To send".
  const prepared = fixable.some((f) => lastReview(f)?.queued_at)
  const opened = fixable.some((f) => lastReview(f)?.sent_at || f.submissions.length > 0)
  // The GitHub step failed (e.g. the token can't fork): show an error, don't spin forever.
  const reviewError = !opened && fixable.some((f) => lastReview(f)?.agent_error)
  // No findings = nothing to open, so the last step is "done" (not spinning). Otherwise it's active once prepared.
  const reviewReady = (fixesReady && allTested) || prepared
  const reviewState: StepState = noneLeft ? 'done' : opened ? 'done' : reviewError ? 'failed' : reviewReady ? 'active' : 'todo'
  const reviewHint = noneLeft
    ? 'No findings, so no pull request was opened - your repo is untouched.'
    : reviewError
      ? 'The pull request couldn’t be opened - see “Pull requests”/“To send” for the GitHub error (often a token permission).'
      : 'With a GitHub token the pull request is opened automatically; otherwise the fix waits in “To send” for you.'

  return [
    { key: 'scan', label: 'Scan', hint: 'Agents read the code and verify findings.', state: scanState },
    { key: 'fix', label: 'Fix', hint: noneLeft ? 'No findings - nothing to fix.' : 'A reviewable fix diff is written for each finding.', state: fixState },
    { key: 'test', label: 'Tests', hint: noneLeft ? 'No fix to test.' : 'Regression tests run in a sandbox to prove the fix.', state: testState },
    { key: 'review', label: 'Pull request', hint: reviewHint, state: reviewState },
  ]
}

function Node({ step, index, last }: { step: Step; index: number; last: boolean }) {
  const done = step.state === 'done'
  const active = step.state === 'active'
  const failed = step.state === 'failed'
  const circle = failed
    ? 'bg-red-600 text-white shadow-[0_0_12px_-1px_rgba(239,68,68,0.75)]'
    : done
      ? 'bg-emerald-500 text-white shadow-[0_0_12px_-2px_rgba(16,185,129,0.75)]'
      : active
        ? 'bg-teal-600 text-white shadow-[0_0_14px_-1px_rgba(13,148,136,0.85)] ring-2 ring-teal-300/60 dark:ring-teal-400/40'
        : 'bg-slate-200 text-slate-500 dark:bg-slate-700 dark:text-slate-400'
  return (
    <li className="flex min-w-0 flex-1 items-start gap-2">
      <div className="flex flex-col items-center">
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition ${circle}`} title={step.hint}>
          {failed ? '!' : done ? '✓' : active ? <Spinner /> : index + 1}
        </span>
      </div>
      <div className="min-w-0 pt-0.5">
        <div className={`truncate text-sm font-semibold ${active ? 'text-teal-700 dark:text-teal-300' : failed ? 'text-red-700 dark:text-red-300' : done ? 'text-slate-800 dark:text-slate-100' : 'text-slate-400 dark:text-slate-500'}`}>
          {step.label}
        </div>
        <p className="mt-0.5 hidden text-xs text-slate-500 sm:block dark:text-slate-400">{step.hint}</p>
      </div>
      {!last && <span aria-hidden className={`mt-3.5 hidden h-px flex-1 sm:block ${done ? 'bg-emerald-400/70' : 'bg-slate-200 dark:bg-slate-700'}`} />}
    </li>
  )
}

export default function AutoPipeline({ scan }: { scan: Scan }) {
  const steps = buildSteps(scan)
  return (
    <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
        <span aria-hidden>⚡</span> One-click pipeline
      </div>
      <ol className="flex flex-col gap-3 sm:flex-row sm:items-start" aria-label="Auto scan pipeline progress">
        {steps.map((s, i) => (
          <Node key={s.key} step={s} index={i} last={i === steps.length - 1} />
        ))}
      </ol>
    </div>
  )
}
