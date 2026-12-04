// Admin only: the app-wide activity (audit) log - who did what, and when. Newest first, filterable by category.
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type ActivityEvent } from '../api'
import { Button, Card, EmptyState, ErrorBox, PageHeader, Spinner } from '../components/ui'
import { formatDate } from '../format'
import { useLive } from '../live'

const PAGE = 50

const CATEGORIES: [string, string][] = [
  ['', 'All'],
  ['auth', 'Sign-ins'],
  ['users', 'Users'],
  ['monitoring', 'Monitoring'],
  ['fixes', 'Fixes'],
  ['github', 'GitHub'],
]

// An icon per action. Unknown actions fall back to a dot.
const ICON: Record<string, string> = {
  login: '🔑',
  logout: '🚪',
  login_locked: '🔒',
  password_changed: '🔑',
  user_created: '➕',
  user_deleted: '🗑️',
  user_deactivated: '⛔',
  user_activated: '✅',
  user_password_reset: '🔑',
  user_unlocked: '🔓',
  github_token_set: '🔗',
  github_token_cleared: '🔗',
  target_created: '👁️',
  target_enabled: '▶️',
  target_disabled: '⏸️',
  target_deleted: '🗑️',
  fix_merged: '🚀',
  fix_rolled_back: '↩️',
  fix_held: '🔒',
}

export default function ActivityPage() {
  const [category, setCategory] = useState('')
  const [items, setItems] = useState<ActivityEvent[] | null>(null) // null = loading the first page
  const [total, setTotal] = useState(0)
  const [more, setMore] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Track how many rows are on screen without re-subscribing the live listener, so a live refresh can refetch the
  // same depth from the top (new events appear, the "Load more" pages the admin opened are kept).
  const shownRef = useRef(PAGE)
  useEffect(() => {
    shownRef.current = items?.length ?? PAGE
  }, [items])

  // Fetch the first page whenever the category changes. The previous list stays on screen until the new one
  // arrives (no flash), then is replaced.
  useEffect(() => {
    let alive = true
    api
      .activity({ limit: PAGE, offset: 0, category: category || undefined })
      .then((p) => {
        if (!alive) return
        setItems(p.items)
        setTotal(p.total)
        setError(null)
      })
      .catch((e: Error) => alive && setError(e.message))
    return () => {
      alive = false
    }
  }, [category])

  // Live: a new audit entry anywhere refreshes the feed from the top at the current depth.
  const refresh = useCallback(() => {
    api
      .activity({ limit: Math.max(PAGE, shownRef.current), offset: 0, category: category || undefined })
      .then((p) => {
        setItems(p.items)
        setTotal(p.total)
      })
      .catch((e: Error) => setError(e.message))
  }, [category])
  useLive(['activity'], refresh)

  const loadMore = () => {
    setMore(true)
    api
      .activity({ limit: PAGE, offset: items?.length ?? 0, category: category || undefined })
      .then((p) => {
        setItems((prev) => [...(prev ?? []), ...p.items])
        setTotal(p.total)
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setMore(false))
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Activity">
        Who did what, and when, across your whole account - sign-ins, user and GitHub-token changes, sites you start
        or stop watching, and every automatic fix merged, rolled back or held for review. Only you can see this page.
      </PageHeader>

      <div className="flex flex-wrap gap-1" role="group" aria-label="Filter activity">
        {CATEGORIES.map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setCategory(value)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${category === value ? 'bg-teal-600 text-white' : 'ring-1 ring-slate-300 hover:bg-slate-100 dark:ring-slate-600 dark:hover:bg-slate-800'}`}
          >
            {label}
          </button>
        ))}
      </div>

      <ErrorBox message={error} />

      {items === null ? (
        <Spinner />
      ) : items.length === 0 ? (
        <EmptyState>No activity recorded yet.</EmptyState>
      ) : (
        <Card className="divide-y divide-slate-200 dark:divide-slate-700">
          {items.map((e) => (
            <div key={e.id} className="flex items-start gap-3 px-4 py-3">
              <span className="mt-0.5 text-lg" aria-hidden>
                {ICON[e.action] ?? '•'}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm text-slate-800 dark:text-slate-100">{e.summary}</div>
                <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-medium text-slate-600 dark:text-slate-300">{e.actor_label}</span>
                  <span aria-hidden>·</span>
                  <span>{formatDate(e.created_at)}</span>
                </div>
              </div>
            </div>
          ))}
        </Card>
      )}

      {items !== null && items.length < total && (
        <div className="flex justify-center">
          <Button variant="secondary" disabled={more} onClick={loadMore}>
            {more ? 'Loading…' : `Load more (${items.length} of ${total})`}
          </Button>
        </div>
      )}
    </div>
  )
}
