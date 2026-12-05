// Admin only: auto-maintenance. Add a live website + its repo; a background health check watches it and, when it
// errors, runs the full auto chain (scan → fix → sandbox test → open a PR from the admin's own GitHub token). Each
// target shows its status and a history of checks, fixes and opened pull requests with their commit links.
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, safeHref, type MaintenanceDetail, type MaintenanceEvent, type MaintenanceTarget, type Scan } from '../api'
import { Button, Card, EmptyState, ErrorBox, Input, Label, ListSkeleton, Notice, PageHeader, Spinner } from '../components/ui'
import Reveal from '../components/Reveal'
import { formatDate, localLogTimes } from '../format'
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
    <div className="rounded-xl bg-slate-50 px-4 py-3 ring-1 ring-slate-200/70 dark:bg-slate-800/50 dark:ring-slate-700/70">
      <div className="text-lg font-semibold text-slate-800 tabular-nums dark:text-slate-100">{value}</div>
      <div className="text-xs text-slate-500 dark:text-slate-400">{label}</div>
    </div>
  )
}

type StepState = 'done' | 'active' | 'todo' | 'stopped'

// The steps of one incident, worked out from the site's history and the fix scan's log, so the whole process is
// visible while it runs: detected -> diagnosed -> reading the code -> fix written -> pull request -> checks -> merged -> recovered.
function buildSteps(events: MaintenanceEvent[], scan: Scan | null): { steps: { label: string; detail: string; state: StepState }[]; stop: MaintenanceEvent | null } {
  const chrono = [...events].sort((a, b) => a.id - b.id)
  const lastRecovered = chrono.map((e) => e.kind).lastIndexOf('recovered')
  const inc = chrono.slice(lastRecovered + 1)
  const has = (k: MaintenanceEvent['kind']) => inc.find((e) => e.kind === k)
  const stop = [...inc].reverse().find((e) => ['error', 'throttled', 'awaiting_owner', 'held_for_review', 'preview_failed', 'rolled_back', 'rollback_failed'].includes(e.kind)) ?? null
  const log = scan?.log ?? ''
  const fixReady = /Auto: (fix and tests ready|opened)/.test(log) || !!has('pr_opened')
  const scanDone = scan?.status === 'completed'
  const scanFailed = scan?.status === 'failed'
  const raw: { label: string; detail: string; done: boolean }[] = [
    { label: 'Problem detected', detail: has('check_failed')?.message ?? 'Waiting for a failed check or an error log.', done: !!has('check_failed') },
    { label: 'Diagnosed', detail: has('fix_started')?.message.replace(/\s*\[sig:\w+\]/, '') ?? has('diagnosed')?.message ?? 'Working out whether code can fix it.', done: !!has('fix_started') || !!has('diagnosed') },
    { label: 'Reading the code', detail: scanFailed ? `The scan failed: ${scan?.error ?? ''}` : scanDone ? `Scan finished: ${scan?.findings.length ?? 0} finding(s).` : scan ? 'The AI agents are reading the repository for the cause.' : 'Not started.', done: scanDone },
    { label: 'Fix written and tested', detail: fixReady ? 'A fix and regression tests are ready.' : 'Writing the smallest fix and tests for it.', done: fixReady },
    { label: 'Pull request opened', detail: has('pr_opened')?.message ?? 'Opens from your GitHub account once the fix is ready.', done: !!has('pr_opened') },
    { label: 'Safety checks', detail: has('preview_ok')?.message ?? has('held_for_review')?.message ?? has('preview_failed')?.message ?? 'Sensitive-change check and preview deployment check.', done: !!has('preview_ok') || !!has('merged') },
    { label: 'Merged and deploying', detail: has('merged')?.message ?? 'Merged automatically once checks pass (auto-merge on, your own repo).', done: !!has('merged') },
    { label: 'Site recovered', detail: 'The next healthy check closes the incident.', done: false },
  ]
  let activeSet = false
  const steps = raw.map((s) => {
    if (s.done) return { label: s.label, detail: s.detail, state: 'done' as StepState }
    if (!activeSet) {
      activeSet = true
      return { label: s.label, detail: s.detail, state: (stop || scanFailed ? 'stopped' : 'active') as StepState }
    }
    return { label: s.label, detail: s.detail, state: 'todo' as StepState }
  })
  return { steps, stop }
}

function IncidentProgress({ target }: { target: MaintenanceTarget }) {
  const [detail, setDetail] = useState<MaintenanceDetail | null>(null)
  const [scan, setScan] = useState<Scan | null>(null)
  const load = useCallback(() => {
    api.getMaintenance(target.id).then((d) => {
      setDetail(d)
      const fix = d.events.find((e) => e.kind === 'fix_started' && e.scan_id)
      if (fix?.scan_id) api.getScan(fix.scan_id).then(setScan).catch(() => {})
    }).catch(() => {})
  }, [target.id])
  useEffect(load, [load])
  useLive(['maintenance', `maintenance:${target.id}`, 'scans', 'submissions'], load)
  if (!detail) return <Spinner />
  const { steps, stop } = buildSteps(detail.events, scan)
  const logLines = scan?.log ? localLogTimes(scan.log, scan.created_at).trim().split('\n').slice(-8).join('\n') : ''
  const dot: Record<StepState, string> = {
    done: 'bg-emerald-500 text-white', active: 'bg-teal-500 text-white animate-pulse', stopped: 'bg-amber-500 text-white', todo: 'bg-slate-200 text-slate-500 dark:bg-slate-700 dark:text-slate-400',
  }
  return (
    <div className="space-y-4">
      <ol className="space-y-3">
        {steps.map((s, i) => (
          <li key={s.label} className="flex gap-3">
            <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${dot[s.state]}`}>{s.state === 'done' ? '✓' : s.state === 'stopped' ? '!' : i + 1}</span>
            <div className="min-w-0">
              <div className={`text-sm font-medium ${s.state === 'todo' ? 'text-slate-400 dark:text-slate-500' : 'text-slate-900 dark:text-slate-100'}`}>{s.label}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">{s.detail}</div>
            </div>
          </li>
        ))}
      </ol>
      {stop && (
        <div className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/25">
          <strong>Stopped:</strong> {stop.message}
        </div>
      )}
      {logLines && (
        <div>
          <div className="mb-1 flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>What the agents are doing right now</span>
            {scan && <a href={`/scans/${scan.id}`} className="text-teal-600 hover:underline dark:text-teal-400">Full scan log →</a>}
          </div>
          <pre className="scroll-dark max-h-44 overflow-auto whitespace-pre-wrap rounded-xl bg-slate-100 p-3 text-xs text-slate-700 dark:bg-slate-900 dark:text-slate-300">{logLines}</pre>
        </div>
      )}
    </div>
  )
}

function Setting({ label, hint, checked, disabled, onChange }: { label: string; hint: string; checked: boolean; disabled: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 rounded-xl px-3 py-2.5 ring-1 ring-slate-200 transition hover:bg-slate-50 dark:ring-slate-700 dark:hover:bg-slate-800/50">
      <input type="checkbox" className="mt-0.5" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="block text-sm font-medium text-slate-800 dark:text-slate-100">{label}</span>
        <span className="block text-xs text-slate-500 dark:text-slate-400">{hint}</span>
      </span>
    </label>
  )
}

function TargetCard({ target, onChange }: { target: MaintenanceTarget; onChange: () => void }) {
  const [open, setOpen] = useState(false)
  const [logs, setLogs] = useState(false)
  const [busy, setBusy] = useState(false)
  const [editRepo, setEditRepo] = useState(false)
  const [dName, setDName] = useState(target.name)
  const [dUrl, setDUrl] = useState(target.url)
  const [dEvery, setDEvery] = useState(String(target.interval_minutes))
  const [dEmail, setDEmail] = useState(target.notify_email ?? '')
  const [repoUrl, setRepoUrl] = useState(target.repo_url)
  const [repoBranch, setRepoBranch] = useState(target.repo_branch ?? '')
  const [repoErr, setRepoErr] = useState('')
  const s = STATUS[target.status] ?? STATUS.pending
  const active = ['down', 'fixing', 'fixed', 'error'].includes(target.status)
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try { await fn() } finally { setBusy(false); onChange() }
  }
  const set = (patch: Parameters<typeof api.updateMaintenance>[1]) => act(() => api.updateMaintenance(target.id, patch))
  return (
    <Card className="space-y-6 p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="min-w-0 truncate text-lg font-semibold text-slate-900 dark:text-white">{target.name || target.url}</h3>
            <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${s.cls}`}>{target.status === 'fixing' ? <span className="inline-flex items-center gap-1.5"><Spinner /> {s.label}</span> : s.label}</span>
          </div>
          <a href={safeHref(target.url)} target="_blank" rel="noreferrer" className="block truncate text-sm text-slate-600 hover:underline dark:text-slate-300">{target.url} ↗</a>
          <div className="truncate text-xs text-slate-500 dark:text-slate-400">
            {target.repo_url}{target.repo_branch ? ` (${target.repo_branch})` : ''}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Checked every {target.interval_minutes} min{target.last_check_at && ` · last check ${formatDate(target.last_check_at)}`}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button variant="secondary" disabled={busy} onClick={() => act(() => api.checkMaintenance(target.id))}>Check now</Button>
          <Button variant="secondary" onClick={() => setEditRepo(!editRepo)}>Change details</Button>
          <Button variant="secondary" onClick={() => setLogs(!logs)}>{logs ? 'Hide log setup' : 'Send logs'}</Button>
          <Button variant="secondary" onClick={() => setOpen(!open)}>{open ? 'Hide history' : `History (${target.event_count})`}</Button>
          <button type="button" disabled={busy} onClick={() => { if (confirm(`Stop watching ${target.name || target.url}?`)) act(() => api.deleteMaintenance(target.id)) }} className="rounded-md bg-red-50 px-2.5 py-1.5 text-sm font-medium text-red-600 ring-1 ring-red-200 transition hover:bg-red-100 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-500/30 dark:hover:bg-red-500/20">
            Delete
          </button>
        </div>
      </div>

      {editRepo && (
        <form
          className="space-y-3 rounded-2xl bg-slate-50 p-5 ring-1 ring-slate-200 dark:bg-slate-800/40 dark:ring-slate-700"
          onSubmit={async (e) => {
            e.preventDefault()
            setRepoErr('')
            setBusy(true)
            try {
              await api.updateMaintenance(target.id, {
                name: dName.trim(), url: dUrl.trim(), interval_minutes: Number(dEvery) || target.interval_minutes,
                repo_url: repoUrl.trim(), repo_branch: repoBranch.trim(),
                ...(dEmail.trim() ? { notify_email: dEmail.trim() } : { clear_notify_email: true }),
              })
              setEditRepo(false)
              onChange()
            } catch (err) {
              setRepoErr(err instanceof Error ? err.message : 'Could not change the repository')
            } finally {
              setBusy(false)
            }
          }}
        >
          <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Change details</h4>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label>Name</Label><Input value={dName} onChange={(e) => setDName(e.target.value)} required /></div>
            <div><Label>Site address</Label><Input value={dUrl} onChange={(e) => setDUrl(e.target.value)} placeholder="https://example.com" required /></div>
            <div><Label>Check every (minutes)</Label><Input type="number" min={1} max={1440} value={dEvery} onChange={(e) => setDEvery(e.target.value)} required /></div>
            <div><Label>Alert email (empty = your account email)</Label><Input type="email" value={dEmail} onChange={(e) => setDEmail(e.target.value)} /></div>
          </div>
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
            <div><Label>Repository URL</Label><Input value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} placeholder="https://github.com/owner/repo" required /></div>
            <div><Label>Branch (empty = default)</Label><Input value={repoBranch} onChange={(e) => setRepoBranch(e.target.value)} placeholder="main" /></div>
          </div>
          <ErrorBox message={repoErr || null} />
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>Save</Button>
            <Button type="button" variant="secondary" onClick={() => setEditRepo(false)}>Cancel</Button>
          </div>
        </form>
      )}

      {active && (
        <section className="rounded-2xl bg-white p-5 ring-1 ring-slate-200 dark:bg-slate-900/40 dark:ring-slate-700">
          <h4 className="mb-4 text-sm font-semibold text-slate-900 dark:text-white">What is happening now</h4>
          <IncidentProgress target={target} />
        </section>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Metric label="Uptime" value={target.uptime_pct === null ? '-' : `${target.uptime_pct}%`} />
        <Metric label="Incidents" value={String(target.incidents)} />
        <Metric label="Fixes merged" value={String(target.fixes_merged)} />
        <Metric label="Rollbacks" value={String(target.rollbacks)} />
        <Metric label="Avg recovery" value={target.mttr_minutes === null ? '-' : `${target.mttr_minutes} min`} />
      </div>

      <div>
        <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Settings</h4>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Setting label="Watching" hint="Run health checks on this site." checked={target.enabled} disabled={busy} onChange={(v) => set({ enabled: v })} />
          <Setting label="Auto-merge" hint="Merge the fix pull request once its checks pass." checked={target.auto_merge} disabled={busy} onChange={(v) => set({ auto_merge: v })} />
          <Setting label="Verify preview" hint="Health-check the preview deployment before merging." checked={target.verify_preview} disabled={busy} onChange={(v) => set({ verify_preview: v })} />
          <Setting label="Auto-rollback" hint="Revert a merged fix that does not bring the site back." checked={target.rollback_on_failure} disabled={busy} onChange={(v) => set({ rollback_on_failure: v })} />
        </div>
      </div>

      {logs && <div className="border-t border-slate-200 pt-5 dark:border-slate-700"><LogsSetup target={target} /></div>}
      {open && <div className="border-t border-slate-200 pt-5 dark:border-slate-700"><h4 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">History</h4><History target={target} /></div>}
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
        <ul className="space-y-5">
          {targets.map((t, i) => (<Reveal as="li" key={t.id} delay={Math.min(i, 6) * 70}><TargetCard target={t} onChange={load} /></Reveal>))}
        </ul>
      )}
    </div>
  )
}
