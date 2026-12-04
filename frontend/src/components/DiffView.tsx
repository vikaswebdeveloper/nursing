// Renders a unified diff with red/green lines.

export default function DiffView({ diff }: { diff: string }) {
  if (!diff.trim()) {
    return <p className="text-sm text-slate-500">No code changes were proposed.</p>
  }
  return (
    <pre className="scroll-dark overflow-x-auto rounded-md py-2 text-xs leading-5 bg-slate-50 text-slate-800 ring-1 ring-slate-200 dark:bg-slate-950 dark:text-slate-200 dark:ring-slate-800">
      {diff.split('\n').map((line, i) => {
        let cls = 'px-3'
        if (line.startsWith('+++') || line.startsWith('---')) cls += ' text-slate-500 font-semibold dark:text-slate-400'
        else if (line.startsWith('+')) cls += ' bg-green-100 text-green-900 dark:bg-green-900/50 dark:text-green-200'
        else if (line.startsWith('-')) cls += ' bg-red-100 text-red-900 dark:bg-red-900/50 dark:text-red-200'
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
