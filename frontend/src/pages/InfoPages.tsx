import { Link } from 'react-router-dom'
import { ButtonLink, Prose } from '../components/Prose'
import Reveal from '../components/Reveal'
import { SITE } from '../site'

const ADD_SITE_STEPS: { title: string; body: React.ReactNode }[] = [
  {
    title: 'Get an account',
    body: (
      <>
        Accounts are created by your administrator. Ask them to add you, then sign in at{' '}
        <Link to="/login">the login page</Link>.
      </>
    ),
  },
  {
    title: 'Add the site',
    body: (
      <>
        Open <Link to="/maintenance">Monitoring</Link> and add a site. You provide its public address (the URL to
        health-check), its GitHub repository (where fixes are pushed), how often to check it, and where alerts go.
      </>
    ),
  },
  {
    title: 'Forward error logs (optional)',
    body: (
      <>
        Health checks alone catch downtime. To let {SITE.name} diagnose the cause, point your app's error logging at the
        per-site ingest endpoint shown on the site's card, using the token it gives you. You push to it; it never reaches
        into your systems, and logs are redacted before they are stored.
      </>
    ),
  },
  {
    title: 'Choose how hands-off it is',
    body: (
      <>
        Turn on auto-merge and preview verification per site when you trust it, or keep every fix as a pull request you
        approve by hand. Add SMTP details to the project's <code>.env</code> to get the email at every step.
      </>
    ),
  },
]

export function AboutPage() {
  return (
    <Prose title={`About ${SITE.name}`} intro={SITE.tagline}>
      <p>
        {SITE.name} is self-healing monitoring for your live sites. It watches each site you add on an interval, around
        the clock. The moment one goes down or starts throwing errors, a team of AI agents reads the logs and the code,
        pins down the cause, and emails you what broke - in plain language.
      </p>
      <p>
        From there it writes a fix and proves it in an isolated sandbox against your tests. Only a change that actually
        works becomes a pull request, opened from <strong>your own GitHub account</strong>. When you let it, verified
        fixes merge to <strong>main</strong> and your host redeploys - then you get the all-clear email.
      </p>
      <p>
        It's built for small teams who can't staff a 24/7 on-call rotation but still need their sites to stay up - with
        a human always able to set how far the automation goes.
      </p>
      <div className="flex flex-wrap gap-3">
        <ButtonLink to="/docs">See how it works</ButtonLink>
        <ButtonLink to="/contact" variant="secondary">Add your site</ButtonLink>
        <ButtonLink to="/pricing" variant="secondary">Pricing</ButtonLink>
      </div>
    </Prose>
  )
}

function MailCard({ title, note, email }: { title: string; note: React.ReactNode; email: string }) {
  return (
    <div className="rounded-2xl bg-white/80 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_32px_-20px_rgba(15,23,42,0.3)] ring-1 ring-slate-200/80 backdrop-blur-sm transition-colors hover:ring-teal-200 dark:bg-slate-900/70 dark:ring-slate-700/70 dark:hover:ring-teal-500/40">
      <h3 className="font-semibold">{title}</h3>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{note}</p>
      <a className="mt-3 inline-block text-sm font-medium text-teal-600 hover:underline dark:text-teal-300" href={`mailto:${email}`}>
        {email}
      </a>
    </div>
  )
}

export function ContactPage() {
  return (
    <div className="relative mx-auto max-w-4xl">
      <div aria-hidden className="dot-grid pointer-events-none absolute inset-x-0 -top-16 -z-10 h-56" />
      <Reveal>
        <h1 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">
          Add your site, and <span className="text-gradient">let it heal itself</span>
        </h1>
        <p className="mt-4 max-w-2xl text-lg text-slate-600 text-pretty dark:text-slate-300">
          Here is everything you need to get a site watched by {SITE.name}. It takes about five minutes, and nothing is
          installed on your server.
        </p>
      </Reveal>

      {/* How to add your site */}
      <ol className="mt-12 grid gap-6 sm:grid-cols-2">
        {ADD_SITE_STEPS.map((s, i) => (
          <Reveal as="li" key={s.title} delay={(i % 2) * 90}>
            <div className="h-full rounded-2xl bg-white/80 p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_32px_-20px_rgba(15,23,42,0.3)] ring-1 ring-slate-200/80 backdrop-blur-sm dark:bg-slate-900/70 dark:ring-slate-700/70 [&_a]:font-medium [&_a]:text-teal-600 hover:[&_a]:underline dark:[&_a]:text-teal-300 [&_code]:rounded [&_code]:bg-slate-100 [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-sm dark:[&_code]:bg-slate-800">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-teal-500 to-emerald-600 text-sm font-bold text-white">
                {i + 1}
              </span>
              <h2 className="mt-4 text-lg font-semibold">{s.title}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{s.body}</p>
            </div>
          </Reveal>
        ))}
      </ol>

      <Reveal delay={120} className="mt-8 flex flex-wrap gap-3">
        <ButtonLink to="/docs/getting-started">Full getting-started guide</ButtonLink>
        <ButtonLink to="/docs" variant="secondary">Read the docs</ButtonLink>
      </Reveal>

      {/* Reach a human */}
      <Reveal delay={60}>
        <h2 className="mt-16 text-2xl font-bold tracking-tight">Prefer to talk to a person?</h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <MailCard title="General questions" note="Accounts, access and anything else." email={SITE.contactEmail} />
          <MailCard
            title="Security issues"
            note={
              <>
                Please follow the <Link to="/legal/disclosure" className="text-teal-600 hover:underline dark:text-teal-300">Responsible Disclosure</Link> policy.
              </>
            }
            email={SITE.securityEmail}
          />
        </div>
      </Reveal>
    </div>
  )
}

export function NotFoundPage() {
  return (
    <div className="py-20 text-center">
      <div className="text-6xl font-bold text-teal-600 dark:text-teal-400">404</div>
      <h1 className="mt-4 text-2xl font-semibold">Page not found</h1>
      <p className="mt-2 text-slate-500 dark:text-slate-400">The page you're looking for doesn't exist or has moved.</p>
    </div>
  )
}
