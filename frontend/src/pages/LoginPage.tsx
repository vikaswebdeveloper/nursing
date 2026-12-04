import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../authContext'
import { LogoMark } from '../components/Logo'
import { Button, Card, ErrorBox, Input, Label, PasswordInput } from '../components/ui'
import Reveal from '../components/Reveal'
import { SITE } from '../site'

/** Ask the browser to save the login (Chrome/Edge: Credential Management API). A single-page app never reloads
 *  after signing in, so without this some browsers don't notice the login worked and never offer to save it. */
function rememberLogin(email: string, password: string) {
  const w = window as unknown as {
    PasswordCredential?: new (data: { id: string; password: string; name?: string }) => Credential
  }
  if (!w.PasswordCredential || !navigator.credentials?.store) return
  navigator.credentials.store(new w.PasswordCredential({ id: email, password, name: email })).catch(() => {})
}

export default function LoginPage() {
  const { user, login, sessionNote } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (user) return <Navigate to="/dashboard" replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await login(email, password)
      rememberLogin(email, password)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative flex justify-center py-16">
      <Reveal className="w-full max-w-sm">
      <Card className="w-full p-7">
        <div className="logo mb-5 flex items-center gap-3">
          <LogoMark size="lg" />
          <div>
            <h1 className="text-xl font-bold leading-tight">Sign in to {SITE.name}</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">Use the account your admin created.</p>
          </div>
        </div>
        {sessionNote && (
          <div className="mb-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/30">
            {sessionNote}. Sign in again. Only one session per account is allowed at a time.
          </div>
        )}
        {/* name/id/autocomplete let the browser recognise this as a login form and offer to save it */}
        <form onSubmit={submit} method="post" action="/login" className="space-y-4">
          <label className="block" htmlFor="login-email">
            <Label>Email</Label>
            <Input
              id="login-email"
              name="username"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label className="block" htmlFor="login-password">
            <Label>Password</Label>
            <PasswordInput
              id="login-password"
              name="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <ErrorBox message={error} />
          <Button type="submit" disabled={busy} className="w-full">
            {busy ? 'Signing in…' : 'Sign in'}
          </Button>
        </form>
      </Card>
      </Reveal>
    </div>
  )
}
