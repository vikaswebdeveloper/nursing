import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import Markdown, { InlineMarkdown } from '../components/Markdown'
import { Link } from 'react-router-dom'
import { api, safeHref, type Finding, type Submission } from '../api'
import { Button, Card, EmptyState, ErrorBox, Notice, PageHeader, PrStatusBadge, Spinner, TextArea } from '../components/ui'
import { CopyButton } from '../components/SubmitPanel'
import { SUBMISSIONS_SEEN, downloadText as download } from '../files'
import { formatDate } from '../format'
import { useLive } from '../live'

/** A newer fix version exists than the one in the open pull request: push it to a test branch, test it, then
 *  move the pull request onto it. The manual commands stay available as a fallback. */
function UpdatePrSteps({ sub, finding, onChange }: { sub: Submission; finding: Finding; onChange: (s: Submission) => void }) {
  const latest = finding.fix_versions[finding.fix_versions.length - 1]
  const previous = finding.fix_versions.find((v) => v.number === sub.fix_version)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const working = sub.agent_status !== ''

  // While the Publisher pushes, check on it every couple of seconds.
  const onChangeRef = useRef(onChange)
  useEffect(() => {
    onChangeRef.current = onChange
  })
  useEffect(() => {
    if (!working) return
    const t = setInterval(() => {
      api
        .listSubmissions()
        .then((list) => {
          const fresh = list.find((x) => x.id === sub.id)
          if (fresh) onChangeRef.current(fresh)
        })
        .catch(() => {})
    }, 2000)
    return () => clearInterval(t)
  }, [working, sub.id])

  if (!latest || !previous || (latest.number <= previous.number && !sub.test_branch)) return null

  const run = async (fn: () => Promise<Submission>) => {
    setBusy(true)
    setError(null)
    try {
      onChange(await fn())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  const repoName = sub.head_repo?.split('/')[1] ?? 'repo'
  const oldFile = `fix-v${previous.number}.patch`
  const newFile = `fix-v${latest.number}.patch`
  const steps = `git checkout ${sub.head_branch ?? 'YOUR-BRANCH'}
git apply -R ${oldFile}   # undo v${previous.number}
git apply ${newFile}      # apply v${latest.number}
rm ${oldFile} ${newFile}
git add -A
git commit -m "Address review feedback"
git push`
  const link = 'font-medium text-teal-600 hover:underline dark:text-teal-400'

  return (
    <div className="space-y-3 rounded-md bg-teal-50 p-3 ring-1 ring-teal-200 dark:bg-teal-500/10 dark:ring-teal-500/30">
      <div className="font-medium">
        Revised fix v{sub.test_fix_version ?? latest.number} is ready. Send it to the same pull request
      </div>

      {sub.test_branch ? (
        <>
          <p className="text-slate-600 dark:text-slate-300">
            ✓ v{sub.test_fix_version} is on the test branch{' '}
            <a href={`https://github.com/${sub.head_repo}/tree/${sub.test_branch}`} target="_blank" rel="noreferrer" className={link}>
              {sub.test_branch} ↗
            </a>
            . The pull request hasn’t changed yet. <strong>Test it</strong>, then update the pull request:
          </p>
          <div className="flex items-start gap-2">
            <pre className="scroll-dark min-w-0 flex-1 overflow-x-auto rounded-md px-3 py-2 text-xs bg-slate-50 text-slate-800 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-100 dark:ring-slate-700">{`git clone --branch ${sub.test_branch} https://github.com/${sub.head_repo}.git\ncd ${repoName}`}</pre>
            <CopyButton text={`git clone --branch ${sub.test_branch} https://github.com/${sub.head_repo}.git\ncd ${repoName}`} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy}
              onClick={() => {
                if (confirm(`I tested v${sub.test_fix_version}. Put it in pull request #${sub.pr_number} now?`))
                  run(() => api.updatePullRequest(sub.id))
              }}
            >
              I tested it: update the pull request
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => run(() => api.discardTestBranch(sub.id))}>
              Discard test branch
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-slate-600 dark:text-slate-300">
            Review it on the{' '}
            <Link to={`/scans/${sub.scan_id}`} className={link}>
              scan page
            </Link>
            . The button pushes v{latest.number} to a separate <strong>test branch</strong> on your fork, so you can test it
            before the pull request changes.
          </p>
          <Button
            disabled={busy || working || !sub.head_repo}
            title={sub.head_repo ? undefined : 'Click “Check now” first, so Bug Hunter knows the pull request’s branch'}
            onClick={() => run(() => api.pushVersion(sub.id, latest.number))}
          >
            {working ? <Spinner /> : null}
            {working ? 'Pushing…' : `Push v${latest.number} to a test branch`}
          </Button>
        </>
      )}

      <ErrorBox message={error || sub.agent_error} />
      {sub.agent_log && (
        <details open={working} className="rounded-md bg-white px-3 py-2 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
          <summary className="cursor-pointer text-xs font-medium text-slate-600 dark:text-slate-400">What it did</summary>
          <pre className="mt-2 max-h-48 overflow-auto text-xs whitespace-pre-wrap text-slate-700 dark:text-slate-300">{sub.agent_log.trim()}</pre>
        </details>
      )}

      {!sub.test_branch && latest.number > previous.number && (
        <details className="text-xs">
          <summary className="cursor-pointer text-slate-500 dark:text-slate-400">Prefer doing it by hand?</summary>
          <div className="mt-2 space-y-2">
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => download(oldFile, previous.diff)}>
                ⬇ {oldFile} (in the PR now)
              </Button>
              <Button variant="secondary" onClick={() => download(newFile, latest.diff)}>
                ⬇ {newFile} (revised)
              </Button>
            </div>
            <div className="flex items-start gap-2">
              <pre className="scroll-dark min-w-0 flex-1 overflow-x-auto rounded-md px-3 py-2 text-xs bg-slate-50 text-slate-800 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-100 dark:ring-slate-700">{steps}</pre>
              <CopyButton text={steps} />
            </div>
            <Button variant="secondary" onClick={() => run(() => api.setFixVersion(sub.id, latest.number))}>
              I pushed v{latest.number}
            </Button>
          </div>
        </details>
      )}
    </div>
  )
}

function SubmissionCard({ initial, onRemoved }: { initial: Submission; onRemoved: () => void }) {
  const [sub, setSub] = useState(initial)
  // The list was reloaded (live update): take the new data, keep what's open or being typed.
  const [lastInitial, setLastInitial] = useState(initial)
  if (initial !== lastInitial) {
    setLastInitial(initial)
    setSub(initial)
  }
  const [finding, setFinding] = useState<Finding | null>(null)
  const [notes, setNotes] = useState('')
  const [showRevise, setShowRevise] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const loadFinding = useCallback(() => {
    api.getFinding(sub.finding_id).then(setFinding).catch(() => {})
  }, [sub.finding_id])
  useEffect(loadFinding, [loadFinding])

  // While a revised fix is being written, check every few seconds.
  const revising = finding?.fix_status === 'running'
  useEffect(() => {
    if (!revising) return
    const t = setInterval(loadFinding, 3000)
    return () => clearInterval(t)
  }, [revising, loadFinding])

  const act = async (fn: () => Promise<Submission | void>, done?: string) => {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const r = await fn()
      if (r) setSub(r)
      if (done) setNotice(done)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  const revise = (e: FormEvent) => {
    e.preventDefault()
    act(async () => {
      const r = await api.reviseSubmission(sub.id, notes)
      setShowRevise(false)
      setNotes('')
      loadFinding()
      return r
    })
  }

  const remove = () => {
    if (!confirm(`Stop tracking ${sub.repo_full_name}#${sub.pr_number}? Nothing changes on GitHub.`)) return
    act(async () => {
      await api.deleteSubmission(sub.id)
      onRemoved()
    })
  }

  const highlight = initial.has_update ? 'ring-2 ring-teal-400 dark:ring-teal-500' : ''

  return (
    <Card className={`space-y-3 p-4 text-sm ${highlight}`}>
      <div className="flex flex-wrap items-start gap-2">
        <PrStatusBadge status={sub.status} />
        {initial.has_update && (
          <span className="rounded bg-teal-600 px-1.5 py-0.5 text-xs font-medium text-white">Updated</span>
        )}
        <div className="min-w-0 flex-1">
          <a href={safeHref(sub.pr_url)} target="_blank" rel="noreferrer" className="font-medium hover:underline">
            {sub.pr_title || `${sub.repo_full_name}#${sub.pr_number}`}
          </a>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {sub.repo_full_name}#{sub.pr_number} · fix v{sub.fix_version ?? '?'} · for{' '}
            <Link to={`/scans/${sub.scan_id}`} className="hover:underline">
              <InlineMarkdown text={sub.finding_title} />
            </Link>
          </div>
        </div>
      </div>

      {/* What to do next */}
      {sub.status === 'open' && (
        <p className="text-slate-600 dark:text-slate-400">
          Waiting for the maintainers. Answer their review comments on GitHub; if they ask for code changes, use{' '}
          <strong>Revise fix</strong> to get a new version, then push it to the pull request with a button.
        </p>
      )}
      {sub.status === 'closed' && (
        <p className="text-slate-600 dark:text-slate-400">
          Closed without merging{sub.decided_at ? ` on ${formatDate(sub.decided_at)}` : ''}. Read the comments below. If
          the fix can be improved, use <strong>Revise fix</strong>, then open a new pull request with the new version
          from the{' '}
          <Link to={`/scans/${sub.scan_id}`} className="text-teal-600 hover:underline dark:text-teal-400">
            scan page
          </Link>
          .
        </p>
      )}
      {sub.status === 'merged' && (
        <p className="text-slate-600 dark:text-slate-400">
          Merged{sub.decided_at ? ` on ${formatDate(sub.decided_at)}` : ''}. 🎉
        </p>
      )}

      {sub.status === 'open' && finding && (
        <UpdatePrSteps sub={sub} finding={finding} onChange={setSub} />
      )}
      {revising && (
        <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
          <Spinner /> The Fixer is writing a revised fix from the review…
        </div>
      )}
      {sub.status === 'closed' && finding && !revising && finding.fix_version && sub.fix_version && finding.fix_version > sub.fix_version && (
        <Notice>
          Revised fix v{finding.fix_version} is ready.{' '}
          <Link to={`/scans/${sub.scan_id}`} className="font-medium underline">
            Review it and submit a new pull request →
          </Link>
        </Notice>
      )}

      {sub.feedback && (
        <details className="rounded-md bg-slate-50 px-3 py-2 ring-1 ring-slate-200 dark:bg-slate-800/60 dark:ring-slate-700">
          <summary className="font-medium">
            Review comments ({sub.feedback_count})
          </summary>
          <div className="mt-2 max-h-72 overflow-auto">
            <Markdown text={sub.feedback} className="text-xs text-slate-700 dark:text-slate-300" />
          </div>
        </details>
      )}

      {showRevise && (
        <form onSubmit={revise} className="space-y-2">
          <TextArea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={
              sub.feedback
                ? 'Optional: anything to add to the maintainers’ review'
                : 'No review comments yet - describe what should change'
            }
            aria-label="Notes for the Fixer"
          />
          <div className="flex gap-2">
            <Button type="submit" disabled={busy || (!sub.feedback && !notes.trim())}>
              Write revised fix
            </Button>
            <Button type="button" variant="ghost" onClick={() => setShowRevise(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      <ErrorBox message={error || sub.check_error} />
      {notice && <Notice>{notice}</Notice>}

      <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
        <Button variant="secondary" disabled={busy} onClick={() => act(() => api.checkSubmission(sub.id))}>
          {busy ? <Spinner /> : null} Check now
        </Button>
        {sub.status !== 'merged' && !showRevise && (
          <Button variant="secondary" disabled={busy || revising} onClick={() => setShowRevise(true)}>
            Revise fix
          </Button>
        )}
        <span className="flex-1 text-xs text-slate-500 dark:text-slate-400">
          {sub.last_checked_at ? `Checked ${formatDate(sub.last_checked_at)}` : 'Not checked yet'}
          {sub.status === 'open' && ' · checked every hour'}
        </span>
        <Button variant="danger" disabled={busy} onClick={remove}>
          Stop tracking
        </Button>
      </div>
    </Card>
  )
}

export default function SubmissionsPage() {
  const [subs, setSubs] = useState<Submission[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    api
      .listSubmissions()
      .then((list) => {
        setSubs(list) // keeps the "Updated" highlights for this visit
        if (list.some((s) => s.has_update)) {
          api.markSubmissionsSeen().then(() => window.dispatchEvent(new Event(SUBMISSIONS_SEEN)))
        }
      })
      .catch((e: Error) => setError(e.message))
  }, [])
  useEffect(load, [load])
  useLive(['submissions'], load)

  const counts = (subs ?? []).reduce<Record<string, number>>((acc, s) => ({ ...acc, [s.status]: (acc[s.status] ?? 0) + 1 }), {})

  return (
    <div className="space-y-4">
      <PageHeader title="Pull requests">
        Approved fixes you sent to repository owners as pull requests. Bug Hunter checks each open pull request every
        hour.
        {subs && subs.length > 0 && (
          <span className="block text-xs">
            {counts.open ?? 0} open · {counts.merged ?? 0} merged · {counts.closed ?? 0} closed
          </span>
        )}
      </PageHeader>
      <ErrorBox message={error} />
      {subs === null ? (
        <Card>
          <EmptyState>Loading…</EmptyState>
        </Card>
      ) : subs.length === 0 ? (
        <Card>
          <EmptyState>
            No pull requests yet. Approve a fix in the <Link to="/reviews">Review queue</Link> (or open one of your own
            scans) and click <strong>Send to repository owner</strong> / <strong>Submit to owner</strong> for step-by-step
            instructions.
          </EmptyState>
        </Card>
      ) : (
        <div className="space-y-3">
          {subs.map((s) => (
            <SubmissionCard key={s.id} initial={s} onRemoved={() => setSubs(subs.filter((x) => x.id !== s.id))} />
          ))}
        </div>
      )}
    </div>
  )
}
