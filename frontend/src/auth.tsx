import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { api, setUnauthorizedHandler, tokenStore, type User } from './api'
import { AuthContext } from './authContext'
import { setLiveSessionEndedHandler, startLive, stopLive, useLive } from './live'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  // Only show "loading" if there's a saved session to check.
  const [loading, setLoading] = useState(() => tokenStore.get() !== null)
  const [sessionNote, setSessionNote] = useState<string | null>(null)

  // Logging out ends the session on the server too, so a copied token stops working.
  const logout = useCallback(() => {
    if (tokenStore.get()) api.logout().catch(() => {})
    tokenStore.clear()
    setUser(null)
  }, [])

  useEffect(() => {
    setUnauthorizedHandler((reason) => {
      tokenStore.clear()
      setUser(null)
      if (reason.startsWith('Your session ended')) setSessionNote(reason)
    })
    if (!tokenStore.get()) return
    api
      .me()
      .then(setUser)
      .catch(() => tokenStore.clear())
      .finally(() => setLoading(false))
  }, [logout])

  // Live updates while signed in (see live.ts). Account changes (name, role, disabled, signed in elsewhere)
  // show up at once: the "users" topic re-checks who we are, and a 401 signs this tab out with the reason.
  const signedIn = user !== null
  useEffect(() => {
    if (!signedIn) return
    setLiveSessionEndedHandler(() => {
      api.me().then(setUser).catch(() => {})
    })
    startLive()
    return stopLive
  }, [signedIn])
  useLive(['users'], () => {
    if (tokenStore.get()) api.me().then(setUser).catch(() => {})
  })

  const login = async (email: string, password: string) => {
    const { access_token } = await api.login(email, password)
    tokenStore.set(access_token)
    setSessionNote(null)
    setUser(await api.me())
  }

  return <AuthContext.Provider value={{ user, loading, login, logout, sessionNote }}>{children}</AuthContext.Provider>
}
