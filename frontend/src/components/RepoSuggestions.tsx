// Repository suggestions. Only the admin adds repositories, so users suggest them (a link and why);
// the admin accepts (which adds the repository) or rejects with a reason.
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, safeHref, type RepoSuggestion } from '../api'
import { formatDate } from '../format'
import { Button, Card, ErrorBox, Input, Label, Notice, TextArea } from './ui'
import Markdown, { InlineMarkdown } from './Markdown'
import { useLive } from '../live'

const STATUS: Record<RepoSuggestion['status'], string> = {
  pending: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
  accepted: 'bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-300',
  rejected: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
}
const LABEL: Record<RepoSuggestion['status'], string> = { pending: 'Waiting', accepted: 'Added', rejected: 'Not added' }

function StatusChip({ status }: { status: RepoSuggestion['status'] }) {
  return <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${STATUS[status]}`}>{LABEL[status]}</span>
}

/** What the link check found: shown so the admin can judge the repository at a glance. */
function RepoFacts({ s }: { s: RepoSuggestion }) {
  const i = s.repo_info ?? {}
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
      <span className="font-medium text-green-700 dark:text-green-400" title="Checked: it is a real, public repository">
        ✓ Verified repository
      </span>
      {i.language && <span>{i.language}</span>}
      {typeof i.stars === 'number' && <span>★ {i.stars.toLocaleString()}</span>}
      {i.fork && <span>Fork</span>}
      {i.archived && <span className="font-medium text-amber-700 dark:text-amber-400">Archived (read-only)</span>}
      {i.description && <span className="basis-full text-slate-600 dark:text-slate-300"><InlineMarkdown text={i.description} /></span>}
    </div>
  )
}

function useSuggestions() {
  const [items, setItems] = useState<RepoSuggestion[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    api.listSuggestions().then(setItems).catch((e: Error) => setError(e.message))
  }, [])
  useEffect(load, [load])
  useLive(['suggestions'], load)
  return { items, error, setError, load }
}

/** For normal users: the form, and their own suggestions with the admin's answers. */
export function SuggestRepo() {
  const { items, error, setError, load } = useSuggestions()
  const [url, setUrl] = useState('')
  const [details, setDetails] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await api.suggestRepo({ url: url.trim(), details: details.trim() })
      setUrl('')
      setDetails('')
      setNotice('Checked: it’s a real repository. Thanks! The admin will look at it.')
      load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send the suggestion')
    } finally {
      setBusy(false)
    }
  }

  const withdraw = async (s: RepoSuggestion) => {
    if (!confirm('Take back this suggestion?')) return
    try {
      await api.deleteSuggestion(s.id)
      load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not take it back')
    }
  }

  return (
    <Card className="p-4" >
      <form id="suggest" onSubmit={submit} className="space-y-3 scroll-mt-20">
        <div>
          <h2 className="font-semibold">Suggest a repository</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Only the admin adds repositories. Know one worth scanning? Send the link and why. Bug Hunter first checks
            that it’s a real, public repository, then the admin decides.
          </p>
        </div>
        <label className="block">
          <Label>Repository link</Label>
          <Input required maxLength={500} placeholder="https://github.com/owner/project" value={url} onChange={(e) => setUrl(e.target.value)} />
        </label>
        <label className="block">
          <Label hint="(optional)">Details</Label>
          <TextArea
            rows={3}
            maxLength={5000}
            placeholder="Why it's worth scanning: the kind of bugs you expect, the part to focus on…"
            value={details}
            onChange={(e) => setDetails(e.target.value)}
          />
        </label>
        <ErrorBox message={error} />
        {notice && <Notice>{notice}</Notice>}
        <Button type="submit" disabled={busy || !url.trim()}>
          {busy ? 'Checking the link…' : 'Check and send'}
        </Button>
      </form>

      {items && items.length > 0 && (
        <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-700">
          <h3 className="mb-2 text-sm font-semibold">Your suggestions</h3>
          <ul className="space-y-2">
            {items.map((s) => (
              <li key={s.id} className="text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusChip status={s.status} />
                  <span className="min-w-0 truncate font-mono text-xs">{s.url}</span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">{formatDate(s.created_at)}</span>
                  {s.status === 'pending' && (
                    <button type="button" onClick={() => withdraw(s)} className="text-xs text-slate-500 hover:underline dark:text-slate-400">
                      Take back
                    </button>
                  )}
                </div>
                {s.admin_note && <div className="mt-0.5 flex gap-1 text-slate-600 dark:text-slate-300"><span>Admin:</span><Markdown text={s.admin_note} /></div>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  )
}

/** For the admin: suggestions from users, waiting ones first. */
export function SuggestionInbox({ onAccepted }: { onAccepted: () => void }) {
  const { items, error, setError, load } = useSuggestions()
  const [rejecting, setRejecting] = useState<number | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<number | null>(null)
  const [showDone, setShowDone] = useState(false)

  const act = async (id: number, fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(id)
    setError(null)
    try {
      await fn()
      setRejecting(null)
      setNote('')
      load()
      after?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save')
    } finally {
      setBusy(null)
    }
  }

  if (!items || items.length === 0) return error ? <ErrorBox message={error} /> : null
  const pending = items.filter((s) => s.status === 'pending')
  const shown = showDone ? items : pending

  return (
    <Card className="p-4">
      <div id="suggestions" className="flex scroll-mt-20 flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">
          Suggestions from users{' '}
          {pending.length > 0 && (
            <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
              {pending.length} waiting
            </span>
          )}
        </h2>
        {items.length > pending.length && (
          <button type="button" className="text-sm text-teal-600 hover:underline dark:text-teal-300" onClick={() => setShowDone(!showDone)}>
            {showDone ? 'Hide answered' : `Show answered (${items.length - pending.length})`}
          </button>
        )}
      </div>
      <ErrorBox message={error} />
      {shown.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Nothing waiting.</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-200 dark:divide-slate-700">
          {shown.map((s) => (
            <li key={s.id} className="space-y-2 py-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <StatusChip status={s.status} />
                <a href={safeHref(s.url)} target="_blank" rel="noreferrer noopener" className="min-w-0 truncate font-medium text-teal-600 hover:underline dark:text-teal-300">
                  {s.url}
                </a>
                {s.already_added && (
                  <span className="rounded bg-sky-100 px-1.5 py-0.5 text-xs text-sky-800 dark:bg-sky-500/20 dark:text-sky-300">Already added</span>
                )}
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  by {s.suggested_by} · {formatDate(s.created_at)}
                </span>
              </div>
              <RepoFacts s={s} />
              {s.details && <Markdown text={s.details} className="text-slate-700 dark:text-slate-300" />}
              {s.admin_note && <div className="flex gap-1 text-slate-500 dark:text-slate-400"><span>Your answer:</span><Markdown text={s.admin_note} /></div>}
              {s.status === 'pending' && rejecting !== s.id && (
                <div className="flex gap-2">
                  <Button disabled={busy === s.id} onClick={() => act(s.id, () => api.acceptSuggestion(s.id), onAccepted)}>
                    {s.already_added ? 'Mark added' : 'Add repository'}
                  </Button>
                  <Button variant="secondary" onClick={() => setRejecting(s.id)}>
                    Reject
                  </Button>
                </div>
              )}
              {rejecting === s.id && (
                <div className="space-y-2">
                  <TextArea autoFocus rows={2} maxLength={5000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why not? The user sees this." />
                  <div className="flex gap-2">
                    <Button variant="danger" disabled={busy === s.id || !note.trim()} onClick={() => act(s.id, () => api.rejectSuggestion(s.id, note))}>
                      Reject
                    </Button>
                    <Button variant="ghost" onClick={() => setRejecting(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
