// Typed client for the FastAPI backend. All requests go through /api (see vite.config.ts).

export type Role = 'admin' | 'user'
export type Kind = 'bug' | 'security'
export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info'
export type ScanStatus = 'queued' | 'running' | 'completed' | 'failed'
export type FixStatus = 'none' | 'running' | 'ready'

export interface User {
  id: number
  email: string
  full_name: string
  role: Role
  is_active: boolean
  locked_until?: string | null // locked after too many wrong passwords
  created_at: string
}

export interface ScanSummary {
  id: number
  status: ScanStatus
  demo: boolean
  created_at: string
  finished_at: string | null
  finding_count: number
  auto?: boolean // auto mode: the whole chain runs after the scan
}

export interface Repo {
  id: number
  owner_id: number
  name: string
  url: string
  branch: string | null
  source: 'manual' | 'suggestion'
  source_detail: string | null
  created_at: string
  latest_scan: ScanSummary | null
}

export interface Finding {
  id: number
  scan_id: number
  kind: Kind
  severity: Severity
  title: string
  file_path: string
  line: number | null
  description: string
  evidence: string
  verifier_notes: string
  fix_status: FixStatus
  fix_explanation: string | null
  fix_diff: string | null
  fix_version: number | null
  fix_versions: FixVersion[]
  submissions: Submission[]
  admin_reviews: Review[]
  dismissed_at: string | null // hidden as a false positive
  dismissed_reason: string
  known_from: KnownFrom | null // an earlier scan already found this
  test_runs: TestRun[]
}

export type TestRunStatus = 'queued' | 'running' | 'passed' | 'failed' | 'error' | 'unsupported'

export interface TestRun {
  id: number
  fix_version: number | null
  status: TestRunStatus
  step: string
  project: string | null
  before: string | null // tests on the original code
  after: string | null // tests with the fix
  summary: string
  output: string
  created_at: string
  finished_at: string | null
  stages: StageResult[] // step-wise tests scored from this run
}

export interface KnownFrom {
  finding_id: number
  scan_id: number
  found_at: string
  fix_version: number | null
  pr_status: SubmissionStatus | null
  review_status: ReviewStatus | null
}

export interface FindingReport {
  finding_id: number
  title: string
  severity: Severity
  kind: Kind
  repo_url: string | null // hidden from normal users
  target: string
  location: string
  found_at: string
  scan_id: number
  description: string
  evidence: string
  verification: string
  fix_version: number | null
  fix_explanation: string | null
  fix_diff: string | null
  test_result: { status: string; summary: string; finished_at: string | null } | null
  pr_url: string | null
  pr_status: SubmissionStatus | null
}

export type ReviewStatus = 'pending' | 'approved' | 'changes_requested' | 'rejected'

export interface Review {
  id: number
  finding_id: number
  fix_version: number | null
  status: ReviewStatus
  user_note: string
  admin_note: string
  submitted_by: string
  reviewed_at: string | null
  created_at: string
  new: boolean
  finding_title: string
  severity: Severity
  kind: Kind
  file_path: string
  scan_id: number
  target_name: string
  repo_url: string
  latest_fix_version: number | null
  pr_status: SubmissionStatus | null
  queued_at: string | null // in the admin's "To send" list
  steps_done: number[]
  sent_at: string | null
  // The Publisher (buttons in "To send")
  agent_status: '' | 'pushing' | 'writing'
  agent_error: string | null
  agent_log: string
  fork_repo: string | null
  branch: string | null
  base_branch: string | null
  head_sha: string | null
  tested_at: string | null
  testing_notes: string
  pr_title: string
  pr_body: string
}

export interface GitHubSettings {
  source: 'website' | 'env' | 'none' // where the token in use comes from
  token_hint: string // e.g. "…a1b2" (the token itself is never sent back)
  unreadable: boolean // a saved token can't be decrypted any more
  author_name: string
  author_email: string
  updated_at: string | null
  check: {
    ok: boolean
    login: string | null
    kind: string
    scopes: string[] | null
    warning: string | null
    error: string | null
  } | null
}

export interface GitHubAccount {
  configured: boolean // a GITHUB_TOKEN is set
  login: string | null
  error: string | null
}

export interface Notifications {
  reviews: number
  submissions: number
  suggestions?: number // admin: repository suggestions waiting
  total: number
}

export interface RepoSuggestion {
  id: number
  url: string
  details: string
  // Checked before saving: the repository is real and public (GitHub links also give these details)
  repo_info: { full_name?: string; description?: string; language?: string | null; stars?: number; archived?: boolean; fork?: boolean }
  status: 'pending' | 'accepted' | 'rejected'
  admin_note: string
  created_at: string
  decided_at: string | null
  repository_id: number | null // admin only
  suggested_by: string | null // admin only
  already_added: boolean // admin only
}

/** One stage of the problem and the regression test that checks it. */
export interface TestStage {
  stage: string
  test: string
  file: string
}

/** A stage's test, scored from a sandbox run. */
export interface StageResult extends TestStage {
  before: 'failed' | 'passed' | 'missing' | 'unclear'
  after: 'failed' | 'passed' | 'missing' | 'unclear'
  proven: boolean // failed on the original code, passes with the fix
}

export interface FixVersion {
  id: number
  number: number
  explanation: string
  diff: string
  feedback: string | null // maintainer review this version was revised from
  test_stages: TestStage[] // the Tester's step-wise regression tests
  created_at: string
}

export type SubmissionStatus = 'open' | 'merged' | 'closed'

export interface Submission {
  id: number
  finding_id: number
  fix_version: number | null
  pr_url: string
  repo_full_name: string
  pr_number: number
  pr_title: string
  status: SubmissionStatus
  feedback: string
  feedback_count: number
  has_update: boolean
  last_checked_at: string | null
  check_error: string | null
  decided_at: string | null
  created_at: string
  finding_title: string
  scan_id: number
  revising: boolean
  // Where the PR's branch lives, and a revised version pushed to a test branch first
  head_repo: string | null
  head_branch: string | null
  agent_status: '' | 'pushing'
  agent_error: string | null
  agent_log: string
  test_branch: string | null
  test_sha: string | null
  test_fix_version: number | null
}

export interface SubmissionKit {
  fix_version: number
  repo_url: string
  issue_number: number | null
  issue_url: string | null
  branch: string
  patch_filename: string
  patch: string
  commit_message: string
  pr_title: string
  pr_body: string
}

export interface Scan extends ScanSummary {
  repository_id: number | null
  error: string | null
  warning: string | null // completed but the AI analysis couldn't finish - 0 findings isn't "clean"
  log: string
  resumable: boolean // a failed scan that can continue from a checkpoint
  findings: Finding[]
}

export interface MaintenanceEvent {
  id: number
  created_at: string
  kind: 'check_ok' | 'check_failed' | 'diagnosed' | 'throttled' | 'fix_started' | 'pr_opened' | 'awaiting_owner' | 'held_for_review' | 'preview_ok' | 'preview_failed' | 'merged' | 'recovered' | 'rolled_back' | 'rollback_failed' | 'error'
  message: string
  scan_id: number | null
  pr_url: string | null
  commit_sha: string | null
}

export interface MaintenanceTarget {
  id: number
  name: string
  url: string
  repository_id: number
  repo_url: string
  repo_branch: string | null
  enabled: boolean
  auto_merge: boolean
  verify_preview: boolean
  rollback_on_failure: boolean
  interval_minutes: number
  uptime_pct: number | null
  incidents: number
  prs_opened: number
  fixes_merged: number
  rollbacks: number
  mttr_minutes: number | null
  status: 'pending' | 'ok' | 'down' | 'fixing' | 'fixed' | 'recovered' | 'error'
  last_check_at: string | null
  last_ok_at: string | null
  fail_streak: number
  created_at: string
  event_count: number
  ingest_token: string
  recent_log: string | null
  recent_log_at: string | null
  notify_email: string | null
  notifications_enabled: boolean
}

export interface MaintenanceDetail extends MaintenanceTarget {
  events: MaintenanceEvent[]
}

export interface UsageRow {
  name: string
  requests: number
  input_tokens: number
  output_tokens: number
  total_tokens: number
}

export interface UsageSeriesPoint {
  iso: string
  requests: number
  total_tokens: number
  tokens: Record<string, number>
}

export interface UsageSeries {
  unit: 'hour' | 'day'
  series: string[]
  points: UsageSeriesPoint[]
}

export interface UsageSummary {
  period: 'today' | '7d' | '30d' | 'all'
  since: string | null
  total: { requests: number; input_tokens: number; output_tokens: number; total_tokens: number }
  people: (UsageRow & { user_id: number | null; email: string; role: string; last_used: string | null })[]
  models: UsageRow[]
  agents: UsageRow[]
  series: UsageSeries
}

export interface ActivityEvent {
  id: number
  created_at: string
  actor_id: number | null
  actor_label: string
  action: string
  summary: string
  target_type: string | null
  target_id: number | null
}

export interface ActivityPage {
  items: ActivityEvent[]
  total: number
}

export interface Health {
  status: string
  demo_mode: boolean
  sandbox?: boolean // "Run tests" available on this server
}

export interface RecentScan {
  id: number
  status: ScanStatus
  demo: boolean
  target_type: 'repository'
  target_id: number
  target_name: string
  target_url: string | null // admin only: the repository URL
  started_by: string // admin: "Name (email)"; users: "You" or the person's name
  finding_count: number
  created_at: string
}

const TOKEN_KEY = 'bughunter_token'

export const tokenStore = {
  get: (): string | null => {
    try {
      return localStorage.getItem(TOKEN_KEY)
    } catch {
      return null
    }
  },
  set: (t: string) => {
    try {
      localStorage.setItem(TOKEN_KEY, t)
    } catch {
      /* storage unavailable: stay logged in for this tab only */
    }
  },
  clear: () => {
    try {
      localStorage.removeItem(TOKEN_KEY)
    } catch {
      /* ignore */
    }
  },
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

// Called when the backend says the session is no longer valid.
let onUnauthorized: (reason: string) => void = () => {}
export function setUnauthorizedHandler(fn: (reason: string) => void) {
  onUnauthorized = fn
}

/** Only http(s) links may be put in an href: never javascript:, data: or other schemes. */
export function safeHref(url: string | null | undefined): string | undefined {
  if (!url) return undefined
  try {
    const u = new URL(url)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : undefined
  } catch {
    return undefined
  }
}

function errorMessage(body: unknown, fallback: string): string {
  if (body && typeof body === 'object' && 'detail' in body) {
    const detail = (body as { detail: unknown }).detail
    if (typeof detail === 'string') return detail
    // FastAPI validation errors: [{loc, msg}, ...]
    if (Array.isArray(detail)) {
      return detail
        .map((d: { loc?: unknown[]; msg?: string }) => {
          const field = d.loc?.[d.loc.length - 1]
          return field ? `${field}: ${d.msg}` : d.msg
        })
        .join('; ')
    }
  }
  return fallback
}

/** GET a file (e.g. a Markdown report) with the login token, returned as text. */
async function requestText(path: string): Promise<string> {
  const token = tokenStore.get()
  const res = await fetch(`/api${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
  if (!res.ok) {
    const message = errorMessage(await res.json().catch(() => null), `Request failed (${res.status})`)
    if (res.status === 401) onUnauthorized(message)
    throw new ApiError(res.status, message)
  }
  return res.text()
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {}
  const token = tokenStore.get()
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const message = errorMessage(data, `Request failed (${res.status})`)
    if (res.status === 401 && path !== '/auth/login' && path !== '/auth/logout') onUnauthorized(message)
    throw new ApiError(res.status, message)
  }
  return data as T
}

export const api = {
  health: () => request<Health>('GET', '/health'),

  login: (email: string, password: string) =>
    request<{ access_token: string }>('POST', '/auth/login', { email, password }),
  me: () => request<User>('GET', '/auth/me'),
  updateMe: (body: { full_name?: string; current_password?: string; new_password?: string }) =>
    request<User & { access_token?: string | null }>('PATCH', '/auth/me', body),
  logout: () => request<void>('POST', '/auth/logout'),

  listScans: () => request<RecentScan[]>('GET', '/scans'),

  listUsers: () => request<User[]>('GET', '/users'),
  createUser: (body: { email: string; full_name: string; password: string }) =>
    request<User>('POST', '/users', body),
  updateUser: (id: number, body: { full_name?: string; is_active?: boolean; password?: string; unlock?: boolean }) =>
    request<User>('PATCH', `/users/${id}`, body),
  deleteUser: (id: number) => request<void>('DELETE', `/users/${id}`),

  listRepos: () => request<Repo[]>('GET', '/repos'),
  listSuggestions: () => request<RepoSuggestion[]>('GET', '/repo-suggestions'),
  suggestRepo: (body: { url: string; details: string }) => request<RepoSuggestion>('POST', '/repo-suggestions', body),
  acceptSuggestion: (id: number, note = '') => request<RepoSuggestion>('POST', `/repo-suggestions/${id}/accept`, { note }),
  rejectSuggestion: (id: number, note: string) => request<RepoSuggestion>('POST', `/repo-suggestions/${id}/reject`, { note }),
  deleteSuggestion: (id: number) => request<void>('DELETE', `/repo-suggestions/${id}`),
  addRepo: (body: { url: string; name?: string; branch?: string }) => request<Repo>('POST', '/repos', body),
  deleteRepo: (id: number) => request<void>('DELETE', `/repos/${id}`),
  scanRepo: (id: number, auto = false) => request<ScanSummary>('POST', `/repos/${id}/scans${auto ? '?auto=true' : ''}`),
  repoScans: (id: number) => request<ScanSummary[]>('GET', `/repos/${id}/scans`),

  // Auto-maintenance (admin only)
  maintenanceTargets: () => request<MaintenanceTarget[]>('GET', '/maintenance'),
  getMaintenance: (id: number) => request<MaintenanceDetail>('GET', `/maintenance/${id}`),
  addMaintenance: (body: { url: string; repo_url: string; name: string; interval_minutes: number; auto_merge: boolean; verify_preview: boolean; rollback_on_failure: boolean; notify_email?: string | null }) =>
    request<MaintenanceTarget>('POST', '/maintenance', body),
  updateMaintenance: (id: number, body: { enabled?: boolean; auto_merge?: boolean; verify_preview?: boolean; rollback_on_failure?: boolean; interval_minutes?: number; notify_email?: string | null; clear_notify_email?: boolean; repo_url?: string; repo_branch?: string; name?: string; url?: string }) =>
    request<MaintenanceTarget>('PATCH', `/maintenance/${id}`, body),
  deleteMaintenance: (id: number) => request<void>('DELETE', `/maintenance/${id}`),
  checkMaintenance: (id: number) => request<MaintenanceDetail>('POST', `/maintenance/${id}/check`),
  revertMaintenanceFix: (id: number, eventId: number) =>
    request<MaintenanceDetail>('POST', `/maintenance/${id}/events/${eventId}/revert`),
  activity: (params: { limit?: number; offset?: number; category?: string } = {}) => {
    const q = new URLSearchParams()
    if (params.limit != null) q.set('limit', String(params.limit))
    if (params.offset != null) q.set('offset', String(params.offset))
    if (params.category) q.set('category', params.category)
    const qs = q.toString()
    return request<ActivityPage>('GET', `/activity${qs ? `?${qs}` : ''}`)
  },
  getScan: (id: number) => request<Scan>('GET', `/scans/${id}`),
  resumeScan: (id: number) => request<Scan>('POST', `/scans/${id}/resume`),
  getFinding: (id: number) => request<Finding>('GET', `/findings/${id}`),
  requestFix: (id: number, regenerate = false) =>
    request<Finding>('POST', `/findings/${id}/fix${regenerate ? '?regenerate=true' : ''}`),

  dismissFinding: (id: number, reason: string) => request<Finding>('POST', `/findings/${id}/dismiss`, { reason }),
  restoreFinding: (id: number) => request<Finding>('DELETE', `/findings/${id}/dismiss`),
  addTest: (id: number, version: number) => request<Finding>('POST', `/findings/${id}/add-test?version=${version}`),
  runTests: (id: number, version: number) => request<Finding>('POST', `/findings/${id}/test-runs?version=${version}`),
  findingReport: (id: number) => request<FindingReport>('GET', `/findings/${id}/report`),
  findingReportMarkdown: (id: number) => requestText(`/findings/${id}/report?format=md`),

  submitToAdmin: (findingId: number, fix_version: number | null, note: string) =>
    request<Review>('POST', `/findings/${findingId}/reviews`, { fix_version, note }),
  listReviews: () => request<Review[]>('GET', '/reviews'),
  markReviewsSeen: () => request<void>('POST', '/reviews/mark-seen'),
  decideReview: (id: number, action: 'approve' | 'reject' | 'request_changes', note: string) =>
    request<Review>('POST', `/reviews/${id}/decision`, { action, note }),
  reviseReview: (id: number, notes: string) => request<Review>('POST', `/reviews/${id}/revise`, { notes }),
  withdrawReview: (id: number) => request<void>('DELETE', `/reviews/${id}`),
  notifications: () => request<Notifications>('GET', '/notifications'),
  queueForSending: (id: number) => request<Review>('POST', `/reviews/${id}/queue`),
  unqueue: (id: number) => request<Review>('DELETE', `/reviews/${id}/queue`),
  saveSendSteps: (id: number, done: number[]) => request<Review>('PUT', `/reviews/${id}/steps`, { done }),
  sendOwnFix: (findingId: number, fix_version: number) =>
    request<Review>('POST', `/findings/${findingId}/send-to-owner`, { fix_version }),

  getReview: (id: number) => request<Review>('GET', `/reviews/${id}`),
  githubAccount: () => request<GitHubAccount>('GET', '/github/account'),
  githubSettings: () => request<GitHubSettings>('GET', '/settings/github'),
  saveGithubSettings: (body: { token?: string; remove_token?: boolean; author_name: string; author_email: string }) =>
    request<GitHubSettings>('PUT', '/settings/github', body),
  pushBranch: (id: number) => request<Review>('POST', `/reviews/${id}/publish/branch`),
  markTested: (id: number, tested: boolean, notes = '') =>
    request<Review>('POST', `/reviews/${id}/publish/tested`, { tested, notes }),
  usage: (period: UsageSummary['period']) => request<UsageSummary>('GET', `/usage?period=${period}`),
  writePrText: (id: number) => request<Review>('POST', `/reviews/${id}/publish/write-text`),
  savePrText: (id: number, title: string, body: string) =>
    request<Review>('PUT', `/reviews/${id}/publish/text`, { title, body }),
  openPullRequest: (id: number) => request<Review>('POST', `/reviews/${id}/publish/open`, {}),
  pushVersion: (submissionId: number, fix_version?: number) =>
    request<Submission>('POST', `/submissions/${submissionId}/push-version`, { fix_version }),
  updatePullRequest: (submissionId: number) => request<Submission>('POST', `/submissions/${submissionId}/update-pr`),
  discardTestBranch: (submissionId: number) => request<Submission>('DELETE', `/submissions/${submissionId}/push-version`),

  submissionKit: (findingId: number, version?: number) =>
    request<SubmissionKit>('GET', `/findings/${findingId}/submission-kit${version ? `?version=${version}` : ''}`),
  addSubmission: (findingId: number, pr_url: string, fix_version?: number) =>
    request<Submission>('POST', `/findings/${findingId}/submissions`, { pr_url, fix_version }),
  listSubmissions: () => request<Submission[]>('GET', '/submissions'),
  submissionUpdates: () => request<{ count: number }>('GET', '/submissions/updates'),
  markSubmissionsSeen: () => request<void>('POST', '/submissions/mark-seen'),
  checkSubmission: (id: number) => request<Submission>('POST', `/submissions/${id}/check`),
  reviseSubmission: (id: number, notes: string) => request<Submission>('POST', `/submissions/${id}/revise`, { notes }),
  setFixVersion: (id: number, fix_version: number) => request<Submission>('PATCH', `/submissions/${id}`, { fix_version }),
  deleteSubmission: (id: number) => request<void>('DELETE', `/submissions/${id}`),
}
