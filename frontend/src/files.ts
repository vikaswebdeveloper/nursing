// Browser helpers: copy text, save text as a file.

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    // The Clipboard API needs https or localhost; fall back to a hidden textarea.
    const el = document.createElement('textarea')
    el.value = text
    document.body.appendChild(el)
    el.select()
    document.execCommand('copy')
    el.remove()
  }
}

export function downloadText(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text.endsWith('\n') ? text : `${text}\n`], { type: 'text/x-diff' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

/** Fired when notifications were marked as seen, so the navbar bell refreshes. */
export const SUBMISSIONS_SEEN = 'notifications-seen'
