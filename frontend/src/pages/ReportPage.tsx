// Print-ready report for one finding. "Print / Save as PDF" uses the browser's own print dialog,
// so no PDF library is needed. Printing always uses a light, ink-friendly layout.
import Markdown, { InlineMarkdown } from '../components/Markdown'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { api, safeHref, type FindingReport } from '../api'
import { BackLink, Button, EmptyState, ErrorBox } from '../components/ui'
import { downloadText } from '../files'
import { formatDate } from '../format'
import { plainText } from '../markdownText'
import { useLive } from '../live'

function Diff({ diff }: { diff: string }) {
  return (
    <pre className="overflow-x-auto rounded-md border border-slate-300 bg-slate-50 py-2 text-xs leading-5 whitespace-pre-wrap text-slate-800 print:overflow-visible dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
      {diff.split('\n').map((line, i) => {
        let cls = 'px-3'
        if (line.startsWith('+++') || line.startsWith('---')) cls += ' font-semibold text-slate-500'
        else if (line.startsWith('+')) cls += ' bg-green-100 text-green-900 dark:bg-green-900/40 dark:text-green-200'
        else if (line.startsWith('-')) cls += ' bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-200'
        else if (line.startsWith('@@')) cls += ' text-sky-700 dark:text-sky-300'
        return (
          <div key={i} className={cls}>
            {line || ' '}
          </div>
        )
      })}
    </pre>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="break-inside-avoid-page space-y-2">
      <h2 className="border-b border-slate-200 pb-1 text-lg font-semibold dark:border-slate-700">{title}</h2>
      {children}
    </section>
  )
}

export default function ReportPage() {
  const { findingId } = useParams()
  const [r, setR] = useState<FindingReport | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api.findingReport(Number(findingId)).then(setR).catch((e: Error) => setError(e.message))
  }, [findingId])
  useLive([`finding:${findingId}`], () => {
    api.findingReport(Number(findingId)).then(setR).catch(() => {})
  })

  // Print in light colours even when the site is in dark mode (then switch back).
  useEffect(() => {
    const root = document.documentElement
    let wasDark = false
    const before = () => {
      wasDark = root.classList.contains('dark')
      root.classList.remove('dark')
    }
    const after = () => {
      if (wasDark) root.classList.add('dark')
    }
    window.addEventListener('beforeprint', before)
    window.addEventListener('afterprint', after)
    return () => {
      window.removeEventListener('beforeprint', before)
      window.removeEventListener('afterprint', after)
    }
  }, [])

  useEffect(() => {
    if (r) document.title = `Report: ${plainText(r.title)}`
    return () => {
      document.title = 'Nursing'
    }
  }, [r])

  if (error) return <ErrorBox message={error} />
  if (!r) return <EmptyState>Loading report…</EmptyState>

  const rows: [string, React.ReactNode][] = [
    ['Severity', <span className="capitalize">{r.severity}</span>],
    ['Type', r.kind === 'security' ? 'Security vulnerability' : 'Bug'],
    ...(r.repo_url
      ? [['Repository', <a href={safeHref(r.repo_url)} className="break-all text-teal-700 underline dark:text-teal-300">{r.repo_url}</a>] as [string, React.ReactNode]]
      : []),
    ['Location', <code className="break-all">{r.location}</code>],
    ['Found', formatDate(r.found_at)],
  ]
  if (r.pr_url) rows.push(['Pull request', <a href={safeHref(r.pr_url)} className="break-all text-teal-700 underline dark:text-teal-300">{r.pr_url} ({r.pr_status})</a>])

  return (
    <article className="mx-auto max-w-3xl space-y-6 text-sm print:max-w-none print:text-[11pt] print:text-black">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <BackLink to={`/scans/${r.scan_id}`}>Scan #{r.scan_id}</BackLink>
        <span className="flex-1" />
        <Button
          variant="secondary"
          onClick={() => api.findingReportMarkdown(r.finding_id).then((md) => downloadText(`report-${r.finding_id}.md`, md))}
        >
          ⬇ Markdown
        </Button>
        <Button onClick={() => window.print()}>🖨 Print / Save as PDF</Button>
      </div>
      <p className="rounded-md bg-slate-100 px-3 py-2 text-xs text-slate-600 print:hidden dark:bg-slate-800 dark:text-slate-300">
        Tip: in the print dialog choose <strong>Save as PDF</strong> as the printer. The navigation bar and these buttons
        are left out automatically.
      </p>

      <header className="space-y-3">
        <div className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Vulnerability report</div>
        <h1 className="text-2xl font-bold"><InlineMarkdown text={r.title} /></h1>
        <table className="w-full border-collapse">
          <tbody>
            {rows.map(([k, v]) => (
              <tr key={k} className="border-b border-slate-200 dark:border-slate-700">
                <th className="w-36 py-1.5 pr-3 text-left align-top font-medium text-slate-500">{k}</th>
                <td className="py-1.5">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </header>

      <Section title="Description">
        <Markdown text={r.description} />
      </Section>
      {r.evidence && (
        <Section title="Evidence">
          <pre className="overflow-x-auto rounded-md border border-slate-300 bg-slate-50 p-3 text-xs whitespace-pre-wrap dark:border-slate-700 dark:bg-slate-900">{r.evidence}</pre>
        </Section>
      )}
      {r.verification && (
        <Section title="Verification">
          <Markdown text={r.verification} />
        </Section>
      )}
      {r.fix_explanation !== null && (
        <Section title={`Suggested fix (v${r.fix_version})`}>
          <Markdown text={r.fix_explanation} />
          {r.fix_diff && <Diff diff={r.fix_diff} />}
        </Section>
      )}
      {r.test_result && (
        <Section title="Test results">
          <p>
            <strong className="capitalize">{r.test_result.status}</strong> - <InlineMarkdown text={r.test_result.summary} />
          </p>
        </Section>
      )}
      <footer className="border-t border-slate-200 pt-3 text-xs text-slate-500 dark:border-slate-700">
        Found with AI-assisted analysis and reviewed before submission. Please verify independently.
      </footer>
    </article>
  )
}
