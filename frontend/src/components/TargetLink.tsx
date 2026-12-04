// A scan's target as a link: the admin goes to GitHub (the repository); users, who never see GitHub links,
// go to the repository's row in the app.
import { Link } from 'react-router-dom'
import { safeHref, type RecentScan } from '../api'
import { InlineMarkdown } from './Markdown'

const link = 'text-teal-600 hover:underline dark:text-teal-300'

export default function TargetLink({ s }: { s: RecentScan }) {
  const href = safeHref(s.target_url)
  if (href) {
    return (
      <a href={href} target="_blank" rel="noreferrer noopener" className={link} title={href}>
        <InlineMarkdown text={s.target_name} /> ↗
      </a>
    )
  }
  return (
    <Link to={`/repos#repo-${s.target_id}`} className={link}>
      <InlineMarkdown text={s.target_name} />
    </Link>
  )
}
