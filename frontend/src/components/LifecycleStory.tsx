import { useLayoutEffect, useRef, useState } from 'react'
import { gsap, reducedMotion, ScrollTrigger } from '../lib/gsap'

// A pinned, scroll-driven walk through the real monitoring lifecycle. As you scroll, the dashboard
// preview on the right advances through each state. Desktop only - HomePage renders a simple stepped
// version on small screens (no pinning, no scroll-jacking).
type Step = {
  name: string
  text: string
  status: string
  tone: 'emerald' | 'red' | 'amber' | 'teal'
  line: string
}

const STEPS: Step[] = [
  { name: 'Watch', text: 'Every site you add is health-checked on an interval, around the clock.', status: 'Healthy', tone: 'emerald', line: 'api.acme.io - 200 OK - 142ms' },
  { name: 'Detect', text: 'Two failed checks in a row, or an error your app reports, opens an incident.', status: 'Down', tone: 'red', line: 'api.acme.io - 503 Service Unavailable' },
  { name: 'Diagnose', text: 'Agents read the logs and the surrounding code to find the real cause.', status: 'Diagnosing', tone: 'amber', line: 'TypeError in checkout.ts:42 - null order' },
  { name: 'Fix', text: 'A patch is written and proven in a sandbox against your tests first.', status: 'Fixing', tone: 'teal', line: 'Sandbox tests passing - 24 / 24' },
  { name: 'Deploy', text: 'The fix merges to main from your own GitHub, and your host redeploys.', status: 'Deploying', tone: 'teal', line: 'PR #128 merged - redeploying' },
  { name: 'Notify', text: 'You get the all-clear by email, with the cause and the link.', status: 'Recovered', tone: 'emerald', line: 'Owner emailed - uptime restored' },
]

const TONE: Record<Step['tone'], { dot: string; pill: string; glow: string }> = {
  emerald: { dot: 'bg-emerald-500', pill: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/25', glow: 'shadow-[0_30px_80px_-30px_rgba(16,185,129,0.45)]' },
  red: { dot: 'bg-red-500', pill: 'bg-red-50 text-red-700 ring-red-200 dark:bg-red-500/15 dark:text-red-300 dark:ring-red-500/25', glow: 'shadow-[0_30px_80px_-30px_rgba(239,68,68,0.45)]' },
  amber: { dot: 'bg-amber-500', pill: 'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/25', glow: 'shadow-[0_30px_80px_-30px_rgba(245,158,11,0.4)]' },
  teal: { dot: 'bg-teal-500', pill: 'bg-teal-50 text-teal-700 ring-teal-200 dark:bg-teal-500/15 dark:text-teal-300 dark:ring-teal-500/25', glow: 'shadow-[0_30px_80px_-30px_rgba(13,148,136,0.45)]' },
}

export default function LifecycleStory() {
  const wrapRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const fillRef = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(0)

  useLayoutEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    if (reducedMotion()) {
      setActive(STEPS.length - 1)
      return
    }
    const ctx = gsap.context(() => {
      ScrollTrigger.create({
        trigger: wrap,
        start: 'top top',
        end: 'bottom bottom',
        scrub: true,
        onUpdate: (self) => {
          const i = Math.min(STEPS.length - 1, Math.floor(self.progress * STEPS.length))
          setActive(i)
          if (fillRef.current) fillRef.current.style.transform = `scaleY(${self.progress})`
        },
      })
      // layered parallax: the stage drifts slightly slower than the scroll
      gsap.fromTo(
        stageRef.current,
        { yPercent: 4 },
        { yPercent: -4, ease: 'none', scrollTrigger: { trigger: wrap, start: 'top top', end: 'bottom bottom', scrub: true } },
      )
    }, wrap)
    return () => ctx.revert()
  }, [])

  const step = STEPS[active]
  const tone = TONE[step.tone]

  return (
    <section ref={wrapRef} aria-label="How Nursing handles an incident" className="relative hidden lg:block" style={{ height: `${STEPS.length * 60}vh` }}>
      <div className="sticky top-0 flex h-screen items-center">
        <div className="grid w-full grid-cols-2 items-center gap-16">
          {/* Left: steps with a progress rail */}
          <div className="relative pl-8">
            <div className="absolute left-0 top-1 bottom-1 w-0.5 rounded bg-slate-200 dark:bg-slate-800">
              <div ref={fillRef} className="absolute inset-0 origin-top rounded bg-gradient-to-b from-teal-500 to-emerald-500" style={{ transform: 'scaleY(0)' }} />
            </div>
            <p className="text-sm font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-400">How it works</p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight">From outage to all-clear, on its own</h2>
            <ol className="mt-8 space-y-6">
              {STEPS.map((s, i) => (
                <li key={s.name} className={`transition-all duration-500 ${i === active ? 'opacity-100' : 'opacity-35'}`}>
                  {/* number + name on the left, the description to its right */}
                  <div className="flex items-baseline gap-4">
                    <span className={`text-xs font-bold tabular-nums ${i === active ? 'text-teal-600 dark:text-teal-400' : 'text-slate-400'}`}>0{i + 1}</span>
                    <h3 className="w-24 shrink-0 text-lg font-semibold">{s.name}</h3>
                    <p className={`flex-1 text-sm leading-relaxed text-slate-600 transition-opacity duration-500 dark:text-slate-300 ${i === active ? 'opacity-100' : 'opacity-0'}`}>{s.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          {/* Right: the dashboard preview that morphs per step */}
          <div ref={stageRef} className="flex justify-center">
            <div className={`w-full max-w-md rounded-2xl border border-slate-200/80 bg-white/90 p-6 backdrop-blur transition-shadow duration-700 dark:border-slate-700/70 dark:bg-slate-900/80 ${tone.glow}`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <span className="relative flex h-2.5 w-2.5">
                    <span className={`status-pulse absolute inline-flex h-full w-full rounded-full ${tone.dot} opacity-60`} />
                    <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${tone.dot}`} />
                  </span>
                  Live monitor
                </div>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${tone.pill}`}>{step.status}</span>
              </div>

              {/* message line - crossfades on step change via the key */}
              <div key={active} className="page-enter mt-6">
                <div className="text-xs font-medium uppercase tracking-wider text-slate-400">{step.name}</div>
                <div className="mt-1 font-mono text-sm text-slate-700 dark:text-slate-200">{step.line}</div>
              </div>

              {/* step chips showing progress through the flow */}
              <div className="mt-6 flex flex-wrap gap-1.5">
                {STEPS.map((s, i) => (
                  <span
                    key={s.name}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors duration-500 ${
                      i < active
                        ? 'bg-teal-50 text-teal-700 dark:bg-teal-500/10 dark:text-teal-300'
                        : i === active
                          ? 'bg-gradient-to-br from-teal-500 to-emerald-600 text-white'
                          : 'bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500'
                    }`}
                  >
                    {s.name}
                  </span>
                ))}
              </div>

              <div className="mt-6 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div className="h-full rounded-full bg-gradient-to-r from-teal-500 to-emerald-500 transition-[width] duration-700" style={{ width: `${((active + 1) / STEPS.length) * 100}%` }} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
