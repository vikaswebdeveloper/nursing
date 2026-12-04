import { Link } from 'react-router-dom'
import { Prose } from '../components/Prose'
import { SITE } from '../site'

export function PrivacyPage() {
  return (
    <Prose title="Privacy Policy" updated={SITE.policiesUpdated}>

      <h2>Who we are</h2>
      <p>
        {SITE.company} ("we") operates {SITE.name}. This policy explains what information we process when you use the
        service and why. Questions: <a href={`mailto:${SITE.contactEmail}`}>{SITE.contactEmail}</a>.
      </p>

      <h2>Information we process</h2>
      <ul>
        <li>
          <strong>Account information</strong> - your email address, name, role, and a hashed (never plain-text)
          password, created by your administrator.
        </li>
        <li>
          <strong>Content you add</strong> - the sites you watch, their repository URLs, forwarded error logs, and the
          scan results, findings and fixes generated for them.
        </li>
        <li>
          <strong>Repository code</strong> - repositories you scan are downloaded temporarily so they can be analysed.
        </li>
        <li>
          <strong>Technical data</strong> - server logs needed to operate and secure the service.
        </li>
      </ul>

      <h2>Service providers</h2>
      <p>To provide the service, limited data is shared with:</p>
      <ul>
        <li>
          <strong>AI providers (Groq and/or Anthropic)</strong> - excerpts of repository code and redacted error logs are
          sent for analysis. Their own terms and privacy policies apply to that processing.
        </li>
        <li>
          <strong>GitHub</strong> - repository details are requested when code is analysed and when fixes are pushed as
          pull requests.
        </li>
      </ul>
      <p>We do not sell personal information.</p>

      <h2>Browser storage</h2>
      <p>
        We store a login token and your light/dark theme choice in your browser's local storage. We don't use
        advertising or tracking cookies.
      </p>

      <h2>Retention</h2>
      <p>
        Account data is kept while your account exists. Scan results are kept until you or an administrator delete the
        site or repository. Deleting a user deletes their sites, repositories and scans.
      </p>

      <h2>Security</h2>
      <p>
        Passwords are hashed with bcrypt, access is limited to each user's own data, and repository code is never
        executed. No system is perfectly secure; please report issues via our{' '}
        <Link to="/legal/disclosure">Responsible Disclosure</Link> policy.
      </p>

      <h2>Your rights</h2>
      <p>
        Depending on where you live, you may have the right to access, correct, export or delete your personal data, or
        object to its processing. Contact <a href={`mailto:${SITE.contactEmail}`}>{SITE.contactEmail}</a>.
      </p>

      <h2>Changes</h2>
      <p>We'll update the date above when this policy changes and highlight significant changes in the app.</p>
    </Prose>
  )
}

export function TermsPage() {
  return (
    <Prose title="Terms of Use" updated={SITE.policiesUpdated}>

      <h2>1. The service</h2>
      <p>
        {SITE.name} monitors the live sites you add, and uses automated scanners and AI agents to diagnose failures,
        propose fixes, and - when you allow it - open and merge pull requests to your repositories.
      </p>

      <h2>2. Accounts</h2>
      <p>
        Accounts are created by an administrator. Keep your password confidential; you're responsible for activity under
        your account. Administrators may deactivate accounts at any time.
      </p>

      <h2>3. Authorised use only</h2>
      <ul>
        <li>Only add sites and repositories you own or are explicitly authorised to monitor and modify.</li>
        <li>
          Make sure you have permission to receive each site's error logs and to open and merge pull requests to its
          repository on your behalf.
        </li>
        <li>Do not use the service to develop malware, attack systems, or violate any law.</li>
      </ul>

      <h2>4. AI output</h2>
      <p>
        Findings and fixes are generated automatically and may be incomplete or incorrect. They are provided as drafts
        for your review. You are responsible for verifying them before relying on them, applying a fix, or submitting a
        report.
      </p>

      <h2>5. Third-party services</h2>
      <p>
        The service relies on third parties such as AI providers and GitHub. Their availability and terms are outside
        our control.
      </p>

      <h2>6. Disclaimer and liability</h2>
      <p>
        The service is provided "as is", without warranties of any kind. To the extent permitted by law, we are not
        liable for indirect or consequential damages, or for losses arising from reliance on AI-generated output.
      </p>

      <h2>7. Changes and termination</h2>
      <p>
        We may update these terms or discontinue the service. Continued use after changes means you accept the updated
        terms.
      </p>

      <h2>8. Contact</h2>
      <p>
        <a href={`mailto:${SITE.contactEmail}`}>{SITE.contactEmail}</a>
      </p>
    </Prose>
  )
}

export function DisclosurePage() {
  return (
    <Prose title="Responsible Disclosure" updated={SITE.policiesUpdated} intro={`Found a security issue in ${SITE.name} itself? We want to hear about it.`}>

      <h2>How to report</h2>
      <p>
        Email <a href={`mailto:${SITE.securityEmail}`}>{SITE.securityEmail}</a> with a description of the issue, steps
        to reproduce, and the impact you believe it has. Please don't open a public issue for security problems.
      </p>

      <h2>Our commitment</h2>
      <ul>
        <li>We'll acknowledge your report within 3 business days.</li>
        <li>We'll keep you updated and let you know when it's fixed.</li>
        <li>With your permission, we'll credit you once the fix is released.</li>
      </ul>

      <h2>Safe harbour</h2>
      <p>
        We won't pursue action against good-faith research that follows this policy: test only with accounts you
        control, avoid accessing or modifying other users' data, avoid degrading the service, and give us reasonable
        time to fix the issue before disclosing it.
      </p>

      <h2>Out of scope</h2>
      <ul>
        <li>Denial-of-service and volume-based attacks.</li>
        <li>Social engineering and physical attacks.</li>
        <li>Findings in third-party services (report those to the provider).</li>
        <li>Reports from automated tools without a demonstrated impact.</li>
      </ul>
    </Prose>
  )
}
