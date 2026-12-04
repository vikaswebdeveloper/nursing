import { lazy, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './auth'
import { useAuth } from './authContext'
import Layout from './components/Layout'
import { EmptyState } from './components/ui'
// HomePage and LoginPage load eagerly (first paint); every other page is code-split into its own
// chunk and fetched on demand, so the initial bundle stays small.
import HomePage from './pages/HomePage'
import LoginPage from './pages/LoginPage'
import { ThemeProvider } from './theme'

const DashboardPage = lazy(() => import('./pages/DashboardPage'))
const GitHubSettingsPage = lazy(() => import('./pages/GitHubSettingsPage'))
const DocsPage = lazy(() => import('./pages/DocsPages').then((m) => ({ default: m.DocsPage })))
const FaqPage = lazy(() => import('./pages/DocsPages').then((m) => ({ default: m.FaqPage })))
const GettingStartedPage = lazy(() => import('./pages/DocsPages').then((m) => ({ default: m.GettingStartedPage })))
const AboutPage = lazy(() => import('./pages/InfoPages').then((m) => ({ default: m.AboutPage })))
const ContactPage = lazy(() => import('./pages/InfoPages').then((m) => ({ default: m.ContactPage })))
const NotFoundPage = lazy(() => import('./pages/InfoPages').then((m) => ({ default: m.NotFoundPage })))
const DisclosurePage = lazy(() => import('./pages/LegalPages').then((m) => ({ default: m.DisclosurePage })))
const PrivacyPage = lazy(() => import('./pages/LegalPages').then((m) => ({ default: m.PrivacyPage })))
const TermsPage = lazy(() => import('./pages/LegalPages').then((m) => ({ default: m.TermsPage })))
const PricingPage = lazy(() => import('./pages/PricingPage'))
const ProfilePage = lazy(() => import('./pages/ProfilePage'))
const ReportPage = lazy(() => import('./pages/ReportPage'))
const ReviewsPage = lazy(() => import('./pages/ReviewsPage'))
const ScanPage = lazy(() => import('./pages/ScanPage'))
const MaintenancePage = lazy(() => import('./pages/MaintenancePage'))
const ScansPage = lazy(() => import('./pages/ScansPage'))
const SubmissionsPage = lazy(() => import('./pages/SubmissionsPage'))
const UsagePage = lazy(() => import('./pages/UsagePage'))
const ActivityPage = lazy(() => import('./pages/ActivityPage'))
const UsersPage = lazy(() => import('./pages/UsersPage'))

function RequireAuth({ children, admin = false }: { children: ReactNode; admin?: boolean }) {
  const { user, loading } = useAuth()
  if (loading) return <EmptyState>Loading…</EmptyState>
  if (!user) return <Navigate to="/login" replace />
  if (admin && user.role !== 'admin') return <Navigate to="/dashboard" replace />
  return children
}

const authed = (page: ReactNode, admin = false) => <RequireAuth admin={admin}>{page}</RequireAuth>

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<HomePage />} />

              {/* public pages */}
              <Route path="/login" element={<LoginPage />} />
              <Route path="/docs" element={<DocsPage />} />
              <Route path="/docs/getting-started" element={<GettingStartedPage />} />
              <Route path="/faq" element={<FaqPage />} />
              <Route path="/legal/privacy" element={<PrivacyPage />} />
              <Route path="/legal/terms" element={<TermsPage />} />
              <Route path="/legal/disclosure" element={<DisclosurePage />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/contact" element={<ContactPage />} />
              <Route path="/pricing" element={<PricingPage />} />

              {/* signed-in pages */}
              <Route path="/dashboard" element={authed(<DashboardPage />)} />
              <Route path="/maintenance" element={authed(<MaintenancePage />, true)} />
              <Route path="/scans" element={authed(<ScansPage />)} />
              <Route path="/scans/:scanId" element={authed(<ScanPage />)} />
              <Route path="/reviews" element={authed(<ReviewsPage />)} />
              <Route path="/findings/:findingId/report" element={authed(<ReportPage />)} />
              <Route path="/submissions" element={authed(<SubmissionsPage />, true)} />
              <Route path="/profile" element={authed(<ProfilePage />)} />
              <Route path="/profile/github" element={authed(<GitHubSettingsPage />, true)} />
              <Route path="/users" element={authed(<UsersPage />, true)} />
              <Route path="/usage" element={authed(<UsagePage />, true)} />
              <Route path="/activity" element={authed(<ActivityPage />, true)} />

              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  )
}
