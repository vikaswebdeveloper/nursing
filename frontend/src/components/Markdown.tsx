// Renders the small Markdown the agents write (fix explanations, finding descriptions, pull request text,
// review comments): paragraphs, headings, bullet and numbered lists, quotes, code blocks, **bold**, *italic*,
// `code` and [links](https://…). It builds React elements, never HTML strings, so text from repositories or
// AI output can't inject markup. Anything it doesn't understand is shown as plain text.
import type { ReactNode } from 'react'
import { flatten } from '../markdownText'

type Block =
  | { type: 'p'; lines: string[] }
  | { type: 'h'; level: number; text: string }
  | { type: 'ul' | 'ol'; items: string[] }
  | { type: 'quote'; lines: string[] }
  | { type: 'code'; text: string }

const BULLET = /^\s*[-*+]\s+(.*)$/
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/
const HEADING = /^(#{1,6})\s+(.*?)\s*#*$/
const FENCE = /^\s*(```|~~~)/

function parseBlocks(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const blocks: Block[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }
    if (FENCE.test(line)) {
      const code: string[] = []
      i++
      while (i < lines.length && !FENCE.test(lines[i])) code.push(lines[i++])
      i++ // closing fence
      blocks.push({ type: 'code', text: code.join('\n') })
      continue
    }
    const h = HEADING.exec(line)
    if (h) {
      blocks.push({ type: 'h', level: h[1].length, text: h[2] })
      i++
      continue
    }
    if (line.trimStart().startsWith('>')) {
      const quote: string[] = []
      while (i < lines.length && lines[i].trimStart().startsWith('>')) quote.push(lines[i++].trimStart().replace(/^>\s?/, ''))
      blocks.push({ type: 'quote', lines: quote })
      continue
    }
    const listType = BULLET.test(line) ? 'ul' : NUMBERED.test(line) ? 'ol' : null
    if (listType) {
      const re = listType === 'ul' ? BULLET : NUMBERED
      const items: string[] = []
      while (i < lines.length) {
        const m = re.exec(lines[i])
        if (m) items.push(m[1])
        else if (lines[i].trim() && /^\s+/.test(lines[i]) && items.length) items[items.length - 1] += ` ${lines[i].trim()}`
        else break
        i++
      }
      blocks.push({ type: listType, items })
      continue
    }
    const para: string[] = []
    while (
      i < lines.length &&
      lines[i].trim() &&
      !FENCE.test(lines[i]) &&
      !HEADING.test(lines[i]) &&
      !BULLET.test(lines[i]) &&
      !NUMBERED.test(lines[i]) &&
      !lines[i].trimStart().startsWith('>')
    )
      para.push(lines[i++])
    blocks.push({ type: 'p', lines: para })
  }
  return blocks
}

// `code` | **bold** | __bold__ | *italic* | [text](http…)
const INLINE = /(`+)([^`]|[^`][\s\S]*?[^`])\1|\*\*(?=\S)([\s\S]+?)(?<=\S)\*\*|__(?=\S)([\s\S]+?)(?<=\S)__|\*(?=[^\s*])([^*]+?)(?<=[^\s*])\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g

function inline(text: string, key = '', links = true): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  let n = 0
  for (const m of text.matchAll(INLINE)) {
    const start = m.index ?? 0
    if (start > last) out.push(text.slice(last, start))
    const k = `${key}${n++}`
    if (m[2] !== undefined) {
      out.push(
        <code key={k} className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[0.85em] dark:bg-slate-800">
          {m[2].trim()}
        </code>,
      )
    } else if (m[3] !== undefined || m[4] !== undefined) {
      out.push(
        <strong key={k} className="font-semibold text-slate-900 dark:text-white">
          {inline(m[3] ?? m[4], `${k}-`, links)}
        </strong>,
      )
    } else if (m[5] !== undefined) {
      out.push(<em key={k}>{inline(m[5], `${k}-`, links)}</em>)
    } else if (!links) {
      out.push(m[6])
    } else {
      out.push(
        <a key={k} href={m[7]} target="_blank" rel="noreferrer noopener" className="text-teal-600 underline dark:text-teal-400">
          {m[6]}
        </a>,
      )
    }
    last = start + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

function withBreaks(lines: string[], key: string): ReactNode[] {
  return lines.flatMap((l, i) => (i === 0 ? inline(l, `${key}-${i}-`) : [<br key={`${key}-br${i}`} />, ...inline(l, `${key}-${i}-`)]))
}

/** A one-line preview of Markdown text, styled (bold, `code`) but without block layout. */
export function MarkdownPreview({ text, className = '' }: { text: string; className?: string }) {
  return <p className={className}>{inline(flatten(text), 'p', false)}</p>
}

/** One line of inline Markdown (`code`, **bold**, *italic*), e.g. a finding title. Links are shown as text. */
export function InlineMarkdown({ text }: { text: string }) {
  return <>{inline(text, 'i', false)}</>
}

export default function Markdown({ text, className = '' }: { text: string; className?: string }) {
  const blocks = parseBlocks(text)
  return (
    <div className={`space-y-2 break-words ${className}`}>
      {blocks.map((b, i) => {
        const k = String(i)
        switch (b.type) {
          case 'h':
            return (
              <div key={k} role="heading" aria-level={Math.min(b.level + 2, 6)} className="pt-1 font-semibold text-slate-900 dark:text-white">
                {inline(b.text, k)}
              </div>
            )
          case 'ul':
            return (
              <ul key={k} className="ml-5 list-disc space-y-1">
                {b.items.map((item, j) => (
                  <li key={j}>{inline(item, `${k}-${j}-`)}</li>
                ))}
              </ul>
            )
          case 'ol':
            return (
              <ol key={k} className="ml-5 list-decimal space-y-1">
                {b.items.map((item, j) => (
                  <li key={j}>{inline(item, `${k}-${j}-`)}</li>
                ))}
              </ol>
            )
          case 'quote':
            return (
              <blockquote key={k} className="border-l-4 border-slate-300 pl-3 text-slate-600 dark:border-slate-600 dark:text-slate-400">
                {withBreaks(b.lines, k)}
              </blockquote>
            )
          case 'code':
            return (
              <pre key={k} className="scroll-dark overflow-x-auto rounded-md px-3 py-2 text-xs bg-slate-50 text-slate-800 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-100 dark:ring-slate-700">
                {b.text}
              </pre>
            )
          default:
            return <p key={k}>{withBreaks(b.lines, k)}</p>
        }
      })}
    </div>
  )
}
