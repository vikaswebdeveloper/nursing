// Admin: the review queue of fixes users submitted. Users: the fixes they submitted and the admin's answers.
import Markdown, { InlineMarkdown } from '../components/Markdown'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, type Finding, type Review } from '../api'
import { useAuth } from '../authContext'
import { ReviewBadge } from '../components/AdminReview'
import DiffView from '../components/DiffView'
import SubmitPanel, { SEND_STEPS } from '../components/SubmitPanel'
import { Button, Card, EmptyState, ErrorBox, KindBadge, Notice, PageHeader, PrStatusBadge, SeverityBadge, Spinner, TextArea } from '../components/ui'
import { SUBMISSIONS_SEEN } from '../files'
import { formatDate } from '../format'
import { useLive } from '../live'

type Action = 'approve' | 'reject' | 'request_changes'

type Tab = 'pending' | 'send'

const isToSend = (r: Review) => r.status === 'approved' && !!r.queued_at && !r.sent_at

function Progress({ done }: { done: number }) {
  return (
    <div className="flex items-center gap-2" title={`${done} of ${SEND_STEPS} steps done`}>
      <div className="h-2 w-32 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
        <div className="h-full rounded-full bg-teal-600 transition-all dark:bg-teal-400" style={{ width: `${(done / SEND_STEPS) * 100}%` }} />
      </div>
      <span className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
        {done} of {SEND_STEPS} steps done
      </span>
    </div>
  )
}

function AdminReviewCard({ initial, onChanged }: { initial: Review; onChanged: (r: Review) => void }) {
  const [review, setReviewState] = useState(initial)
  // The list was reloaded (live update): take the new data, keep what's open or being typed.
  const [lastInitial, setLastInitial] = useState(initial)
  if (initial !== lastInitial) {
    setLastInitial(initial)
    setReviewState(initial)
  }
  const setReview = (r: Review) => {
    setReviewState(r)
    onChanged(r)
  }
  const [finding, setFinding] = useState<Finding | null>(null)
  const [showFix, setShowFix] = useState(initial.status === 'pending')
  const [sending, setSending] = useState(false) // the steps start hidden: "Continue steps" opens them
  const [queuedNotice, setQueuedNotice] = useState(false)
  const [action, setAction] = useState<Exclude<Action, 'approve'> | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if ((showFix || sending) && !finding) api.getFinding(review.finding_id).then(setFinding).catch((e: Error) => setError(e.message))
  }, [showFix, sending, finding, review.finding_id])

  const version = finding?.fix_versions.find((v) => v.number === review.fix_version)

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  const decide = async (a: Action) => {
    setBusy(true)
    setError(null)
    try {
      setReview(await api.decideReview(review.id, a, note.trim()))
      setAction(null)
      setNote('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className={`space-y-3 p-4 text-sm ${initial.new ? 'ring-2 ring-teal-400 dark:ring-teal-500' : ''}`}>
      <div className="flex flex-wrap items-start gap-2">
        <SeverityBadge severity={review.severity} />
        <div className="min-w-0 flex-1">
          <Link to={`/scans/${review.scan_id}`} className="font-medium hover:underline">
            <InlineMarkdown text={review.finding_title} />
          </Link>
          <div className="truncate text-xs text-slate-500 dark:text-slate-400">
            <InlineMarkdown text={review.target_name} /> · <span className="font-mono">{review.file_path}</span>
          </div>
        </div>
        <KindBadge kind={review.kind} />
        <ReviewBadge status={review.status} />
        {initial.new && <span className="rounded bg-teal-600 px-1.5 py-0.5 text-xs font-medium text-white">New</span>}
      </div>

      <div className="text-xs text-slate-500 dark:text-slate-400">
        {review.fix_version ? `Fix v${review.fix_version}` : 'Report'} from <span className="font-medium text-slate-700 dark:text-slate-200">{review.submitted_by}</span> ·{' '}
        {formatDate(review.created_at)}
        {review.reviewed_at && ` · reviewed ${formatDate(review.reviewed_at)}`}
      </div>
      {review.user_note && (
        <blockquote className="rounded-md border-l-4 border-teal-300 bg-slate-50 px-3 py-2 dark:border-teal-500/60 dark:bg-slate-800/60">
          <Markdown text={review.user_note} />
        </blockquote>
      )}
      {review.admin_note && (
        <div className="text-slate-600 dark:text-slate-400">
          <span className="font-medium">Your note:</span> <Markdown text={review.admin_note} />
        </div>
      )}

      <button type="button" className="text-xs font-medium text-teal-600 hover:underline dark:text-teal-400" onClick={() => setShowFix(!showFix)}>
        {review.fix_version ? (showFix ? '▾ Hide the fix' : '▸ Show the fix') : showFix ? '▾ Hide the report' : '▸ Show the report'}
      </button>
      {showFix && !review.fix_version &&
        (finding ? (
          <div className="space-y-2">
            <Markdown text={finding.description} className="text-slate-700 dark:text-slate-300" />
            <Link to={`/findings/${review.finding_id}/report`} className="text-xs font-medium text-teal-600 hover:underline dark:text-teal-400">
              Open the full report →
            </Link>
          </div>
        ) : (
          !error && <Spinner />
        ))}
      {showFix && review.fix_version &&
        (version ? (
          <div className="space-y-2">
            <Markdown text={version.explanation} className="text-slate-700 dark:text-slate-300" />
            <DiffView diff={version.diff} />
          </div>
        ) : (
          !error && <Spinner />
        ))}

      {review.status === 'pending' &&
        (action ? (
          <div className="space-y-2">
            <TextArea
              autoFocus
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={action === 'reject' ? 'Reason for rejecting (the user will see it)' : review.fix_version ? 'What should change? (the Fixer uses this to revise the fix)' : 'What should change?'}
              aria-label="Note for the user"
            />
            <div className="flex gap-2">
              <Button variant={action === 'reject' ? 'danger' : 'primary'} disabled={busy || !note.trim()} onClick={() => decide(action)}>
                {action === 'reject' ? (review.fix_version ? 'Reject fix' : 'Reject report') : 'Send back for changes'}
              </Button>
              <Button variant="ghost" onClick={() => setAction(null)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
            <Button
              disabled={busy}
              onClick={() => decide('approve')}
              title={review.fix_version
                ? 'Approve and open the pull request automatically - forks, pushes the branch, writes the PR text and opens it. If no GitHub token is set it waits in “To send”.'
                : 'Approve this report.'}
            >
              {review.fix_version ? '✓ Approve & open PR' : '✓ Approve'}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => setAction('request_changes')}>
              Request changes
            </Button>
            <Button variant="danger" disabled={busy} onClick={() => setAction('reject')}>
              Reject
            </Button>
          </div>
        ))}

      {review.status === 'approved' && (
        <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-700">
          {review.sent_at || review.pr_status ? (
            <div className="flex items-center gap-2">
              {review.pr_status && <PrStatusBadge status={review.pr_status} />}
              <span className="text-slate-600 dark:text-slate-400">Sent to the repository owner.</span>
              <Link to="/submissions" className="text-teal-600 hover:underline dark:text-teal-400">
                Track it in Pull requests →
              </Link>
            </div>
          ) : !review.queued_at ? (
            <>
              <Button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    setReview(await api.queueForSending(review.id))
                    setQueuedNotice(true)
                  })
                }
              >
                Send to repository owner
              </Button>
            </>
          ) : (
            <>
              {queuedNotice && <Notice>Added to “To send”. Follow the steps below: the buttons do the GitHub work, you do the testing.</Notice>}
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-medium">To send</span>
                <Progress done={review.steps_done.length} />
                <Button variant="secondary" className="ml-auto" onClick={() => setSending(!sending)}>
                  {sending ? 'Hide steps' : 'Continue steps'}
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    if (confirm('Take this fix out of “To send”? It stays approved, and your ticked steps are cleared.'))
                      run(async () => setReview(await api.unqueue(review.id)))
                  }}
                >
                  Remove from queue
                </Button>
              </div>
              {sending && review.fix_version && <SubmitPanel review={review} onChange={setReview} />}
            </>
          )}
        </div>
      )}
      <ErrorBox message={error} />
    </Card>
  )
}

function UserReviewRow({ review }: { review: Review }) {
  return (
    <li className={`flex flex-wrap items-start gap-3 p-4 text-sm ${review.new ? 'bg-teal-50/60 dark:bg-teal-500/10' : ''}`}>
      <ReviewBadge status={review.status} />
      <div className="min-w-0 flex-1 space-y-1">
        <Link to={`/scans/${review.scan_id}`} className="font-medium hover:underline">
          <InlineMarkdown text={review.finding_title} />
        </Link>
        <div className="text-xs text-slate-500 dark:text-slate-400">
          <InlineMarkdown text={review.target_name} /> · {review.fix_version ? `fix v${review.fix_version}` : 'report'} · sent {formatDate(review.created_at)}
        </div>
        {review.admin_note && <Markdown text={review.admin_note} className="text-slate-700 dark:text-slate-300" />}
        {review.status === 'changes_requested' && (
          <Link to={`/scans/${review.scan_id}`} className="text-xs font-medium text-teal-600 hover:underline dark:text-teal-400">
            Revise and resubmit →
          </Link>
        )}
      </div>
      {review.pr_status && <PrStatusBadge status={review.pr_status} />}
      {review.new && <span className="rounded bg-teal-600 px-1.5 py-0.5 text-xs font-medium text-white">New</span>}
    </li>
  )
}

export default function ReviewsPage() {
  const { user } = useAuth()
  const admin = user?.role === 'admin'
  const [reviews, setReviews] = useState<Review[] | null>(null)
  const [params, setParams] = useSearchParams()
  // "To send" opens first; "Waiting" is ?tab=waiting (it shows a red count when fixes are waiting)
  const filter: Tab = params.get('tab') === 'waiting' ? 'pending' : 'send'
  const setFilter = (t: Tab) => setParams(t === 'send' ? {} : { tab: 'waiting' }, { replace: true })
  const [error, setError] = useState<string | null>(null)

  const load = useCallback((first: boolean) => {
    api
      .listReviews()
      .then((list) => {
        setReviews(list) // keeps the "New" highlights for this visit
        if (first) setLoadCount((n) => n + 1)
        if (list.some((r) => r.new)) api.markReviewsSeen().then(() => window.dispatchEvent(new Event(SUBMISSIONS_SEEN)))
      })
      .catch((e: Error) => setError(e.message))
  }, [])
  useEffect(() => {
    load(true)
  }, [load])
  useLive(['reviews'], () => load(false)) // new submissions, decisions, sends - from anyone

  const all = reviews ?? []
  const pending = all.filter((r) => r.status === 'pending')
  const toSend = all.filter(isToSend)
  // Which cards a filter shows is decided when the filter (or the list) is opened, so a card you just acted on
  // (e.g. approved while viewing "Waiting") stays in view with its next step instead of disappearing.
  // Fixes that arrive later (live updates) are added when they belong to the filter.
  const [loadCount, setLoadCount] = useState(0)
  const inFilter = (r: Review) =>
    !admin || (filter === 'send' ? isToSend(r) : r.status === 'pending')
  const frozen = useMemo(
    () => ({ visible: new Set(all.filter(inFilter).map((r) => r.id)), known: new Set(all.map((r) => r.id)) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filter, admin, loadCount],
  )
  const shown = all.filter((r) => frozen.visible.has(r.id) || (!frozen.known.has(r.id) && inFilter(r)))
  const update = (r: Review) => setReviews((list) => (list ?? []).map((x) => (x.id === r.id ? r : x)))

  return (
    <div className="space-y-4">
      <PageHeader
        title={admin ? 'Review queue' : 'My submitted fixes'}
        actions={
          admin && (
            <div className="flex rounded-md ring-1 ring-slate-300 dark:ring-slate-600" role="group" aria-label="Filter">
              {(['send', 'pending'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={`relative px-3 py-1.5 text-sm font-medium first:rounded-l-md last:rounded-r-md ${filter === f ? 'bg-teal-600 text-white' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}
                >
                  {f === 'pending' ? 'Waiting' : `To send (${toSend.length})`}
                  {f === 'pending' && pending.length > 0 && (
                    <span
                      className="absolute -top-2 -right-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-xs font-bold text-white ring-2 ring-white dark:ring-slate-950"
                      aria-label={`${pending.length} waiting for review`}
                    >
                      {pending.length}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )
        }
      >
        {admin
          ? 'Fixes users sent you. Approving a fix opens its pull request automatically - forks, pushes the branch, writes the PR text and opens it. If no GitHub token is set, it waits in “To send” for you to open by hand. You can also send it back with notes, or reject it.'
          : 'Fixes you sent to the admin, and their answers.'}
      </PageHeader>
      <ErrorBox message={error} />
      {reviews === null ? (
        <Card>
          <EmptyState>Loading…</EmptyState>
        </Card>
      ) : shown.length === 0 ? (
        <Card>
          <EmptyState>
            {admin
              ? filter === 'pending'
                ? 'Nothing waiting for review. 🎉'
                : 'Nothing to send. Approve a fix in “Waiting” and click “Send to repository owner” to add it here.'
              : 'You haven’t submitted any fixes yet. Open a scan, generate a fix, and click Submit to admin.'}
          </EmptyState>
        </Card>
      ) : admin ? (
        <div className="space-y-3">
          {shown.map((r) => (
            <AdminReviewCard key={r.id} initial={r} onChanged={update} />
          ))}
        </div>
      ) : (
        <Card>
          <ul className="divide-y divide-slate-200 dark:divide-slate-700">
            {shown.map((r) => (
              <UserReviewRow key={r.id} review={r} />
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}
