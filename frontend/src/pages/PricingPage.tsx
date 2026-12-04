import { Link } from 'react-router-dom'
import Reveal from '../components/Reveal'
import { Tilt } from '../components/motion'
import { SITE } from '../site'

type Tier = {
  name: string
  price: string
  cadence?: string
  tagline: string
  features: string[]
  cta: { to: string; label: string }
  featured?: boolean
}

const TIERS: Tier[] = [
  {
    name: 'Solo',
    price: 'Free',
    tagline: 'For a single side project you want to keep online.',
    features: [
      '1 watched site',
      'Health checks every 5 minutes',
      'Incident timeline on the dashboard',
      'Diagnosis of what broke',
      'Fixes opened as pull requests for you to approve',
    ],
    cta: { to: '/login', label: 'Get started' },
  },
  {
    name: 'Team',
    price: '$49',
    cadence: '/month',
    tagline: 'For small teams without a 24/7 on-call rotation.',
    features: [
      'Up to 10 watched sites',
      'Health checks every minute',
      'Error-log ingest and deeper diagnosis',
      'Auto-fix with sandbox-tested changes',
      'Auto-merge and host redeploy (opt-in, per site)',
      'Email alerts at every step of an incident',
    ],
    cta: { to: '/login', label: 'Start a team' },
    featured: true,
  },
  {
    name: 'Business',
    price: 'Custom',
    tagline: 'For teams running many production services.',
    features: [
      'Unlimited watched sites',
      'Preview-deploy verification before merge',
      'Per-site automation policies and roles',
      'Priority checks and support',
      'Single sign-on and audit trail',
    ],
    cta: { to: '/contact', label: 'Talk to us' },
  },
]

function Check() {
  return (
    <svg viewBox="0 0 24 24" className="mt-0.5 h-4 w-4 shrink-0 text-teal-500 dark:text-teal-400" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6L9 17l-5-5" />
    </svg>
  )
}

export default function PricingPage() {
  return (
    <div className="relative space-y-16 py-6">
      <div aria-hidden className="dot-grid pointer-events-none absolute inset-x-0 -top-16 -z-10 h-72" />
      <Reveal className="mx-auto max-w-2xl text-center">
        <h1 className="text-4xl font-bold tracking-tight text-balance sm:text-5xl">
          Pricing that scales with <span className="text-gradient">your sites</span>
        </h1>
        <p className="mt-5 text-lg text-slate-600 text-pretty dark:text-slate-300">
          Start free with one site. Move up when you want {SITE.name} watching more of them and healing them on its own.
          No per-incident fees.
        </p>
      </Reveal>

      <div className="grid items-stretch gap-6 lg:grid-cols-3">
        {TIERS.map((t, i) => (
          <Reveal key={t.name} delay={i * 90} className="h-full">
            <Tilt max={5} className="h-full">
              <div
                className={`flex h-full flex-col rounded-2xl p-7 backdrop-blur-sm transition-colors ${
                  t.featured
                    ? 'bg-white/90 shadow-[0_24px_60px_-24px_rgba(13,148,136,0.5)] ring-2 ring-teal-400 dark:bg-slate-900/80 dark:ring-teal-500/50'
                    : 'bg-white/80 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_32px_-20px_rgba(15,23,42,0.3)] ring-1 ring-slate-200/80 hover:ring-teal-200 dark:bg-slate-900/70 dark:ring-slate-700/70 dark:hover:ring-teal-500/40'
                }`}
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-semibold">{t.name}</h2>
                  {t.featured && (
                    <span className="rounded-full bg-gradient-to-br from-teal-500 to-emerald-600 px-2.5 py-0.5 text-xs font-semibold text-white">
                      Most popular
                    </span>
                  )}
                </div>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t.tagline}</p>
                <div className="mt-5 flex items-baseline gap-1">
                  <span className="text-4xl font-bold tracking-tight">{t.price}</span>
                  {t.cadence && <span className="text-sm text-slate-500 dark:text-slate-400">{t.cadence}</span>}
                </div>

                <ul className="mt-6 flex-1 space-y-3 text-sm">
                  {t.features.map((f) => (
                    <li key={f} className="flex gap-2.5 text-slate-700 dark:text-slate-200">
                      <Check />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>

                <Link
                  to={t.cta.to}
                  className={`mt-8 inline-flex items-center justify-center rounded-xl px-5 py-2.5 text-sm font-semibold transition active:scale-[0.98] ${
                    t.featured
                      ? 'btn-liquid bg-gradient-to-br from-teal-500 to-emerald-600 text-white shadow-[0_6px_22px_-6px_rgba(13,148,136,0.75)] hover:shadow-[0_10px_28px_-6px_rgba(13,148,136,0.9)]'
                      : 'bg-white/70 text-slate-700 ring-1 ring-slate-300 hover:bg-white hover:ring-slate-400 dark:bg-slate-900/70 dark:text-slate-200 dark:ring-slate-600 dark:hover:bg-slate-800'
                  }`}
                >
                  {t.cta.label}
                </Link>
              </div>
            </Tilt>
          </Reveal>
        ))}
      </div>

      <Reveal as="section" className="rounded-3xl bg-gradient-to-br from-teal-50 to-emerald-50 px-6 py-10 text-center ring-1 ring-teal-100 dark:from-teal-500/10 dark:to-emerald-500/5 dark:ring-teal-500/20">
        <h2 className="text-2xl font-bold tracking-tight">Every plan, the same promise</h2>
        <p className="mx-auto mt-3 max-w-2xl text-slate-600 dark:text-slate-300">
          Nothing is installed on your server. Fixes are proven in a sandbox before they ship, pull requests come from
          your own GitHub account, and you decide how far the automation goes.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link to="/docs" className="rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-slate-900 ring-1 ring-slate-200 transition hover:bg-slate-50 active:scale-[0.98] dark:bg-slate-900 dark:text-white dark:ring-slate-700 dark:hover:bg-slate-800">
            See how it works
          </Link>
          <Link to="/contact" className="rounded-xl px-5 py-2.5 text-sm font-semibold text-teal-700 ring-1 ring-teal-300 transition hover:bg-teal-50 active:scale-[0.98] dark:text-teal-300 dark:ring-teal-500/40 dark:hover:bg-teal-500/10">
            Add your site
          </Link>
        </div>
      </Reveal>

      <p className="text-center text-sm text-slate-500 dark:text-slate-400">
        Accounts are created by your administrator. Prices shown are placeholders for this preview.
      </p>
    </div>
  )
}
