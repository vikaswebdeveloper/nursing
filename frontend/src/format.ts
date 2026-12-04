export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString()
}

/** True while an account is still locked out (its `locked_until` is in the future). Kept out of render
 *  so reading the clock doesn't make a component's output impure. */
export function isLockedUntil(lockedUntil: string | null | undefined): boolean {
  return !!lockedUntil && new Date(lockedUntil).getTime() > Date.now()
}

/** Agent logs are stamped "[HH:MM:SS]" in UTC by the server. Show those times in the viewer's own time zone.
 *  `startedIso` (when the work started) gives the date; a time earlier than the line before means the next day. */
export function localLogTimes(log: string, startedIso: string | null | undefined): string {
  const start = startedIso ? new Date(startedIso) : new Date()
  if (Number.isNaN(start.getTime())) return log
  let day = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate())
  let previous = -1
  return log.replace(/^\[(\d{2}):(\d{2}):(\d{2})\]/gm, (_m, h: string, m: string, s: string) => {
    const seconds = Number(h) * 3600 + Number(m) * 60 + Number(s)
    if (previous >= 0 && seconds < previous) day += 86_400_000 // past midnight (UTC)
    previous = seconds
    const local = new Date(day + seconds * 1000)
    return `[${local.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}]`
  })
}
