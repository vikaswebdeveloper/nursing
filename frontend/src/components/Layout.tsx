import { Suspense, useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { api, type Health } from '../api'
import { useAuth } from '../authContext'
import ErrorBoundary from './ErrorBoundary'
import Footer from './Footer'
import Navbar from './Navbar'
import { PageSkeleton } from './ui'

export default function Layout() {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const [health, setHealth] = useState<Health | null>(null)

  useEffect(() => {
    api.health().then(setHealth).catch(() => setHealth(null))
  }, [])

  return (
    <div className="flex min-h-screen flex-col">
      {user && health?.demo_mode && (
        <div className="bg-amber-100 px-4 py-1.5 print:hidden text-center text-xs text-amber-900 dark:bg-amber-500/15 dark:text-amber-200">
          <strong>Demo mode</strong> - scans return sample findings. Add a GROQ_API_KEY to the project's .env file for real scans.
        </div>
      )}
      <Navbar />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
        {/* A new key on every page change replays the enter animation (not on ?tab= changes). */}
        <div key={pathname} className="page-enter">
          <ErrorBoundary resetKey={pathname}>
            <Suspense fallback={<PageSkeleton />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </div>
      </main>
      <Footer />
    </div>
  )
}
