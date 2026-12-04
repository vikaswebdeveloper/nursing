import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, tokenStore } from '../api'
import { useAuth } from '../authContext'
import { Button, Card, ErrorBox, Input, Label, Notice, PageHeader, PasswordInput } from '../components/ui'

export default function ProfilePage() {
  const { user } = useAuth()
  const [fullName, setFullName] = useState(user?.full_name ?? '')
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const save = async (body: Parameters<typeof api.updateMe>[0], done: string) => {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const saved = await api.updateMe(body)
      // A new password ends every other session; this one gets a fresh token.
      if (saved.access_token) tokenStore.set(saved.access_token)
      setNotice(done)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
    } finally {
      setBusy(false)
    }
  }

  const saveName = (e: FormEvent) => {
    e.preventDefault()
    save({ full_name: fullName }, 'Name saved. It will show everywhere after a page reload.')
  }

  const savePassword = (e: FormEvent) => {
    e.preventDefault()
    save({ current_password: current, new_password: next }, 'Password changed. You were logged out everywhere else.').then(() => {
      setCurrent('')
      setNext('')
    })
  }

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <PageHeader title="Profile">
        {user?.email}
        {user?.role === 'admin' && ' · admin'}
      </PageHeader>
      <ErrorBox message={error} />
      {notice && <Notice>{notice}</Notice>}

      <Card className="p-5">
        <form onSubmit={saveName} className="space-y-3">
          <h2 className="font-semibold">Your name</h2>
          <label className="block">
            <Label>Full name</Label>
            <Input value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </label>
          <Button type="submit" disabled={busy}>
            Save name
          </Button>
        </form>
      </Card>

      <Card className="p-5">
        <form onSubmit={savePassword} className="space-y-3">
          <h2 className="font-semibold">Change password</h2>
          <label className="block">
            <Label>Current password</Label>
            <PasswordInput required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
          </label>
          <label className="block">
            <Label hint="(min 8 characters)">New password</Label>
            <PasswordInput required minLength={8} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
          </label>
          <Button type="submit" disabled={busy}>
            Change password
          </Button>
        </form>
      </Card>

      {user?.role === 'admin' && (
        <Card className="flex flex-wrap items-center gap-3 p-5">
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">GitHub account</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              The account used to fork, push and open pull requests.
            </p>
          </div>
          <Link
            to="/profile/github"
            className="rounded-md bg-gradient-to-b from-teal-500 to-teal-600 px-3 py-1.5 text-sm font-medium text-white shadow-[0_2px_12px_-3px_rgba(13,148,136,0.6)] transition hover:from-teal-400 hover:to-teal-500 hover:shadow-[0_2px_18px_-3px_rgba(13,148,136,0.8)]"
          >
            GitHub settings →
          </Link>
        </Card>
      )}
    </div>
  )
}
