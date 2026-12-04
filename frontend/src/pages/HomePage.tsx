import { lazy, Suspense, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../authContext'
import Reveal from '../components/Reveal'
import { Counter, Magnetic, Tilt } from '../components/motion'
import { SITE } from '../site'

// Lazy so GSAP ships only with the homepage chunk, never the app bundle.
const LifecycleStory = lazy(() => import('../components/LifecycleStory'))

// Headline split into words so each can rise into place, staggered.
const HEADLINE: { t: string; accent?: boolean }[] = [
  { t: 'Your' }, { t: 'sites,' }, { t: 'watched' }, { t: '-' },
  { t: 'and', accent: true }, { t: 'healed', accent: true },
  { t: 'while' }, { t: 'you' }, { t: 'sleep.' },
]

// The lifecycle Nursing runs for every site it watches.
const LIFECYCLE: { name: string; text: string }[] = [
  { name: 'Watch', text: 'Add a site; it is checked on an interval, around the clock.' },
  { name: 'Detect', text: 'The moment it goes down or starts erroring, an incident opens.' },
  { name: 'Diagnose', text: 'Agents read the logs and the code to pin down the real cause.' },
  { name: 'Fix', text: 'A fix is written and proven in a sandbox before production.' },
  { name: 'Deploy', text: 'It merges to main from your GitHub; your host redeploys.' },
  { name: 'Notify', text: 'You get an email at every step, cause and link included.' },
]

const FEATURES: { title: string; text: string; icon: ReactNode }[] = [
  {
    title: 'Always watching',
    text: 'Interval health checks catch outages and error spikes the moment they happen, so no one has to watch a dashboard.',
    icon: <path d="M12 7v5l3 2 M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z" />,
  },
  {
    title: 'Finds the real cause',
    text: 'Nursing ingests your logs and stack traces, reads the surrounding code, and tells you what actually broke, in plain language.',
    icon: <path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M20 20l-4-4" />,
  },
  {
    title: 'Heals itself',
    text: 'It writes a fix and runs your tests in an isolated sandbox first, so only a change that actually works reaches a pull request.',
    icon: <path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z" />,
  },
  {
    title: 'Ships to production',
    text: 'Verified fixes merge to main from your own GitHub account; your host redeploys automatically. You set how far it goes.',
    icon: <path d="M12 3v12 M7 10l5 5 5-5 M4 20h16" />,
  },
  {
    title: 'Emails you the story',
    text: 'Down, fix opened, merged and deployed, recovered: the right people get a clear message at every stage.',
    icon: <path d="M3 6l9 7 9-7 M3 6h18v12H3z" />,
  },
  {
    title: 'Safe by design',
    text: 'Secrets are redacted from every log and email, fixes merge only after sandbox tests pass, and pushes use your token, never ours.',
    icon: <path d="M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z M9 12l2 2 4-4" />,
  },
]

function Icon({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-teal-50 to-emerald-50 text-teal-600 ring-1 ring-teal-100 dark:from-teal-500/15 dark:to-emerald-500/10 dark:text-teal-300 dark:ring-teal-500/20">
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {children}
      </svg>
    </span>
  )
}

function PrimaryCta({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Magnetic>
      <Link
        to={to}
        className="btn-liquid inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-[0_6px_22px_-6px_rgba(13,148,136,0.75)] transition hover:shadow-[0_10px_28px_-6px_rgba(13,148,136,0.9)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-500"
      >
        {children}
      </Link>
    </Magnetic>
  )
}

function SecondaryCta({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Magnetic strength={0.2}>
      <Link
        to={to}
        className="inline-flex items-center gap-2 rounded-xl bg-white/70 px-5 py-2.5 text-sm font-semibold text-slate-700 ring-1 ring-slate-300 backdrop-blur transition hover:bg-white hover:ring-slate-400 dark:bg-slate-900/70 dark:text-slate-200 dark:ring-slate-600 dark:hover:bg-slate-800"
      >
        {children}
      </Link>
    </Magnetic>
  )
}

// One heartbeat unit is 160 wide: a long flat baseline, a small P bump, then a sharp QRS spike.
// Two beats plus a little flat fill the 360-wide monitor trace.
const ECG_UNIT = 'h60 l6 -6 l6 6 h6 l5 -26 l6 40 l5 -14 h66'
const ECG_PATH = `M0 40 ${ECG_UNIT} ${ECG_UNIT} h40`

// A small, lightweight "live monitor" visual for the hero. Pure SVG + CSS, no images.
function MonitorPanel() {
  const rows = [
    { host: 'api.acme.io', state: 'Healthy', dot: 'bg-emerald-500', pill: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/25' },
    { host: 'shop.acme.io', state: 'Healing', dot: 'bg-amber-500', pill: 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/25' },
    { host: 'blog.acme.io', state: 'Recovered', dot: 'bg-teal-500', pill: 'bg-teal-50 text-teal-700 ring-teal-200 dark:bg-teal-500/15 dark:text-teal-300 dark:ring-teal-500/25' },
  ]
  return (
    <div className="relative w-full max-w-md rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-[0_24px_60px_-24px_rgba(13,148,136,0.45)] backdrop-blur dark:border-slate-700/70 dark:bg-slate-900/80">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <span className="relative flex h-2.5 w-2.5">
            <span className="status-pulse absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
          </span>
          Live monitor
        </div>
        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">99.98% uptime</span>
      </div>

      {/* Live cardiac-monitor trace: dim baseline waveform + a bright head sweeping left to right. */}
      <div className="mt-4 overflow-hidden">
        <svg viewBox="0 0 360 64" className="h-16 w-full text-teal-500 dark:text-teal-400" fill="none" aria-hidden="true" preserveAspectRatio="none">
          <defs>
            <linearGradient id="ecg-head" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="white" stopOpacity="0" />
              <stop offset="0.7" stopColor="white" stopOpacity="0.5" />
              <stop offset="1" stopColor="white" stopOpacity="1" />
            </linearGradient>
            <mask id="ecg-mask">
              <rect className="ecg-sweep" x="0" y="0" width="150" height="64" fill="url(#ecg-head)" />
            </mask>
          </defs>
          {/* Only the flowing beam: a bright head with a fading trail, no permanent baseline behind it. */}
          <path d={ECG_PATH} stroke="currentColor" strokeWidth="2.75" strokeLinecap="round" strokeLinejoin="round" mask="url(#ecg-mask)" />
        </svg>
      </div>

      <div className="mt-3 space-y-2">
        {rows.map((r) => (
          <div key={r.host} className="flex items-center justify-between rounded-xl bg-slate-50/80 px-3 py-2 ring-1 ring-slate-200/70 dark:bg-slate-800/50 dark:ring-slate-700/60">
            <div className="flex items-center gap-2 text-sm font-medium">
              <span className={`h-2 w-2 rounded-full ${r.dot}`} />
              {r.host}
            </div>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${r.pill}`}>{r.state}</span>
          </div>
        ))}
      </div>

      <div className="mt-4 flex items-center gap-2 rounded-xl bg-gradient-to-r from-teal-50 to-emerald-50 px-3 py-2 text-xs text-teal-800 ring-1 ring-teal-100 dark:from-teal-500/10 dark:to-emerald-500/10 dark:text-teal-200 dark:ring-teal-500/20">
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5" /></svg>
        Fix merged to <strong className="font-semibold">main</strong>, redeploying, owner emailed.
      </div>
    </div>
  )
}

export default function HomePage() {
  const { user } = useAuth()
  const primary = user ? { to: '/dashboard', label: 'Go to dashboard' } : { to: '/login', label: 'Log in' }

  return (
    <div className="space-y-24 py-6">
      {/* Hero - fills the first screen so the pinned story below starts cleanly, no dead gap */}
      <section className="relative flex min-h-[82vh] items-center">
        <div aria-hidden className="dot-grid pointer-events-none absolute inset-x-0 -top-24 -z-10 h-[32rem]" />
        <div className="grid w-full items-center gap-12 lg:grid-cols-2">
          <div className="text-center lg:text-left">
            <h1 className="text-4xl font-bold tracking-tight text-balance sm:text-5xl">
              {HEADLINE.map((w, i) => (
                <span key={i} className={`word ${w.accent ? 'text-gradient' : ''}`} style={{ '--wi': i } as CSSProperties}>{w.t}</span>
              ))}
            </h1>
            <Reveal delay={450}>
              <p className="mt-5 max-w-xl text-lg text-slate-600 text-pretty lg:mx-0 mx-auto dark:text-slate-300">
                {SITE.name} keeps an eye on your live sites around the clock. When one breaks, it reads the logs,
                finds the cause, writes and tests a fix, ships it to production, and emails you the whole story.
              </p>
              <div className="mt-8 flex flex-wrap justify-center gap-3 lg:justify-start">
                <PrimaryCta to={primary.to}>{primary.label}</PrimaryCta>
                <SecondaryCta to="/docs">See how it works</SecondaryCta>
              </div>
              {!user && (
                <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">Accounts are created by your administrator.</p>
              )}
            </Reveal>
          </div>
          <Reveal delay={200} className="flex justify-center lg:justify-end">
            <div className="float-y">
              <Tilt max={7}>
                <MonitorPanel />
              </Tilt>
            </div>
          </Reveal>
        </div>
      </section>

      {/* Lifecycle: a pinned, scroll-driven story on desktop; a simple stepper on mobile */}
      <Suspense fallback={null}>
        <LifecycleStory />
      </Suspense>
      <section aria-labelledby="lifecycle-heading" className="lg:hidden">
        <div className="text-center">
          <p className="text-sm font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-400">How it works</p>
          <h2 id="lifecycle-heading" className="mt-2 text-3xl font-bold tracking-tight">From outage to all-clear, on its own</h2>
        </div>
        <ol className="mt-10 grid gap-6 sm:grid-cols-2">
          {LIFECYCLE.map((step, i) => (
            <Reveal as="li" key={step.name} delay={i * 80} className="flex gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-teal-500 to-emerald-600 text-sm font-bold text-white">{i + 1}</span>
              <div>
                <h3 className="font-semibold">{step.name}</h3>
                <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">{step.text}</p>
              </div>
            </Reveal>
          ))}
        </ol>
      </section>

      {/* Trust strip - a single tinted band with big stats, breaks the card rhythm */}
      <Reveal as="section" className="rounded-3xl bg-gradient-to-br from-teal-50 to-emerald-50 px-6 py-12 ring-1 ring-teal-100 dark:from-teal-500/10 dark:to-emerald-500/5 dark:ring-teal-500/20">
        <dl className="grid gap-8 text-center sm:grid-cols-3">
          <div>
            <dt className="text-4xl font-bold tracking-tight text-gradient tabular-nums sm:text-5xl">
              <Counter value={99.98} decimals={2} suffix="%" />
            </dt>
            <dd className="mt-2 text-sm text-slate-600 dark:text-slate-300">Uptime we design for</dd>
          </div>
          <div>
            <dt className="text-4xl font-bold tracking-tight text-gradient tabular-nums sm:text-5xl">
              <Counter value={5} prefix="<" suffix=" min" />
            </dt>
            <dd className="mt-2 text-sm text-slate-600 dark:text-slate-300">From alert to a tested fix</dd>
          </div>
          <div>
            <dt className="text-4xl font-bold tracking-tight text-gradient tabular-nums sm:text-5xl">
              <Counter value={24} suffix="/7" />
            </dt>
            <dd className="mt-2 text-sm text-slate-600 dark:text-slate-300">Eyes on your sites, always</dd>
          </div>
        </dl>
      </Reveal>

      {/* Features - borderless, airy, not boxed cards */}
      <section aria-labelledby="features-heading">
        <Reveal className="max-w-2xl">
          <h2 id="features-heading" className="text-3xl font-bold tracking-tight">Built to keep you online</h2>
          <p className="mt-3 text-slate-600 dark:text-slate-300">
            A team of AI agents doing the on-call work, with guardrails you set.
          </p>
        </Reveal>
        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f, i) => (
            <Reveal key={f.title} delay={(i % 3) * 90}>
              <Tilt max={6} className="h-full">
                <div className="group h-full rounded-2xl bg-white/80 p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_32px_-20px_rgba(15,23,42,0.3)] ring-1 ring-slate-200/80 backdrop-blur-sm transition-colors hover:ring-teal-200 dark:bg-slate-900/70 dark:ring-slate-700/70 dark:hover:ring-teal-500/40">
                  <span className="inline-flex transition-transform duration-200 group-hover:-translate-y-1">
                    <Icon>{f.icon}</Icon>
                  </span>
                  <h3 className="mt-4 text-lg font-semibold">{f.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{f.text}</p>
                </div>
              </Tilt>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Human in the loop */}
      <Reveal as="section" className="relative overflow-hidden rounded-3xl bg-slate-900 px-6 py-12 text-center text-white sm:px-12 dark:ring-1 dark:ring-teal-500/20">
        <div aria-hidden className="aurora pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-teal-500/20 blur-3xl" />
        <div aria-hidden className="aurora pointer-events-none absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-emerald-500/15 blur-3xl" style={{ animationDelay: '-9s' }} />
        <h2 className="relative text-2xl font-bold tracking-tight sm:text-3xl">You decide how far it goes</h2>
        <p className="relative mx-auto mt-3 max-w-2xl text-slate-300">
          Pull requests are opened from <strong className="text-white">your own GitHub account</strong>, never ours.
          Fixes merge only after they pass your tests in a sandbox. Turn on hands-off healing when you trust it, or
          keep every fix as a draft to approve yourself.
        </p>
        <div className="relative mt-7 flex flex-wrap justify-center gap-3">
          <Link to={primary.to} className="rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-slate-900 transition hover:bg-slate-100 active:scale-[0.98]">
            {primary.label}
          </Link>
          <Link to="/docs/getting-started" className="rounded-xl px-5 py-2.5 text-sm font-semibold text-white ring-1 ring-white/30 transition hover:bg-white/10 active:scale-[0.98]">
            Getting started
          </Link>
        </div>
      </Reveal>
    </div>
  )
}
