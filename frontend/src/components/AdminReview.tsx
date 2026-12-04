// A normal user's side of "Submit to admin": the form, and the admin's answer.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, type Finding, type Review, type ReviewStatus } from '../api'
import { Button, ErrorBox, Spinner, TextArea } from './ui'
import Markdown from './Markdown'

const reviewStyles: Record<ReviewStatus, [string, string]> = {
  pending: ['Waiting for admin', 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'],
  approved: ['Approved ✓', 'bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-300'],
  changes_requested: ['Changes requested', 'bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-300'],
  rejected: ['Rejected ✕', 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300'],
}

export function ReviewBadge({ status }: { status: ReviewStatus }) {
  const [label, style] = reviewStyles[status]
  return <span className={`rounded px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ${style}`}>{label}</span>
}

export function isOpenReview(r: Review | undefined) {
  return r?.status === 'pending' || r?.status === 'approved'
}

/** Form shown after clicking "Submit to admin". */
export function SubmitToAdminForm({
  finding,
  version,
  onDone,
  onCancel,
}: {
  finding: Finding
  version: number | null // the fix version to submit
  onDone: (r: Review) => void
  onCancel: () => void
}) {
  const [note, setNote] = useState('')
  const formRef = useRef<HTMLFormElement>(null)
  // Once, when it opens. Braces matter: scrollIntoView returns a Promise in newer browsers, and an effect that
  // returns anything but a cleanup function crashes React ("destroy is not a function": a blank page).
  useEffect(() => {
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const send = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onDone(await api.submitToAdmin(finding.id, version, note.trim()))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      ref={formRef}
      onSubmit={send}
      className="menu-enter space-y-2 rounded-lg bg-teal-50 p-4 ring-1 ring-teal-200 dark:bg-teal-500/10 dark:ring-teal-500/30"
    >
      <h4 className="font-semibold">{version === null ? 'Send this report to the admin' : `Send fix v${version} to the admin`}</h4>
      <p className="text-slate-600 dark:text-slate-400">
        The admin reviews it and, if approved, sends it to the repository owner. You’ll get a notification with their
        answer.
      </p>
      <TextArea
        autoFocus
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Optional note for the admin - e.g. how you tested it"
        aria-label="Note for the admin"
      />
      <ErrorBox message={error} />
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy && <Spinner />} Send to admin
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

/** The latest submission to the admin and what to do next. */
export function AdminReviewStatus({
  finding,
  onChange,
  onResubmit,
}: {
  finding: Finding
  onChange: () => void
  onResubmit: () => void
}) {
  const review = finding.admin_reviews[finding.admin_reviews.length - 1]
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!review) return null

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
      onChange()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  const newer = (finding.fix_version ?? 0) > (review.fix_version ?? 0)
  const revising = finding.fix_status === 'running'

  return (
    <div className="space-y-2 rounded-lg p-4 ring-1 ring-slate-200 dark:ring-slate-700">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">Submitted to admin</h3>
        <ReviewBadge status={review.status} />
        <span className="text-xs text-slate-500 dark:text-slate-400">{review.fix_version ? `fix v${review.fix_version}` : 'fix'}</span>
      </div>

      {review.status === 'pending' && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="flex-1 text-slate-600 dark:text-slate-400">The admin hasn’t reviewed it yet.</p>
          <Button variant="secondary" disabled={busy} onClick={() => act(() => api.withdrawReview(review.id))}>
            Withdraw
          </Button>
        </div>
      )}
      {review.status === 'approved' && (
        <p className="text-slate-600 dark:text-slate-400">
          {review.pr_status
            ? 'The admin sent it to the repository owner - see the pull request below.'
            : 'The admin will send it to the repository owner.'}
        </p>
      )}
      {(review.status === 'changes_requested' || review.status === 'rejected') && review.admin_note && (
        <blockquote className="rounded-md border-l-4 border-slate-300 bg-slate-50 px-3 py-2 whitespace-pre-wrap dark:border-slate-600 dark:bg-slate-800/60">
          <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
            {review.status === 'rejected' ? 'Reason' : 'What to change'}
          </span>
          <Markdown text={review.admin_note} />
        </blockquote>
      )}
      {review.status === 'changes_requested' && (
        <div className="space-y-2">
          {revising ? (
            <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
              <Spinner /> The Fixer is writing a revised fix from the admin’s notes…
            </div>
          ) : newer ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex-1 text-slate-600 dark:text-slate-400">
                Fix v{finding.fix_version} is ready. Check it above, then send it back.
              </span>
              <Button onClick={onResubmit}>Submit v{finding.fix_version} to admin</Button>
            </div>
          ) : (
            <>
              <TextArea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional: extra instructions for the Fixer"
                aria-label="Notes for the Fixer"
              />
              <Button disabled={busy} onClick={() => act(() => api.reviseReview(review.id, notes))}>
                Revise fix with the admin’s notes
              </Button>
            </>
          )}
        </div>
      )}
      {review.status === 'rejected' && (
        <Button variant="secondary" onClick={onResubmit}>
          Submit {newer ? `v${finding.fix_version}` : 'again'}
        </Button>
      )}
      <ErrorBox message={error} />
    </div>
  )
}
