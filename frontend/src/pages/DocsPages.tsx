import { Link } from 'react-router-dom'
import { ButtonLink, Callout, Prose } from '../components/Prose'
import { SITE } from '../site'

export function DocsPage() {
  return (
    <Prose title="Documentation" intro={`How ${SITE.name} watches your live sites, finds the cause when one breaks, fixes it, and keeps you informed.`}>
      <Callout>
        New here? Start with <Link to="/docs/getting-started">Getting started</Link> - adding your first site takes
        about five minutes.
      </Callout>

      <h2>How it works</h2>
      <p>Every site you add runs the same loop, around the clock:</p>
      <ol>
        <li>
          <strong>Watch</strong> - {SITE.name} makes a health check to your site's address on an interval (every few
          minutes by default). A reply under a 500 error counts as healthy.
        </li>
        <li>
          <strong>Detect</strong> - after a couple of failed checks in a row, or when your app forwards an error, an
          incident opens for that site.
        </li>
        <li>
          <strong>Diagnose</strong> - AI agents read the error logs and the relevant code to pin down the real cause,
          not just the symptom.
        </li>
        <li>
          <strong>Fix</strong> - a <strong>Fixer</strong> writes the smallest sensible change, and a{' '}
          <strong>Tester</strong> runs your test suite in an isolated sandbox. A change that fails the tests never goes
          further.
        </li>
        <li>
          <strong>Deploy</strong> - the fix is pushed as a pull request from <strong>your own GitHub account</strong>.
          When you allow it, the PR is merged to <code>main</code> and your host redeploys.
        </li>
        <li>
          <strong>Notify</strong> - you get an email at each step: site down (with the cause), fix opened, merged and
          deployed, and finally recovered.
        </li>
      </ol>

      <h2>Does {SITE.name} connect to my site?</h2>
      <p>
        It never installs anything on your server. It works with your site in two light-touch ways:
      </p>
      <ul>
        <li>
          <strong>Health checks</strong> - it makes an ordinary HTTP request to your public address from the outside,
          the same as any visitor, and looks at the status code. That is all that is required to detect downtime.
        </li>
        <li>
          <strong>Error logs (optional)</strong> - to diagnose <em>why</em> something broke, your app can forward its
          error logs to a private ingest endpoint using a per-site token. You push to {SITE.name}; it does not reach
          into your systems. Secrets and personal data are redacted before a log is stored or shown to an agent.
        </li>
      </ul>
      <p>
        To actually fix and ship, it also needs the site's <strong>GitHub repository</strong> and a token with
        permission to open pull requests - the same token you would use yourself.
      </p>

      <h2>The agents</h2>
      <p>Diagnosis and repair are handled by a small team of agents, each with one job:</p>
      <ul>
        <li><strong>Orchestrator</strong> - clones the repository read-only and ranks files by how likely they are to be involved.</li>
        <li><strong>Scanners</strong> - Semgrep, Gitleaks and OSV-Scanner flag risky patterns, committed secrets and vulnerable dependencies.</li>
        <li><strong>Diagnosing agents</strong> - read the failing logs and code and explain the cause.</li>
        <li><strong>Verifier</strong> - re-checks the diagnosis against the real code before any change is written.</li>
        <li><strong>Fixer</strong> and <strong>Tester</strong> - write the patch and prove it in a sandbox against your tests.</li>
      </ul>

      <h2>AI providers</h2>
      <ul>
        <li>
          <strong>Groq</strong> (free tier) - open models. Free, but rate-limited, so diagnosis is slower and best for
          smaller codebases.
        </li>
        <li>
          <strong>Claude</strong> (paid) - handles larger codebases and trickier bugs. Switch with{' '}
          <code>LLM_PROVIDER=anthropic</code> in the project's <code>.env</code> file.
        </li>
        <li>
          <strong>Demo mode</strong> - no key needed; returns clearly labelled sample output.
        </li>
      </ul>

      <h2>Safety model</h2>
      <ul>
        <li>Code is never executed during diagnosis; tests run only inside an isolated sandbox.</li>
        <li>Secrets and personal data are redacted from every stored log and every email.</li>
        <li>Fixes merge only after they pass your tests - and only if you turned auto-merge on.</li>
        <li>Pushes use <strong>your</strong> GitHub token, never ours, and PRs are attributed to your account.</li>
        <li>You decide the automation level per site: hands-off healing, or every fix held as a draft for you to approve.</li>
      </ul>

      <div className="flex flex-wrap gap-3">
        <ButtonLink to="/docs/getting-started">Add your first site</ButtonLink>
      </div>
    </Prose>
  )
}

export function GettingStartedPage() {
  return (
    <Prose title="Getting started" intro="From zero to a watched, self-healing site - in about five minutes.">
      <h2>1. Sign in</h2>
      <p>
        Accounts are created by your administrator. Once you have one, sign in at <Link to="/login">the login page</Link>.
        Site monitoring is managed by an admin.
      </p>

      <h2>2. Add a site</h2>
      <p>
        Open <Link to="/maintenance">Monitoring</Link> and add a site. You provide:
      </p>
      <ul>
        <li>The site's <strong>public address</strong> (the URL to health-check).</li>
        <li>Its <strong>GitHub repository</strong> (where fixes are pushed).</li>
        <li>How often to check it, and where alert emails should go.</li>
      </ul>

      <h2>3. Forward your error logs (optional)</h2>
      <p>
        Health checks alone catch downtime. To let {SITE.name} diagnose the <em>cause</em>, point your app's error
        logging at the per-site ingest endpoint shown on the site's card, using the token it gives you. Logs are
        redacted before they are stored.
      </p>

      <h2>4. Turn on email alerts (optional)</h2>
      <p>
        Add your SMTP details to the project's <code>.env</code> file and {SITE.name} will email the owner at every
        stage of an incident. Without SMTP, everything still runs; you just read progress on the dashboard instead.
      </p>

      <h2>5. Choose how hands-off it is</h2>
      <p>
        Per site you can switch on <strong>auto-merge</strong> (verified fixes merge and deploy on their own) and{' '}
        <strong>preview verification</strong> (confirm the fix on a preview deploy before merging). Leave auto-merge off
        to keep every fix as a pull request you approve by hand.
      </p>

      <h2>6. Watch it work</h2>
      <p>
        The <Link to="/dashboard">dashboard</Link> shows every watched site and its live health. When something breaks,
        the site's timeline fills in step by step - and, if email is on, the same story lands in your inbox.
      </p>

      <Callout>
        That's it. {SITE.name} takes it from here and only involves you as much as you asked it to.
      </Callout>
    </Prose>
  )
}

export function FaqPage() {
  const faqs: { q: string; a: React.ReactNode }[] = [
    {
      q: `Does ${SITE.name} need to connect into my server?`,
      a: 'No. It health-checks your public URL from the outside and, optionally, receives error logs that your app forwards to it. Nothing is installed on your server.',
    },
    {
      q: 'How does it get my error logs?',
      a: 'Your app pushes them to a private per-site ingest endpoint using a token. You send to it; it never pulls from your systems. Secrets are redacted before storage.',
    },
    {
      q: 'Will it change my code without asking?',
      a: (
        <>
          Only if you turn on auto-merge for that site. Otherwise every fix is a pull request from your own GitHub
          account that waits for your approval. Either way, a fix must pass your tests in a sandbox first.
        </>
      ),
    },
    {
      q: 'What if the fix is wrong?',
      a: 'A fix that fails your test suite is never opened. With preview verification on, it is also checked on a preview deploy before merging. And because it is a normal pull request, you can always revert it.',
    },
    {
      q: 'Which AI provider does it use?',
      a: (
        <>
          Groq's free tier by default, or Claude for larger codebases - set <code>LLM_PROVIDER</code> in the project's{' '}
          <code>.env</code>. There's also a demo mode that needs no key.
        </>
      ),
    },
    {
      q: 'Do I need email set up?',
      a: 'No. Email alerts are optional - add SMTP details to use them. Without email, you follow incidents on the dashboard.',
    },
  ]
  return (
    <Prose title="Frequently asked questions">
      {faqs.map((f) => (
        <div key={f.q}>
          <h2>{f.q}</h2>
          <p>{f.a}</p>
        </div>
      ))}
      <div className="flex flex-wrap gap-3">
        <ButtonLink to="/docs">Read the full documentation</ButtonLink>
      </div>
    </Prose>
  )
}
