import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, type User } from '../api'
import { Button, Card, EmptyState, ErrorBox, Input, Label, PasswordInput } from '../components/ui'
import { formatDate, isLockedUntil } from '../format'
import { useLive } from '../live'

function AddUserForm({ onAdded }: { onAdded: () => void }) {
  const [email, setEmail] = useState('')
  const [fullName, setFullName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await api.createUser({ email, full_name: fullName, password })
      setEmail('')
      setFullName('')
      setPassword('')
      onAdded()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create user')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="p-4">
      <h2 className="mb-3 font-semibold">Add a user</h2>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-4 sm:items-end">
        <label>
          <Label>Email</Label>
          <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          <Label>Name</Label>
          <Input required value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </label>
        <label>
          <Label hint="(min 8)">Temporary password</Label>
          <PasswordInput required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <Button type="submit" disabled={busy}>
          {busy ? 'Adding…' : 'Add user'}
        </Button>
      </form>
      <div className="mt-3">
        <ErrorBox message={error} />
      </div>
    </Card>
  )
}

export default function UsersPage() {
  const [users, setUsers] = useState<User[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    api.listUsers().then(setUsers).catch((e: Error) => setError(e.message))
  }, [])

  useEffect(load, [load])
  useLive(['users'], load)

  const act = async (fn: () => Promise<unknown>) => {
    setError(null)
    try {
      await fn()
      load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed')
    }
  }

  const resetPassword = (u: User) => {
    const pw = prompt(`New password for ${u.email} (min 8 characters):`)
    if (pw) act(() => api.updateUser(u.id, { password: pw }))
  }

  const remove = (u: User) => {
    if (confirm(`Delete ${u.email}? Their repositories and scans are deleted too.`)) {
      act(() => api.deleteUser(u.id))
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Users</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">Only you (the admin) can add users. There is no public sign-up.</p>
      </div>
      <AddUserForm onAdded={load} />
      <ErrorBox message={error} />
      <Card>
        {users === null ? (
          <EmptyState>Loading…</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-2 font-medium">Name</th>
                  <th className="px-4 py-2 font-medium">Email</th>
                  <th className="px-4 py-2 font-medium">Role</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                  <th className="px-4 py-2 font-medium">Added</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-2 font-medium">{u.full_name || <span className="font-normal text-slate-400 dark:text-slate-500">-</span>}</td>
                    <td className="px-4 py-2 text-slate-500 dark:text-slate-400">{u.email}</td>
                    <td className="px-4 py-2">{u.role}</td>
                    <td className="px-4 py-2">
                      {isLockedUntil(u.locked_until) ? (
                        <span className="text-amber-700 dark:text-amber-400" title={`Too many wrong passwords - locked until ${formatDate(u.locked_until ?? '')}`}>
                          🔒 Locked
                        </span>
                      ) : u.is_active ? (
                        <span className="text-green-700 dark:text-green-400">Active</span>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">Deactivated</span>
                      )}
                    </td>
                    <td className="px-4 py-2 text-slate-500 dark:text-slate-400">{formatDate(u.created_at)}</td>
                    <td className="px-4 py-2">
                      {u.role !== 'admin' && (
                        <div className="flex justify-end gap-2">
                          {isLockedUntil(u.locked_until) && (
                            <Button variant="secondary" onClick={() => act(() => api.updateUser(u.id, { unlock: true }))}>
                              Unlock
                            </Button>
                          )}
                          <Button variant="secondary" onClick={() => act(() => api.updateUser(u.id, { is_active: !u.is_active }))}>
                            {u.is_active ? 'Deactivate' : 'Activate'}
                          </Button>
                          <Button variant="secondary" onClick={() => resetPassword(u)}>
                            Reset password
                          </Button>
                          <Button variant="danger" onClick={() => remove(u)}>
                            Delete
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
