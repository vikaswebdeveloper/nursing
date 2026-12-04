// Catches render-time crashes in a page so one bug shows a friendly card instead of a blank white
// screen, while the app shell (nav, routing) keeps working. React error boundaries must be class
// components. It resets when `resetKey` changes (we pass the pathname, so navigating away recovers).
import { Component, type ReactNode } from 'react'

interface Props {
  children: ReactNode
  resetKey?: string
}
interface State {
  error: Error | null
  resetKey?: string
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, resetKey: this.props.resetKey }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  // A route change (new resetKey) clears the error so the next page renders - done during render,
  // not in componentDidUpdate, so there's no extra render pass.
  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    if (props.resetKey !== state.resetKey) return { error: null, resetKey: props.resetKey }
    return null
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    // Surface it for debugging; nothing sensitive is sent anywhere.
    console.error('Page crashed:', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="mx-auto max-w-lg rounded-xl bg-white p-6 text-center shadow-sm ring-1 ring-slate-300 dark:bg-slate-900 dark:ring-slate-700">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-2xl ring-1 ring-red-200 dark:bg-red-500/10 dark:ring-red-500/30" aria-hidden>
          ⚠️
        </div>
        <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Something went wrong on this page</h2>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
          The rest of the app still works. Try reloading this page, or go back to the dashboard.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg bg-gradient-to-b from-teal-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-[0_2px_14px_-3px_rgba(13,148,136,0.6)] transition hover:from-teal-400 hover:to-teal-500 hover:shadow-[0_2px_20px_-3px_rgba(13,148,136,0.8)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-500"
          >
            Reload page
          </button>
          <a
            href="/dashboard"
            className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-300 transition hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700 dark:hover:bg-slate-800"
          >
            Go to dashboard
          </a>
        </div>
      </div>
    )
  }
}
