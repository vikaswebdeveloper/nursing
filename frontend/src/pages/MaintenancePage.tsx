// Admin only: auto-maintenance. Add a live website + its repo; a background health check watches it and, when it
// errors, runs the full auto chain (scan → fix → sandbox test → open a PR from the admin's own GitHub token). Each
// target shows its status and a history of checks, fixes and opened pull requests with their commit links.
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, safeHref, type MaintenanceDetail, type MaintenanceEvent, type MaintenanceTarget } from '../api'
import { Button, Card, EmptyState, ErrorBox, Input, Label, ListSkeleton, Notice, PageHeader, Spinner } from '../components/ui'
import Reveal from '../components/Reveal'
import { formatDate } from '../format'
import { useLive } from '../live'

const STATUS: Record<string, { label: string; cls: string }> = {
  ok: { label: 'Healthy', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' },
  down: { label: 'Down', cls: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300' },
  fixing: { label: 'Auto-fixing…', cls: 'bg-teal-100 text-teal-800 dark:bg-teal-500/15 dark:text-teal-300' },
  fixed: { label: 'Fix pushed', cls: 'bg-teal-100 text-teal-800 dark:bg-teal-500/15 dark:text-teal-300' },
  recovered: { label: 'Recovered', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' },
  error: { label: 'Error', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' },
  pending: { label: 'Not checked yet', cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' },
}

const EVENT_ICON: Record<string, string> = {
  check_ok: '✅', check_failed: '⚠️', diagnosed: '🩺', throttled: '⏸️', fix_started: '🛠️', pr_opened: '🔀',
  awaiting_owner: '👤', held_for_review: '🔒', preview_ok: '🔎', preview_failed: '🚫', merged: '✅', recovered: '💚',
  rolled_back: '↩️', rollback_failed: '⚠️', error: '❌',
}

function History({ target }: { target: MaintenanceTarget }) {
  const [detail, setDetail] = useState<MaintenanceDetail | null>(null)
  const [reverting, setReverting] = useState<number | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => { api.getMaintenance(target.id).then(setDetail).catch(() => {}) }, [target.id])
  useEffect(load, [load])
  useLive(['maintenance', `maintenance:${target.id}`, 'scans', 'submissions'], load)
  if (!detail) return <Spinner />
  if (detail.events.length === 0) return <p className="text-xs text-slate-500 dark:text-slate-400">No history yet.</p>
  // A merged fix can be reverted by hand, unless a later event already rolled it back or the site recovered from it.
  const revertable = (e: MaintenanceEvent) =>
    e.kind === 'merged' && !!e.commit_sha &&
    !detail.events.some((o) => o.id > e.id && (o.kind === 'rolled_back' || o.kind === 'recovered'))
  const revert = async (eventId: number) => {
    if (!window.confirm('Revert this fix? Nursing will open and merge a revert pull request so your host redeploys the previous version.')) return
    setError(''); setReverting(eventId)
    try { setDetail(await api.revertMaintenanceFix(target.id, eventId)) }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not revert the fix.') }
    finally { setReverting(null) }
  }
  return (
    <ul className="space-y-2">
      {error && <li className="text-xs text-rose-600 dark:text-rose-400">{error}</li>}
      {detail.events.map((e: MaintenanceEvent) => (
        <li key={e.id} className="flex items-start gap-2 text-sm">
          <span aria-hidden>{EVENT_ICON[e.kind] ?? '•'}</span>
          <div className="min-w-0 flex-1">
            <span className="text-slate-700 dark:text-slate-200">{e.message}</span>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-slate-500 dark:text-slate-400">
              <span>{formatDate(e.created_at)}</span>
              {e.scan_id && <a href={`/scans/${e.scan_id}`} className="text-teal-600 hover:underline dark:text-teal-400">Scan #{e.scan_id}</a>}
              {e.pr_url && <a href={safeHref(e.pr_url)} target="_blank" rel="noreferrer" className="text-teal-600 hover:underline dark:text-teal-400">Pull request ↗</a>}
              {e.commit_sha && detail.repo_url && (
                <a href={safeHref(`${detail.repo_url.replace(/\.git$/, '')}/commit/${e.commit_sha}`)} target="_blank" rel="noreferrer" className="font-mono text-teal-600 hover:underline dark:text-teal-400">
                  {e.commit_sha.slice(0, 7)} ↗
                </a>
              )}
              {revertable(e) && (
                <button type="button" disabled={reverting !== null} onClick={() => revert(e.id)}
                  className="text-rose-600 hover:underline disabled:opacity-50 dark:text-rose-400">
                  {reverting === e.id ? 'Reverting…' : 'Revert this fix'}
                </button>
              )}
            </div>
          </div>
        </li>
      ))}
    </ul>
  )
}

function LogsSetup({ target }: { target: MaintenanceTarget }) {
  const endpoint = `${window.location.origin}/api/maintenance/${target.id}/logs`
  const snippet = `// In your backend error handler (Render / Vercel). Store the token as an env var.
fetch("${endpoint}", {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-Ingest-Token": process.env.BH_INGEST_TOKEN },
  body: JSON.stringify({ level: "error", message: err.message, stack: err.stack, url: req.url }),
}).catch(() => {})`
  const copy = (t: string) => navigator.clipboard.writeText(t).catch(() => {})
  return (
    <div className="space-y-2 rounded-md bg-slate-50 p-3 text-xs ring-1 ring-slate-200 dark:bg-slate-800/50 dark:ring-slate-700">
      <p className="text-slate-600 dark:text-slate-300">Send your <strong>backend</strong> error logs here so the fix targets the real stack trace. Point your Render/Vercel app’s error handler (or a log drain) at this endpoint:</p>
      <div className="flex flex-wrap items-center gap-2">
        <code className="truncate rounded bg-white px-1.5 py-0.5 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">POST {endpoint}</code>
        <button type="button" onClick={() => copy(endpoint)} className="text-teal-600 hover:underline dark:text-teal-400">Copy URL</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-slate-500 dark:text-slate-400">Header <code>X-Ingest-Token</code>:</span>
        <code className="truncate rounded bg-white px-1.5 py-0.5 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">{target.ingest_token}</code>
        <button type="button" onClick={() => copy(target.ingest_token)} className="text-teal-600 hover:underline dark:text-teal-400">Copy token</button>
      </div>
      <pre className="scroll-dark max-h-40 overflow-auto rounded bg-white p-2 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">{snippet}</pre>
      <button type="button" onClick={() => copy(snippet)} className="text-teal-600 hover:underline dark:text-teal-400">Copy snippet</button>
      {target.recent_log && (
        <div>
          <div className="mt-1 font-medium text-slate-600 dark:text-slate-300">Latest reported error:</div>
          <pre className="scroll-dark max-h-28 overflow-auto rounded bg-white p-2 text-red-700 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-red-300 dark:ring-slate-700">{target.recent_log}</pre>
        </div>
      )}
    </div>
  )
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="font-semibold text-slate-800 tabular-nums dark:text-slate-100">{value}</div>
      <div className="text-slate-500 dark:text-slate-400">{label}</div>
    </div>
  )
}

function TargetCard({ target, onChange }: { target: MaintenanceTarget; onChange: () => void }) {
  const [open, setOpen] = useState(false)
  const [logs, setLogs] = useState(false)
  const [busy, setBusy] = useState(false)
  const s = STATUS[target.status] ?? STATUS.pending
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try { await fn() } finally { setBusy(false); onChange() }
  }
  return (
    <Card className="p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${s.cls}`}>{target.status === 'fixing' ? <span className="inline-flex items-center gap-1"><Spinner /> {s.label}</span> : s.label}</span>
            <span className="min-w-0 truncate font-semibold text-slate-900 dark:text-white">{target.name || target.url}</span>
          </div>
          <div className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
            <a href={safeHref(target.url)} target="_blank" rel="noreferrer" className="hover:underline">{target.url} ↗</a>
            {' · '}{target.repo_url}
            {' · every '}{target.interval_minutes} min
            {target.last_check_at && ` · checked ${formatDate(target.last_check_at)}`}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
            <input type="checkbox" checked={target.enabled} disabled={busy} onChange={(e) => act(() => api.updateMaintenance(target.id, { enabled: e.target.checked }))} />
            Watching
          </label>
          <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300" title="Merge the fix PR automatically once its checks pass">
            <input type="checkbox" checked={target.auto_merge} disabled={busy} onChange={(e) => act(() => api.updateMaintenance(target.id, { auto_merge: e.target.checked }))} />
            Auto-merge
          </label>
          <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300" title="Health-check the PR's preview deployment before merging">
            <input type="checkbox" checked={target.verify_preview} disabled={busy} onChange={(e) => act(() => api.updateMaintenance(target.id, { verify_preview: e.target.checked }))} />
            Verify preview
          </label>
          <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300" title="If a merged fix doesn't bring the site back, revert it automatically (your own repos only)">
            <input type="checkbox" checked={target.rollback_on_failure} disabled={busy} onChange={(e) => act(() => api.updateMaintenance(target.id, { rollback_on_failure: e.target.checked }))} />
            Auto-rollback
          </label>
          <Button variant="secondary" disabled={busy} onClick={() => act(() => api.checkMaintenance(target.id))}>Check now</Button>
          <Button variant="secondary" onClick={() => setLogs(!logs)}>{logs ? 'Hide logs' : 'Send logs'}</Button>
          <Button variant="secondary" onClick={() => setOpen(!open)}>{open ? 'Hide history' : `History (${target.event_count})`}</Button>
          <button type="button" disabled={busy} onClick={() => { if (confirm(`Stop watching ${target.name || target.url}?`)) act(() => api.deleteMaintenance(target.id)) }} className="rounded-md bg-red-50 px-2.5 py-1.5 text-sm font-medium text-red-600 ring-1 ring-red-200 transition hover:bg-red-100 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-500/30 dark:hover:bg-red-500/20">
            Delete
          </button>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-4 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
        <Metric label="Uptime" value={target.uptime_pct === null ? '-' : `${target.uptime_pct}%`} />
        <Metric label="Incidents" value={String(target.incidents)} />
        <Metric label="Fixes merged" value={String(target.fixes_merged)} />
        <Metric label="Rollbacks" value={String(target.rollbacks)} />
        <Metric label="Avg recovery" value={target.mttr_minutes === null ? '-' : `${target.mttr_minutes} min`} />
      </div>
      {logs && <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-700"><LogsSetup target={target} /></div>}
      {open && <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-700"><History target={target} /></div>}
    </Card>
  )
}

export default function MaintenancePage() {
  const [targets, setTargets] = useState<MaintenanceTarget[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState({ url: '', repo_url: '', name: '', interval_minutes: 10, auto_merge: true, verify_preview: true, rollback_on_failure: true, notify_email: '' })
  const [busy, setBusy] = useState(false)
  const emailOn = targets && targets.length ? targets[0].notifications_enabled : null

  const load = useCallback(() => { api.maintenanceTargets().then(setTargets).catch((e: Error) => setError(e.message)) }, [])
  useEffect(load, [load])
  useLive(['maintenance', 'scans', 'submissions'], load)

  const add = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const notify = form.notify_email.trim()
      await api.addMaintenance({
        ...form, url: form.url.trim(), repo_url: form.repo_url.trim(), name: form.name.trim(),
        notify_email: notify || undefined,
      })
      setForm({ url: '', repo_url: '', name: '', interval_minutes: 10, auto_merge: true, verify_preview: true, rollback_on_failure: true, notify_email: '' })
      load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add the target')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Monitoring">
        Add a live website and the repo behind it. We health-check it, and when it breaks we read the error and
        <strong>tell you what it is in plain English</strong>. If it's a code bug we run the whole chain - scan, fix,
        test in a sandbox, open a pull request from <strong>your own GitHub account</strong>, and (with auto-merge on,
        for repos you own)
        <strong>merge it once its checks pass</strong> so your host redeploys - then email you once the site recovers.
        If a merged fix doesn’t bring the site back, it’s <strong>rolled back automatically</strong>. The fix is only
        pushed after the sandbox tests pass, and GitHub’s branch protection still gates the merge. A customer’s repo is
        never merged automatically - its fix waits as a pull request for its owner. If the problem isn’t code - scaling,
        hosting, DNS, SSL, a third-party outage - we don’t touch the code; we <strong>email you what’s wrong and what to
        do</strong>.
      </PageHeader>

      {emailOn === false && (
        <Notice>Email alerts are <strong>off</strong>. Set <code>SMTP_HOST</code>, <code>SMTP_FROM</code> (and login) in your <code>.env</code> to be emailed when a site fails, is fixed, and recovers.</Notice>
      )}

      <Reveal>
      <Card className="p-5">
        <form onSubmit={add} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block"><Label>Website address</Label>
            <Input required value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://myapp.com" autoComplete="off" spellCheck={false} />
          </label>
          <label className="block"><Label>Repository (GitHub)</Label>
            <Input required value={form.repo_url} onChange={(e) => setForm({ ...form, repo_url: e.target.value })} placeholder="https://github.com/me/myapp" autoComplete="off" spellCheck={false} />
          </label>
          <label className="block"><Label hint="(optional)">Name</Label>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="My app" />
          </label>
          <label className="block"><Label>Check every (minutes)</Label>
            <Input type="number" min={1} max={1440} value={form.interval_minutes} onChange={(e) => setForm({ ...form, interval_minutes: Number(e.target.value) })} />
          </label>
          <label className="block sm:col-span-2"><Label hint="(optional - defaults to your account email)">Email alerts to</Label>
            <Input type="email" value={form.notify_email} onChange={(e) => setForm({ ...form, notify_email: e.target.value })} placeholder="oncall@yourteam.com" autoComplete="off" />
          </label>
          <label className="flex items-start gap-2 text-sm sm:col-span-2">
            <input type="checkbox" className="mt-0.5" checked={form.auto_merge} onChange={(e) => setForm({ ...form, auto_merge: e.target.checked })} />
            <span><strong>Auto-merge the fix</strong> once its checks pass - fully hands-off. Off: the fix PR is opened and waits for you to merge.</span>
          </label>
          <label className="flex items-start gap-2 text-sm sm:col-span-2">
            <input type="checkbox" className="mt-0.5" checked={form.verify_preview} onChange={(e) => setForm({ ...form, verify_preview: e.target.checked })} />
            <span><strong>Verify on the preview deployment</strong> before merging - health-check the PR’s Vercel/Render preview URL so the fix is proven on a real deploy, not just the sandbox tests.</span>
          </label>
          <label className="flex items-start gap-2 text-sm sm:col-span-2">
            <input type="checkbox" className="mt-0.5" checked={form.rollback_on_failure} onChange={(e) => setForm({ ...form, rollback_on_failure: e.target.checked })} />
            <span><strong>Auto-rollback</strong> if a merged fix doesn’t bring the site back within a few minutes - the merge is reverted automatically so your host redeploys the last working version. Applies to your own repositories only.</span>
          </label>
          <div className="sm:col-span-2">
            <ErrorBox message={error} />
            <Button type="submit" disabled={busy || !form.url.trim() || !form.repo_url.trim()}>{busy ? <Spinner /> : null} Watch this site</Button>
          </div>
        </form>
      </Card>
      </Reveal>

      <Notice>Pushes always use your GitHub token (Accounts page) - never anyone else’s. For the “tests pass” gate to run, the sandbox must be enabled. This feature is admin-only.</Notice>

      {targets === null ? <ListSkeleton rows={2} /> : targets.length === 0 ? (
        <Card><EmptyState>No sites watched yet. Add one above to start automatic maintenance.</EmptyState></Card>
      ) : (
        <ul className="space-y-3">
          {targets.map((t, i) => (<Reveal as="li" key={t.id} delay={Math.min(i, 6) * 70}><TargetCard target={t} onChange={load} /></Reveal>))}
        </ul>
      )}
    </div>
  )
}
