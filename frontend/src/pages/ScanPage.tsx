import { useCallback, useEffect, useState } from 'react'
import Markdown, { InlineMarkdown } from '../components/Markdown'
import { Link, useParams } from 'react-router-dom'
import { api, safeHref, type Finding, type Scan } from '../api'
import { useAuth } from '../authContext'
import { friendlyScanError } from '../errors'
import { AdminReviewStatus, isOpenReview, SubmitToAdminForm } from '../components/AdminReview'
import AutoPipeline from '../components/AutoPipeline'
import DiffView from '../components/DiffView'
import TestRunPanel from '../components/TestRunPanel'
import { SEND_STEPS } from '../components/SubmitPanel'
import {
  BackLink,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  KindBadge,
  PrStatusBadge,
  SeverityBadge,
  TextArea,
  Spinner,
  StatusBadge
} from '../components/ui'
import { downloadText } from '../files'
import { formatDate, localLogTimes } from '../format'
import { useLive } from '../live'

const POLL_MS = 2000

const KNOWN_STATUS: Record<string, string> = {
  merged: 'fix merged',
  open: 'PR open',
  closed: 'PR closed',
  approved: 'approved',
  pending: 'with admin',
  changes_requested: 'changes requested',
  rejected: 'rejected',
}

function KnownLabel({ finding }: { finding: Finding }) {
  const k = finding.known_from
  if (!k) return null
  const status = k.pr_status ?? k.review_status
  const detail = status ? KNOWN_STATUS[status] : k.fix_version ? `fix v${k.fix_version}` : null
  return (
    <span
      className="rounded bg-slate-100 px-1.5 py-0.5 text-xs whitespace-nowrap text-slate-600 dark:bg-slate-800 dark:text-slate-300"
      title={`First found ${formatDate(k.found_at)}`}
    >
      Seen in scan #{k.scan_id}
      {detail && ` · ${detail}`}
    </span>
  )
}

function FindingCard({
  initial,
  onUpdate,
  sandbox,
}: {
  initial: Finding
  onUpdate: (f: Finding) => void
  sandbox: boolean
}) {
  const [finding, setFindingState] = useState(initial)
  // The scan was reloaded (live update): take the new data, keep this card's open/typing state.
  const [lastInitial, setLastInitial] = useState(initial)
  if (initial !== lastInitial) {
    setLastInitial(initial)
    setFindingState(initial)
  }
  const setFinding = (f: Finding) => {
    setFindingState(f)
    onUpdate(f)
  }
  const [dismissing, setDismissing] = useState(false)
  const [reason, setReason] = useState('')
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [viewing, setViewing] = useState<number | null>(null) // fix version shown (null = latest)
  const [submitting, setSubmitting] = useState(false)
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'
  const reload = () => api.getFinding(finding.id).then(setFinding).catch(() => {})
  useLive([`finding:${finding.id}`], reload) // a fix, test run or the admin's decision, from anyone
  const lastReview = finding.admin_reviews[finding.admin_reviews.length - 1]
  // Admin: sends fixes to the repository owner. Users: send them to the admin (once at a time).
  const awaitingRevision =
    lastReview?.status === 'changes_requested' && (finding.fix_version ?? 0) <= (lastReview.fix_version ?? 0)
  // Admin: one entry per fix in the "To send" queue (or a user's fix still waiting for review).
  const adminBusy = !!lastReview && (lastReview.status === 'pending' || (lastReview.status === 'approved' && !lastReview.sent_at))
  const canSubmit = isAdmin ? !adminBusy : !isOpenReview(lastReview) && !awaitingRevision
  const submitLabel = isAdmin ? 'Submit to owner' : 'Submit to admin'

  const lastRun = finding.test_runs[finding.test_runs.length - 1]
  const testsRunning = lastRun?.status === 'queued' || lastRun?.status === 'running'
  // While an agent or a test run is working, check for the result every couple of seconds.
  useEffect(() => {
    if (finding.fix_status !== 'running' && !testsRunning) return
    const t = setInterval(() => {
      api.getFinding(finding.id).then(setFinding).catch(() => {})
    }, POLL_MS)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finding.id, finding.fix_status, testsRunning])

  const startAgent = async (fn: () => Promise<Finding>, running: Partial<Finding>) => {
    setError(null)
    try {
      const f = await fn()
      setFinding({ ...f, ...running })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start')
    }
  }

  const fix = async (regenerate = false) => {
    setError(null)
    setOpen(true)
    setViewing(null) // show the new version when it's ready
    setSubmitting(false)
    try {
      const f = await api.requestFix(finding.id, regenerate)
      setFinding({ ...f, fix_status: f.fix_status === 'ready' && !regenerate ? 'ready' : 'running' })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start fix')
    }
  }

  return (
    <Card className={finding.dismissed_at ? 'opacity-70' : ''}>
      <button className="flex w-full flex-wrap items-start gap-3 p-4 text-left sm:flex-nowrap" onClick={() => setOpen(!open)}>
        <SeverityBadge severity={finding.severity} />
        <div className="min-w-0 flex-1">
          <div className="font-medium"><InlineMarkdown text={finding.title} /></div>
          <div className="truncate font-mono text-xs text-slate-500 dark:text-slate-400">
            {finding.file_path}
            {finding.line && `:${finding.line}`}
          </div>
        </div>
        <KnownLabel finding={finding} />
        {finding.dismissed_at && (
          <span className="rounded bg-slate-200 px-1.5 py-0.5 text-xs text-slate-600 dark:bg-slate-700 dark:text-slate-300">Dismissed</span>
        )}
        <KindBadge kind={finding.kind} />
        <span className="text-slate-400 dark:text-slate-500">{open ? '▾' : '▸'}</span>
      </button>

      {open && (
        <div className="space-y-4 border-t border-slate-200 dark:border-slate-700 p-4 text-sm">
          {finding.dismissed_at && (
            <div className="rounded-md bg-slate-100 px-3 py-2 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              Dismissed {formatDate(finding.dismissed_at)}
              {finding.dismissed_reason && <>: “<InlineMarkdown text={finding.dismissed_reason} />”</>}. Later scans that find it again hide it too.
            </div>
          )}
          {finding.known_from && (
            <div className="rounded-md bg-slate-50 px-3 py-2 text-slate-600 ring-1 ring-slate-200 dark:bg-slate-800/60 dark:text-slate-300 dark:ring-slate-700">
              Already found on {formatDate(finding.known_from.found_at)}.{' '}
              <Link to={`/scans/${finding.known_from.scan_id}`} className="font-medium text-teal-600 hover:underline dark:text-teal-400">
                Open scan #{finding.known_from.scan_id} →
              </Link>{' '}
              to see its fix and pull request.
            </div>
          )}
          <section>
            <h3 className="mb-1 font-semibold">What's wrong</h3>
            <Markdown text={finding.description} className="text-slate-700 dark:text-slate-300" />
          </section>
          {finding.evidence && (
            <section>
              <h3 className="mb-1 font-semibold">Evidence</h3>
              <pre className="overflow-x-auto rounded-md bg-slate-100 dark:bg-slate-800 p-3 text-xs whitespace-pre-wrap">{finding.evidence}</pre>
            </section>
          )}
          {finding.verifier_notes && (
            <section>
              <h3 className="mb-1 font-semibold">Verifier</h3>
              <div className="flex gap-1 text-slate-700 dark:text-slate-300"><span>✓</span><Markdown text={finding.verifier_notes} /></div>
            </section>
          )}

          <section className="space-y-3 border-t border-slate-200 dark:border-slate-700 pt-4">
            {finding.fix_status === 'none' && <Button onClick={() => fix()}>Generate fix</Button>}
            {finding.fix_status === 'running' && (
              <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <Spinner /> An agent is working on this fix…
              </div>
            )}
            {finding.fix_status === 'ready' && (() => {
              const versions = finding.fix_versions
              const shown = versions.find((v) => v.number === viewing) ?? versions[versions.length - 1]
              const explanation = shown?.explanation ?? finding.fix_explanation
              const diff = shown?.diff ?? finding.fix_diff ?? ''
              return (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold">Proposed fix</h3>
                    {versions.length > 1 && (
                      <div className="flex gap-1" role="group" aria-label="Fix versions">
                        {versions.map((v) => (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => setViewing(v.number)}
                            className={`rounded px-2 py-0.5 text-xs font-medium ring-1 ${v.number === shown?.number ? 'bg-teal-600 text-white ring-teal-600' : 'ring-slate-300 hover:bg-slate-100 dark:ring-slate-600 dark:hover:bg-slate-800'}`}
                          >
                            v{v.number}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="ml-auto flex gap-2">
                      <Button variant="secondary" onClick={() => fix(true)} title="Makes a new version; older versions are kept">
                        Regenerate
                      </Button>
                      {shown && diff && (
                        <Button
                          variant="secondary"
                          title="The Tester agent writes a regression test for this fix (saved as a new version)"
                          onClick={() => {
                            setViewing(null)
                            startAgent(() => api.addTest(finding.id, shown.number), { fix_status: 'running' })
                          }}
                        >
                          Add test
                        </Button>
                      )}
                      {shown && diff && (
                        <Button
                          variant="secondary"
                          disabled={!sandbox || testsRunning}
                          title={
                            sandbox
                              ? 'Run the project’s tests in a locked-down sandbox, without and with this fix'
                              : 'Running tests needs the local backend (it’s switched off on this server)'
                          }
                          onClick={() => startAgent(() => api.runTests(finding.id, shown.number), {})}
                        >
                          {testsRunning ? 'Testing…' : 'Run tests'}
                        </Button>
                      )}
                      {diff && canSubmit && isAdmin && shown && (
                        <Button
                          onClick={() =>
                            api
                              .sendOwnFix(finding.id, shown.number)
                              .then(reload)
                              .catch((e: Error) => setError(e.message))
                          }
                          title="Adds it to Review queue → To send, with the steps to follow"
                        >
                          {submitLabel}
                        </Button>
                      )}
                      {diff && canSubmit && !isAdmin && (
                        <Button
                          variant={submitting ? 'secondary' : 'primary'}
                          onClick={() => setSubmitting(!submitting)}
                          title="Opens a short form: add a note if you like, then send"
                        >
                          {submitting ? 'Cancel' : `${submitLabel}…`}
                        </Button>
                      )}
                    </div>
                  </div>
                  {/* Right under the buttons (not below the diff), so clicking "Submit to admin" visibly opens it */}
                  {submitting && shown && !isAdmin && (
                    <SubmitToAdminForm
                      finding={finding}
                      version={shown.number}
                      onCancel={() => setSubmitting(false)}
                      onDone={(r) => {
                        setFinding({ ...finding, admin_reviews: [...finding.admin_reviews, r] })
                        setSubmitting(false)
                      }}
                    />
                  )}
                  {shown?.feedback && (
                    <details className="rounded-md bg-slate-50 px-3 py-2 ring-1 ring-slate-200 dark:bg-slate-800/60 dark:ring-slate-700">
                      <summary className="text-xs font-medium">Revised from review feedback</summary>
                      <div className="mt-2 max-h-48 overflow-auto text-xs"><Markdown text={shown.feedback} /></div>
                    </details>
                  )}
                  <Markdown text={explanation} className="text-slate-700 dark:text-slate-300" />
                  <DiffView diff={diff} />
                  {lastRun && <TestRunPanel run={lastRun} />}
                  {isAdmin && lastReview && adminBusy && (
                    <div className="flex flex-wrap items-center gap-2 rounded-md bg-teal-50 px-3 py-2 ring-1 ring-teal-200 dark:bg-teal-500/10 dark:ring-teal-500/30">
                      {lastReview.status === 'pending' ? (
                        <>
                          <span className="flex-1">
                            {lastReview.submitted_by} submitted this fix - review it first.
                          </span>
                          <Link to="/reviews" className="font-medium text-teal-600 hover:underline dark:text-teal-400">
                            Open Review queue →
                          </Link>
                        </>
                      ) : lastReview.queued_at ? (
                        <>
                          <span className="flex-1">
                            In <strong>To send</strong> · {lastReview.steps_done.length} of {SEND_STEPS} steps done
                          </span>
                          <Link to="/reviews?tab=send" className="font-medium text-teal-600 hover:underline dark:text-teal-400">
                            Continue the steps →
                          </Link>
                        </>
                      ) : (
                        <>
                          <span className="flex-1">Approved - not in To send yet.</span>
                          <Button
                            onClick={() =>
                              api
                                .queueForSending(lastReview.id)
                                .then(reload)
                                .catch((e: Error) => setError(e.message))
                            }
                          >
                            Send to repository owner
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                </>
              )
            })()}
            {!isAdmin && (
              <AdminReviewStatus
                finding={finding}
                onChange={reload}
                onResubmit={() => {
                  setViewing(null)
                  setSubmitting(true)
                }}
              />
            )}
            {finding.submissions.length > 0 && (
              <div className="space-y-1.5">
                <h3 className="font-semibold">Pull requests</h3>
                {finding.submissions.map((s) => (
                  <div key={s.id} className="flex flex-wrap items-center gap-2">
                    <PrStatusBadge status={s.status} />
                    <a href={safeHref(s.pr_url)} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                      {s.repo_full_name}#{s.pr_number}
                    </a>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      fix v{s.fix_version ?? '?'}
                      {s.feedback_count > 0 && ` · ${s.feedback_count} review comment${s.feedback_count === 1 ? '' : 's'}`}
                    </span>
                    {isAdmin && (
                      <Link to="/submissions" className="text-xs text-teal-600 hover:underline dark:text-teal-400">
                        Manage →
                      </Link>
                    )}
                  </div>
                ))}
              </div>
            )}
            <ErrorBox message={error} />
          </section>

          <section className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-4 dark:border-slate-700">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Report:</span>
            <Button
              variant="secondary"
              className="px-2 py-1 text-xs"
              onClick={() =>
                api
                  .findingReportMarkdown(finding.id)
                  .then((md) => downloadText(`report-${finding.id}.md`, md))
                  .catch((e: Error) => setError(e.message))
              }
            >
              ⬇ Markdown
            </Button>
            <Link
              to={`/findings/${finding.id}/report`}
              target="_blank"
              className="rounded-md px-2 py-1 text-xs font-medium text-slate-700 ring-1 ring-slate-400 hover:bg-slate-50 dark:text-slate-200 dark:ring-slate-600 dark:hover:bg-slate-800"
            >
              🖨 Print / PDF ↗
            </Link>
            <span className="flex-1" />
            {!isAdmin ? null : finding.dismissed_at ? (
              <Button
                variant="ghost"
                className="text-xs"
                onClick={() => api.restoreFinding(finding.id).then(setFinding).catch((e: Error) => setError(e.message))}
              >
                Restore finding
              </Button>
            ) : !dismissing ? (
              <Button variant="ghost" className="text-xs" onClick={() => setDismissing(true)}>
                Dismiss as false positive
              </Button>
            ) : null}
            {dismissing && !finding.dismissed_at && (
              <div className="w-full space-y-2">
                <TextArea
                  autoFocus
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Why isn't this a real problem? (optional - helps you later)"
                  aria-label="Reason for dismissing"
                />
                <div className="flex gap-2">
                  <Button
                    variant="danger"
                    onClick={() =>
                      api
                        .dismissFinding(finding.id, reason)
                        .then((f) => {
                          setFinding(f)
                          setDismissing(false)
                          setReason('')
                          setOpen(false)
                        })
                        .catch((e: Error) => setError(e.message))
                    }
                  >
                    Dismiss
                  </Button>
                  <Button variant="ghost" onClick={() => setDismissing(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </Card>
  )
}

// A failed scan's error, made presentable: a friendly summary + next step for everyone, with the raw
// technical detail tucked into a collapsible section for admins only (it can name the AI engine).
function ScanErrorPanel({ raw, isAdmin }: { raw: string; isAdmin: boolean }) {
  const { summary, hint } = friendlyScanError(raw)
  return (
    <div className="rounded-xl bg-red-50 p-4 ring-1 ring-red-200 dark:bg-red-500/10 dark:ring-red-500/30">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 text-xl" aria-hidden>⚠️</span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-red-800 dark:text-red-200">Scan failed</p>
          <p className="mt-0.5 text-sm text-red-700 dark:text-red-300">{summary}</p>
          {hint && <p className="mt-1.5 text-sm text-red-600/90 dark:text-red-300/80">{hint}</p>}
          {isAdmin && (
            <details className="mt-3">
              <summary className="cursor-pointer text-xs font-medium text-red-700/80 hover:underline dark:text-red-300/70">Technical details</summary>
              <pre className="scroll-dark mt-2 max-h-40 overflow-auto rounded-md bg-red-100/60 p-2 text-xs whitespace-pre-wrap text-red-900 dark:bg-red-950/40 dark:text-red-200">{raw}</pre>
            </details>
          )}
        </div>
      </div>
    </div>
  )
}

export default function ScanPage() {
  const { scanId } = useParams()
  const isAdmin = useAuth().user?.role === 'admin'
  const [scan, setScan] = useState<Scan | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showHidden, setShowHidden] = useState(false)
  const [sandboxOn, setSandboxOn] = useState(false)
  useEffect(() => {
    api.health().then((h) => setSandboxOn(!!h.sandbox)).catch(() => {})
  }, [])

  const load = useCallback(() => {
    api
      .getScan(Number(scanId))
      .then(setScan)
      .catch((e: Error) => setError(e.message))
  }, [scanId])

  useEffect(load, [load])
  useLive([`scan:${scanId}`], load) // log lines, new findings, status - as they happen

  // Keep refreshing while the scan is still running (a fallback if the live connection drops).
  const active = scan?.status === 'queued' || scan?.status === 'running'
  useEffect(() => {
    if (!active) return
    const t = setInterval(load, POLL_MS)
    return () => clearInterval(t)
  }, [active, load])

  if (error) return <ErrorBox message={error} />
  if (!scan) return <EmptyState>Loading…</EmptyState>

  const back = { to: '/repos', label: 'Repositories' }
  const visible = scan.findings.filter((f) => !f.dismissed_at)
  const hidden = scan.findings.length - visible.length
  const known = visible.filter((f) => f.known_from).length
  const listed = showHidden ? scan.findings : visible
  const updateFinding = (f: Finding) =>
    setScan((s) => (s ? { ...s, findings: s.findings.map((x) => (x.id === f.id ? f : x)) } : s))
  const counts = visible.reduce<Record<string, number>>((acc, f) => {
    acc[f.severity] = (acc[f.severity] ?? 0) + 1
    return acc
  }, {})

  return (
    <div className="space-y-4">
      <BackLink to={back.to}>{back.label}</BackLink>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Scan #{scan.id}</h1>
        <StatusBadge status={scan.status} />
        {scan.demo && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">demo results</span>}
        <span className="text-sm text-slate-500 dark:text-slate-400">started {formatDate(scan.created_at)}</span>
      </div>

      {scan.auto && <AutoPipeline scan={scan} />}
      {scan.auto && (
        <div className="rounded-lg bg-teal-50 px-4 py-2 text-sm text-teal-800 ring-1 ring-teal-200 dark:bg-teal-500/10 dark:text-teal-200 dark:ring-teal-500/30">
          <strong>Auto mode.</strong>{' '}
          {scan.status === 'completed'
            ? visible.length === 0
              ? 'No problems were found, so there was nothing to fix - no branch was pushed and no pull request was opened. Your repository is untouched.'
              : 'The fix, tests and checks ran for every finding - and, when a GitHub token is set, the branch was pushed and the pull request opened automatically (see “Pull requests”).'
            : 'Scanning, then for each finding a fix, tests, checks and - when a GitHub token is set - the forked branch, pull-request text, and opening the pull request automatically. Watch the activity log.'}
        </div>
      )}
      {scan.status === 'failed' && scan.error && <ScanErrorPanel raw={scan.error} isAdmin={isAdmin} />}
      {scan.status === 'completed' && scan.warning && (
        <div className="flex items-start gap-3 rounded-xl bg-amber-50 p-4 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:ring-amber-500/30">
          <span className="mt-0.5 text-xl" aria-hidden>⚠️</span>
          <div>
            <p className="font-semibold text-amber-800 dark:text-amber-200">Analysis incomplete</p>
            <p className="mt-0.5 text-sm text-amber-700 dark:text-amber-300">{scan.warning}</p>
          </div>
        </div>
      )}

      <details open={active} className="rounded-lg bg-slate-50 text-slate-800 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-100 dark:ring-slate-700">
        <summary className="cursor-pointer px-4 py-2 text-sm font-medium">Agent activity log</summary>
        <pre className="scroll-dark max-h-72 overflow-auto px-4 pb-3 text-xs leading-5 whitespace-pre-wrap">{scan.log ? localLogTimes(scan.log, scan.created_at) : 'Waiting to start…'}</pre>
      </details>

      {scan.status === 'completed' && (
        <>
          <div className="flex flex-wrap gap-2 text-sm">
            <span className="font-semibold">{visible.length} verified findings</span>
            {(['critical', 'high', 'medium', 'low', 'info'] as const)
              .filter((s) => counts[s])
              .map((s) => (
                <span key={s} className="text-slate-500 dark:text-slate-400">
                  · {counts[s]} {s}
                </span>
              ))}
            {known > 0 && <span className="text-slate-500 dark:text-slate-400">· {known} seen in earlier scans</span>}
            {hidden > 0 && (
              <button type="button" onClick={() => setShowHidden(!showHidden)} className="ml-auto text-teal-600 hover:underline dark:text-teal-400">
                {showHidden ? 'Hide dismissed' : `Show ${hidden} dismissed`}
              </button>
            )}
          </div>
          {listed.length === 0 ? (
            <Card>
              <EmptyState>{hidden ? 'Every finding in this scan was dismissed.' : scan.warning ? 'No findings - but the analysis didn’t complete (see the caution above), so this isn’t a clean result. Try again or switch to Claude.' : 'No verified problems found. 🎉'}</EmptyState>
            </Card>
          ) : (
            <div className="space-y-3">
              {listed.map((f) => (
                <FindingCard key={f.id} initial={f} onUpdate={updateFinding} sandbox={sandboxOn} />
              ))}
            </div>
          )}
        </>
      )}
      {active && (
        <Card>
          <EmptyState>
            <span className="inline-flex items-center gap-2">
              <Spinner /> Agents are working. Findings appear here when the scan completes.
            </span>
          </EmptyState>
        </Card>
      )}
      {scan.status === 'failed' && (
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => api.resumeScan(scan.id).then(setScan).catch((e: Error) => setError(e.message))}
            title={scan.resumable ? 'Continue from where it stopped - skips the scanners and hunters it already ran' : 'Run this scan again'}
          >
            ↻ Resume scan{scan.resumable ? ' (from checkpoint)' : ''}
          </Button>
          <Button variant="secondary" onClick={load}>
            Refresh
          </Button>
        </div>
      )}
    </div>
  )
}
