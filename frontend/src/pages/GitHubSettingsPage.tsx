// Admin only: the GitHub account Bug Hunter uses to fork, push and open pull requests.
// The token is saved encrypted and never shown again; only its last four characters are.
import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, type GitHubSettings } from '../api'
import { Button, Card, ErrorBox, Input, Label, Notice, PageHeader, PasswordInput, Spinner } from '../components/ui'
import { formatDate } from '../format'
import { useLive } from '../live'

const NEW_TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=public_repo&description=Bug%20Hunter'
const link = 'font-medium text-teal-600 hover:underline dark:text-teal-400'

function Status({ s }: { s: GitHubSettings }) {
  const check = s.check
  if (s.source === 'none') {
    return (
      <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900 ring-1 ring-red-200 dark:bg-red-500/10 dark:text-red-200 dark:ring-red-500/30">
        {s.unreadable
          ? 'The saved token can’t be read any more (the server’s JWT_SECRET changed). Enter it again below.'
          : 'Not connected. Add a token below to send fixes from the website.'}
      </div>
    )
  }
  return (
    <div className="space-y-2 text-sm">
      {check?.ok ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-green-100 px-1.5 py-0.5 text-xs font-medium text-green-800 dark:bg-green-500/15 dark:text-green-300">
            Connected
          </span>
          <span>
            as{' '}
            <a href={`https://github.com/${check.login}`} target="_blank" rel="noreferrer" className={link}>
              @{check.login}
            </a>
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            · {check.kind} token {s.token_hint}
            {check.scopes && ` · scopes: ${check.scopes.join(', ') || 'none'}`}
          </span>
        </div>
      ) : (
        <ErrorBox message={check?.error ?? 'Couldn’t check the token'} />
      )}
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {s.source === 'website'
          ? `Saved on this page${s.updated_at ? ` · ${formatDate(s.updated_at)}` : ''}.`
          : 'From GITHUB_TOKEN in the .env file. A token saved here replaces it.'}
      </p>
      {check?.warning && (
        <div className="rounded-md bg-amber-50 px-3 py-2 text-amber-900 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/30">
          {check.warning}
        </div>
      )}
    </div>
  )
}

export default function GitHubSettingsPage() {
  const [settings, setSettings] = useState<GitHubSettings | null>(null)
  const [token, setToken] = useState('')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const show = (s: GitHubSettings) => {
    setSettings(s)
    setName(s.author_name)
    setEmail(s.author_email)
  }

  // Saved elsewhere (another tab or admin session): refresh the status, but never overwrite what's being typed.
  useLive(['github'], () => {
    api.githubSettings().then(setSettings).catch(() => {})
  })
  useEffect(() => {
    api.githubSettings().then(show).catch((e: Error) => setError(e.message))
  }, [])

  const save = async (body: Parameters<typeof api.saveGithubSettings>[0], done: string) => {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      show(await api.saveGithubSettings(body))
      setToken('')
      setNotice(done)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }

  const saveToken = (e: FormEvent) => {
    e.preventDefault()
    save({ token: token.trim(), author_name: name, author_email: email }, 'Token checked with GitHub and saved.')
  }

  const saveAuthor = (e: FormEvent) => {
    e.preventDefault()
    save({ author_name: name, author_email: email }, 'Commit author saved.')
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title="Accounts">
        Your GitHub account, and your accounts on the platforms that pay. Only you (the admin) can see this page.
      </PageHeader>
      <div>
        <h2 className="text-xl font-bold">GitHub</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          The account Bug Hunter uses to fork repositories, push fixes and open pull requests from{' '}
          <Link to="/reviews?tab=send" className={link}>
            To send
          </Link>
          .
        </p>
      </div>
      <ErrorBox message={error} />
      {notice && <Notice>{notice}</Notice>}

      <Card className="space-y-3 p-5">
        <h2 className="font-semibold">Connection</h2>
        {settings ? <Status s={settings} /> : !error && <Spinner />}
      </Card>

      <Card className="p-5">
        <form onSubmit={saveToken} className="space-y-3">
          <h2 className="font-semibold">{settings?.source === 'website' ? 'Replace the token' : 'Add a token'}</h2>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-400">
            <li>
              <a href={NEW_TOKEN_URL} target="_blank" rel="noreferrer" className={link}>
                Make a classic token on GitHub ↗
              </a>{' '}
              (signed in as the account that should send the fixes).
            </li>
            <li>
              Keep the <code>public_repo</code> scope ticked (use <code>repo</code> instead for private repositories),
              choose an expiry date, and click <strong>Generate token</strong>.
            </li>
            <li>Copy the token and paste it here. Bug Hunter checks it with GitHub before saving it.</li>
          </ol>
          <label className="block">
            <Label>Token</Label>
            <PasswordInput
              required
              autoComplete="off"
              spellCheck={false}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="ghp_…"
            />
          </label>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            It’s stored encrypted and never shown again. Only its last four characters are.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy || !token.trim()}>
              {busy ? <Spinner /> : null} Check and save
            </Button>
            {settings?.source === 'website' && (
              <Button
                type="button"
                variant="danger"
                disabled={busy}
                onClick={() => {
                  if (confirm('Remove the saved token? Sending fixes stops working until you add one again.'))
                    save({ remove_token: true, author_name: name, author_email: email }, 'Token removed.')
                }}
              >
                Remove token
              </Button>
            )}
          </div>
        </form>
      </Card>

      <Card className="p-5">
        <form onSubmit={saveAuthor} className="space-y-3">
          <h2 className="font-semibold">Commit author</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            The name and email on the commits Bug Hunter pushes. Leave them empty to use your GitHub name and GitHub’s
            private “noreply” email, which keeps your real email address out of public commits.
          </p>
          <label className="block">
            <Label hint="(optional)">Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={255} placeholder="Your GitHub name" />
          </label>
          <label className="block">
            <Label hint="(optional)">Email</Label>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={255} placeholder="12345+you@users.noreply.github.com" />
          </label>
          <Button type="submit" variant="secondary" disabled={busy}>
            Save commit author
          </Button>
        </form>
      </Card>
    </div>
  )
}
