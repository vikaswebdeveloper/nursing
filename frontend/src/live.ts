// Live updates: one connection to GET /api/events per tab (Server-Sent Events, read with fetch so the login token
// goes in a header, not the URL). The server sends only topic names ("scan:12", "finding:7"); pages
// subscribe with useLive() and refetch what they show through the normal API. See backend/app/live.py.
import { useEffect, useRef } from 'react'
import { tokenStore } from './api'

type Listener = (topics: string[]) => void

const listeners = new Set<Listener>()
let controller: AbortController | null = null
let onEnded: () => void = () => {}

/** Called by the auth provider: what to do when the server says this session ended. */
export function setLiveSessionEndedHandler(fn: () => void) {
  onEnded = fn
}

function emit(topics: string[]) {
  for (const l of listeners) l(topics)
}

/** Open the connection (once per tab) and keep it open, reconnecting with a growing pause if it drops. */
export function startLive() {
  if (controller) return
  const ctrl = new AbortController()
  controller = ctrl
  void (async () => {
    let delay = 1000
    let connectedBefore = false
    while (!ctrl.signal.aborted) {
      const token = tokenStore.get()
      if (!token) break
      try {
        const res = await fetch('/api/events', { headers: { Authorization: `Bearer ${token}` }, signal: ctrl.signal })
        if (res.status === 401) {
          onEnded()
          break
        }
        if (!res.ok || !res.body) throw new Error(`events ${res.status}`)
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
        let buffer = ''
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          buffer += value
          let end: number
          while ((end = buffer.indexOf('\n\n')) >= 0) {
            const block = buffer.slice(0, end)
            buffer = buffer.slice(end + 2)
            const kind = /^event: (.*)$/m.exec(block)?.[1] ?? 'message'
            const data = /^data: (.*)$/m.exec(block)?.[1]
            if (kind === 'ready') {
              delay = 1000
              if (connectedBefore) emit(['*']) // missed changes while disconnected: refresh everything once
              connectedBefore = true
            } else if (kind === 'ended') {
              // This token's session ended. If the tab has a newer token (own password change) the loop reconnects
              // with it; otherwise onEnded signs the tab out.
              onEnded()
              await reader.cancel()
              break
            } else if (data) {
              try {
                emit(JSON.parse(data) as string[])
              } catch {
                /* ignore a malformed line */
              }
            }
          }
        }
      } catch {
        if (ctrl.signal.aborted) break
      }
      await new Promise((r) => setTimeout(r, delay))
      delay = Math.min(delay * 2, 30_000)
    }
    if (controller === ctrl) controller = null
  })()
}

export function stopLive() {
  controller?.abort()
  controller = null
}

/** True when a topic the page cares about changed. `wanted` entries ending in ":" match by prefix. */
export function matches(topics: string[], wanted: string[]): boolean {
  return topics.some((t) => t === '*' || wanted.some((w) => (w.endsWith(':') ? t.startsWith(w) : t === w)))
}

/**
 * Re-run `onChange` whenever one of `wanted` changes on the server (anyone's action, a scan…).
 * Bursts are merged: at most one refresh per 300 ms.
 */
export function useLive(wanted: string[], onChange: () => void) {
  const latest = useRef(onChange)
  const want = useRef(wanted)
  useEffect(() => {
    latest.current = onChange
    want.current = wanted
  })
  const key = wanted.join('|')
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const listener: Listener = (topics) => {
      if (!matches(topics, want.current)) return
      clearTimeout(timer)
      timer = setTimeout(() => latest.current(), 300)
    }
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
      clearTimeout(timer)
    }
  }, [key])
}
