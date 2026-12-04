// Sending a fix to the repository's owner as a GitHub pull request, one button per step.
// The Publisher does the GitHub work (fork, branch, push, pull request); the admin does the testing.
import Markdown from './Markdown'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { api, safeHref, type GitHubAccount, type Review, type SubmissionKit } from '../api'
import { copyText, downloadText } from '../files'
import { Button, ErrorBox, Input, Spinner, TextArea } from './ui'
import { localLogTimes } from '../format'
import { useLive } from '../live'

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      type="button"
      variant="secondary"
      className="shrink-0 px-2 py-1 text-xs"
      onClick={async () => {
        await copyText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      }}
    >
      {copied ? '✓ Copied' : label}
    </Button>
  )
}

function Code({ children }: { children: string }) {
  return (
    <div className="flex items-start gap-2">
      <pre className="scroll-dark min-w-0 flex-1 overflow-x-auto rounded-md px-3 py-2 text-xs bg-slate-50 text-slate-800 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-100 dark:ring-slate-700">{children}</pre>
      <CopyButton text={children} />
    </div>
  )
}

export const SEND_STEPS = 5
const POLL_MS = 2000
const link = 'font-medium text-teal-600 hover:underline dark:text-teal-400'
const muted = 'text-slate-600 dark:text-slate-400'

function Step({
  n,
  title,
  done,
  who,
  onToggle,
  children,
}: {
  n: number
  title: string
  done: boolean
  who: 'you' | 'agent'
  onToggle?: () => void
  children: ReactNode
}) {
  const circle = `flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ring-1 transition-colors ${
    done
      ? 'bg-green-600 text-white ring-green-600'
      : 'bg-white text-slate-500 ring-slate-300 dark:bg-slate-900 dark:text-slate-400 dark:ring-slate-600'
  }`
  return (
    <li className="flex gap-3">
      {onToggle ? (
        <button
          type="button"
          role="checkbox"
          aria-checked={done}
          aria-label={`Step ${n}: ${title}`}
          onClick={onToggle}
          className={`${circle} hover:ring-teal-400`}
          title={done ? 'Done - click to undo' : 'Mark as done'}
        >
          {done ? '✓' : n}
        </button>
      ) : (
        <span className={circle}>{done ? '✓' : n}</span>
      )}
      <div className="min-w-0 flex-1 space-y-2 pb-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{title}</span>
          <span
            className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
              who === 'agent'
                ? 'bg-teal-100 text-teal-700 dark:bg-teal-500/20 dark:text-teal-300'
                : 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
            }`}
          >
            {who === 'agent' ? 'Button' : 'You'}
          </span>
        </div>
        {children}
      </div>
    </li>
  )
}

type Lang = 'python' | 'node' | 'go' | 'other'

function langOf(path: string): Lang {
  if (/\.py$/i.test(path)) return 'python'
  if (/\.(m?[jt]sx?|cjs)$/i.test(path)) return 'node'
  if (/\.go$/i.test(path)) return 'go'
  return 'other'
}

const SETUP: Record<Lang, { label: string; install: string; test: string }> = {
  python: {
    label: 'Python',
    install:
      'python -m venv .venv\n# Linux/macOS: source .venv/bin/activate    Windows: .venv\\Scripts\\Activate.ps1\npip install -r requirements.txt   # or: pip install -e .   (see the README)\npip install pytest',
    test: 'python -m pytest -q',
  },
  node: { label: 'Node.js', install: 'npm ci        # or: npm install', test: 'npm test' },
  go: { label: 'Go', install: 'go mod download', test: 'go test ./...' },
  other: { label: 'this project', install: '# install as the README says', test: '# run the tests as the README says' },
}

/** Step 3: how to test the fix by hand, before any pull request goes out. */
function HowToTest({ review }: { review: Review }) {
  const lang = langOf(review.file_path)
  const setup = SETUP[lang]
  return (
    <details className="rounded-md bg-white px-3 py-2 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
      <summary className="cursor-pointer text-sm font-medium text-teal-700 dark:text-teal-300">
        How to test it yourself ({setup.label}, from the fixed file <code>{review.file_path}</code>)
      </summary>
      <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm">
        <li>
          <strong>Install the project</strong> in the folder you just cloned:
          <Code>{setup.install}</Code>
        </li>
        <li>
          <strong>Run all its tests on the fix branch.</strong> They should pass (or fail exactly as they did before the
          fix: compare with “Run tests” on the finding, if you ran it). If the Tester added regression tests (“Add
          test”), they are in this branch too and run with the rest.
          <Code>{setup.test}</Code>
        </li>
        <li>
          <strong>See the bug on the original code</strong>, so you know what “fixed” looks like. Switch to the branch the
          fix starts from and try what the finding describes (its “What’s wrong” and “Evidence”):
          <Code>{`git fetch origin ${review.base_branch ?? 'main'}\ngit checkout origin/${review.base_branch ?? 'main'}\n${setup.test}`}</Code>
        </li>
        <li>
          <strong>Confirm it’s gone with the fix</strong>: go back to the fix branch and try the same thing again.
          <Code>{`git checkout ${review.branch}`}</Code>
        </li>
        <li>
          <strong>Read the change</strong>: only the fix (and its tests) should be in it, nothing unrelated.
          <Code>{`git diff origin/${review.base_branch ?? 'main'}...${review.branch}`}</Code>
        </li>
        <li>
          <strong>Write what you did</strong> below, in plain words (which commands, what you tried, what happened). It
          becomes “How I tested it” in the pull request. If something fails, don’t continue: ask for a revised fix
          instead.
        </li>
      </ol>
    </details>
  )
}

function AgentLog({ log, working, started }: { log: string; working: boolean; started: string | null }) {
  if (!log) return null
  return (
    <details open={working} className="rounded-md bg-white px-3 py-2 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
      <summary className="cursor-pointer text-xs font-medium text-slate-600 dark:text-slate-400">What it did</summary>
      <pre className="mt-2 max-h-48 overflow-auto text-xs whitespace-pre-wrap text-slate-700 dark:text-slate-300">{localLogTimes(log.trim(), started)}</pre>
    </details>
  )
}

/** Steps to send an approved fix in "To send". `onChange` gets every update of the review. */
export default function SubmitPanel({ review, onChange }: { review: Review; onChange: (r: Review) => void }) {
  return <PullRequestSteps review={review} onChange={onChange} />
}

function PullRequestSteps({ review, onChange }: { review: Review; onChange: (r: Review) => void }) {
  const [kit, setKit] = useState<SubmissionKit | null>(null)
  const [account, setAccount] = useState<GitHubAccount | null>(null)
  const [notes, setNotes] = useState(review.testing_notes)
  const [title, setTitle] = useState(review.pr_title)
  const [body, setBody] = useState(review.pr_body)
  const [prUrl, setPrUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (review.fix_version) api.submissionKit(review.finding_id, review.fix_version).then(setKit).catch((e: Error) => setError(e.message))
    api.githubAccount().then(setAccount).catch(() => {})
  }, [review.finding_id, review.fix_version])

  // New text from the PR Writer (or a save) replaces what's in the boxes.
  const [shown, setShown] = useState({ title: review.pr_title, body: review.pr_body })
  if (shown.title !== review.pr_title || shown.body !== review.pr_body) {
    setShown({ title: review.pr_title, body: review.pr_body })
    setTitle(review.pr_title)
    setBody(review.pr_body)
  }

  // While the Publisher works, check on it every couple of seconds.
  const working = review.agent_status !== ''
  const onChangeRef = useRef(onChange)
  useEffect(() => {
    onChangeRef.current = onChange
  })
  useLive([`review:${review.id}`], () => {
    api.getReview(review.id).then((r) => onChangeRef.current(r)).catch(() => {})
  })
  useEffect(() => {
    if (!working) return
    const t = setInterval(() => api.getReview(review.id).then((r) => onChangeRef.current(r)).catch(() => {}), POLL_MS)
    return () => clearInterval(t)
  }, [working, review.id])

  const run = async (fn: () => Promise<Review>) => {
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

  const done = (n: number) => review.steps_done.includes(n)
  const pushed = !!review.head_sha
  const tested = !!review.tested_at
  const hasText = !!review.pr_title.trim() && !!review.pr_body.trim()
  const textDirty = title !== review.pr_title || body !== review.pr_body
  const repoName = review.fork_repo?.split('/')[1] ?? 'repo'
  const upstream = review.repo_url.replace('https://github.com/', '')
  const noToken = account && !account.configured
  const disabled = busy || working

  const trackByHand = (e: FormEvent) => {
    e.preventDefault()
    run(async () => {
      await api.addSubmission(review.finding_id, prUrl.trim(), review.fix_version ?? undefined)
      return api.getReview(review.id)
    })
  }

  return (
    <div className="space-y-4 rounded-lg bg-slate-50 p-4 ring-1 ring-slate-200 dark:bg-slate-800/50 dark:ring-slate-700">
      <div className="space-y-1">
        <h4 className="font-semibold">Send fix v{review.fix_version} to the repository owner</h4>
        <p className={muted}>
          The buttons do the GitHub work from your account: fork, branch, push, and the pull request. You do the
          testing. Nothing is sent to the repository owner until you click <strong>Open pull request</strong>.
        </p>
        {account?.login && (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Acting as{' '}
            <a href={`https://github.com/${account.login}`} target="_blank" rel="noreferrer" className={link}>
              @{account.login}
            </a>{' '}
            on GitHub ·{' '}
            <Link to="/profile/github" className={link}>
              change
            </Link>
          </p>
        )}
      </div>
      {noToken && (
        <div className="rounded-md bg-red-50 px-3 py-2 text-red-900 ring-1 ring-red-200 dark:bg-red-500/10 dark:text-red-200 dark:ring-red-500/30">
          <strong>Connect GitHub first.</strong> Add a token on the{' '}
          <Link to="/profile/github" className="underline">
            GitHub account
          </Link>{' '}
          page (in the menu under your name).
        </div>
      )}
      {account?.error && <ErrorBox message={account.error} />}

      <ol className="space-y-5">
        <Step
          n={1}
          title="Check how to contribute"
          who="you"
          done={done(1)}
          onToggle={() => {
            const next = done(1) ? [] : [1]
            onChange({ ...review, steps_done: [...review.steps_done.filter((x) => x !== 1), ...next].sort((a, b) => a - b) })
            api.saveSendSteps(review.id, next).then(onChange).catch((e: Error) => setError(e.message))
          }}
        >
          <p className={muted}>
            {kit?.issue_url ? (
              <>
                Open{' '}
                <a href={safeHref(kit.issue_url)} target="_blank" rel="noreferrer" className={link}>
                  issue #{kit.issue_number}
                </a>{' '}
                for context.
              </>
            ) : (
              'Check the repository’s CONTRIBUTING guide, if any.'
            )}
          </p>
        </Step>

        <Step n={2} title="Fork the repository and push the fix to a branch" who="agent" done={done(2)}>
          <p className={muted}>
            Forks {upstream} to your GitHub account, clones it, makes a new branch, applies the fix, commits and pushes
            the branch to your fork. No pull request is opened yet.
          </p>
          {pushed && review.fork_repo && review.branch && (
            <p className="text-slate-700 dark:text-slate-300">
              ✓ Pushed to{' '}
              <a href={`https://github.com/${review.fork_repo}/tree/${review.branch}`} target="_blank" rel="noreferrer" className={link}>
                {review.fork_repo} · {review.branch} ↗
              </a>{' '}
              ·{' '}
              <a
                href={`https://github.com/${review.fork_repo}/commit/${review.head_sha}`}
                target="_blank"
                rel="noreferrer"
                className={link}
              >
                see the change ↗
              </a>
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={pushed ? 'secondary' : 'primary'}
              disabled={disabled || !!noToken}
              onClick={() => {
                if (pushed && !confirm('Push the fix again to a new branch? You’ll need to test the new branch too.')) return
                run(() => api.pushBranch(review.id))
              }}
            >
              {review.agent_status === 'pushing' ? <Spinner /> : null}
              {review.agent_status === 'pushing' ? 'Working…' : pushed ? 'Push again (new branch)' : 'Fork & push the fix'}
            </Button>
          </div>
        </Step>

        <Step n={3} title="Test it yourself" who="you" done={done(3)}>
          {!pushed ? (
            <p className={muted}>After step 2, get the branch on your computer and test it here.</p>
          ) : (
            <>
              <p className={muted}>Get the branch, run the project’s tests (see its README), and try the fix by hand:</p>
              <Code>{`git clone --branch ${review.branch} https://github.com/${review.fork_repo}.git\ncd ${repoName}`}</Code>
              <HowToTest review={review} />
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Want to add a test or change something? Commit it on this branch and <code>git push</code>. It will be part
                of the pull request.
              </p>
              {tested ? (
                <div className="space-y-1">
                  <p className="text-slate-700 dark:text-slate-300">✓ Tested. Your notes:</p>
                  <blockquote className="rounded-md border-l-4 border-green-400 bg-white px-3 py-2 dark:bg-slate-900">
                    <Markdown text={review.testing_notes} />
                  </blockquote>
                  <Button variant="ghost" disabled={disabled} onClick={() => run(() => api.markTested(review.id, false))}>
                    Undo
                  </Button>
                </div>
              ) : (
                <div className="space-y-2">
                  <TextArea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={3}
                    placeholder="How did you test it? For example: Ran npm test, all tests pass. Tried logging in with a wrong password, and it is now refused."
                    aria-label="How you tested it"
                  />
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Your notes go into the pull request under “How I tested it”. The AI only rewrites what you write here.
                  </p>
                  <Button disabled={disabled || !notes.trim()} onClick={() => run(() => api.markTested(review.id, true, notes))}>
                    I tested it ✓
                  </Button>
                </div>
              )}
            </>
          )}
        </Step>

        <Step n={4} title="Write the pull request text" who="agent" done={done(4)}>
          <p className={muted}>
            The PR Writer writes the title and description in plain, easy English. Read it and change anything you like.
          </p>
          <Button
            variant={hasText ? 'secondary' : 'primary'}
            disabled={disabled || !tested}
            title={tested ? undefined : 'Test the fix first'}
            onClick={() => {
              if (hasText && !confirm('Write the text again? Your changes to it will be replaced.')) return
              run(() => api.writePrText(review.id))
            }}
          >
            {review.agent_status === 'writing' ? <Spinner /> : null}
            {review.agent_status === 'writing' ? 'Writing…' : hasText ? 'Write it again' : 'Write PR text'}
          </Button>
          {(hasText || title || body) && (
            <div className="space-y-2">
              <Input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Pull request title" maxLength={300} />
              <TextArea value={body} onChange={(e) => setBody(e.target.value)} rows={14} aria-label="Pull request description" />
              {body.trim() && (
                <details className="rounded-md bg-white px-3 py-2 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
                  <summary className="cursor-pointer text-xs font-medium text-slate-600 dark:text-slate-400">
                    Preview (how it looks on GitHub)
                  </summary>
                  <div className="mt-2 space-y-2">
                    <div className="font-semibold">{title}</div>
                    <Markdown text={body} className="text-slate-700 dark:text-slate-300" />
                  </div>
                </details>
              )}
              {textDirty && (
                <div className="flex gap-2">
                  <Button disabled={disabled || !title.trim() || !body.trim()} onClick={() => run(() => api.savePrText(review.id, title, body))}>
                    Save changes
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setTitle(review.pr_title)
                      setBody(review.pr_body)
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              )}
            </div>
          )}
        </Step>

        <Step n={5} title="Open the pull request" who="agent" done={done(5)}>
          <p className={muted}>
            Opens the pull request from your fork’s branch to{' '}
            <a href={safeHref(review.repo_url)} target="_blank" rel="noreferrer" className={link}>
              {upstream}
            </a>{' '}
            ({review.base_branch ?? 'its main branch'}). Bug Hunter then checks it every hour and tells you when it’s
            merged, closed, or gets review comments.
          </p>
          <Button
            disabled={disabled || !pushed || !tested || !hasText || textDirty}
            title={textDirty ? 'Save your changes to the text first' : !(pushed && tested && hasText) ? 'Finish steps 2–4 first' : undefined}
            onClick={() => {
              if (!confirm(`Open a public pull request on ${upstream}${account?.login ? ` as @${account.login}` : ''}?`)) return
              run(() => api.openPullRequest(review.id))
            }}
          >
            Open pull request
          </Button>
          <details className="text-xs">
            <summary className="cursor-pointer text-slate-500 dark:text-slate-400">Opened it yourself, or prefer doing it by hand?</summary>
            <div className="mt-2 space-y-2">
              {kit?.patch && (
                <Button type="button" variant="secondary" onClick={() => downloadText(kit.patch_filename, kit.patch)}>
                  ⬇ Download {kit.patch_filename}
                </Button>
              )}
              <form onSubmit={trackByHand} className="flex flex-wrap gap-2">
                <div className="min-w-60 flex-1">
                  <Input
                    required
                    value={prUrl}
                    onChange={(e) => setPrUrl(e.target.value)}
                    placeholder={`${review.repo_url}/pull/123`}
                    aria-label="Pull request link"
                  />
                </div>
                <Button type="submit" variant="secondary" disabled={disabled}>
                  Track this pull request
                </Button>
              </form>
            </div>
          </details>
        </Step>
      </ol>
      {review.agent_error && <ErrorBox message={review.agent_error} />}
      <AgentLog log={review.agent_log} working={working} started={review.queued_at ?? review.created_at} />
      <ErrorBox message={error} />
    </div>
  )
}
