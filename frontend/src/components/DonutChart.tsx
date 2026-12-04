// A small inline-SVG donut chart with a legend and a real hover/focus layer. No chart library.
// Colors are validated categorical/status palettes (see the dataviz guidance): identity is never colour-alone -
// every slice is also named in the legend with its value and share. Interaction: hovering or keyboard-focusing a
// slice (or its legend row) lifts that slice, dims the rest, and shows its value + share in the centre of the ring
// (so the readout can never overflow the card); the value leads, the label follows. Everything the centre shows is
// also in the legend, so the hover only enhances.
import { useState } from 'react'
import { useTheme } from '../themeContext'

export interface Slice {
  label: string
  value: number
  light: string // fill in light mode
  dark: string // fill in dark mode (stepped for the dark surface, not an auto-flip)
  mono?: boolean // render the label in a monospace font (e.g. model ids)
}

const fmtDefault = (n: number) => n.toLocaleString()

// A short form for the centre readout, so it never overflows the ring no matter how big the number is
// (the exact value is always in the legend).
function compact(x: number): string {
  if (x >= 1_000_000) return `${(x / 1_000_000).toFixed(1)}M`
  if (x >= 1_000) return `${(x / 1_000).toFixed(x >= 10_000 ? 0 : 1)}k`
  return String(x)
}

export default function DonutChart({
  slices,
  centerLabel,
  centerSub,
  ariaLabel,
  format = fmtDefault,
  size = 132,
  thickness = 16,
}: {
  slices: Slice[]
  centerLabel: string
  centerSub?: string
  ariaLabel: string
  format?: (n: number) => string
  size?: number
  thickness?: number
}) {
  const { theme } = useTheme()
  const [active, setActive] = useState<string | null>(null)
  const color = (s: Slice) => (theme === 'dark' ? s.dark : s.light)
  const total = slices.reduce((sum, s) => sum + s.value, 0)
  // The hovered slice is drawn `thickness + 4` wide; size the radius off that (not `thickness`) and leave 1px so the
  // thickened stroke stays inside the SVG viewport instead of being clipped at the edges.
  const maxStroke = thickness + 4
  const r = (size - maxStroke) / 2 - 1
  const circ = 2 * Math.PI * r
  const gap = 2 // px surface gap between segments
  const c = size / 2
  const hole = size - 2 * thickness - 8 // room for the centre readout, so long labels truncate instead of overflow

  const positive = slices.filter((s) => s.value > 0)
  const segments = positive.map((s, i) => {
    const before = positive.slice(0, i).reduce((acc, x) => acc + x.value, 0)
    const frac = s.value / total
    const len = Math.max(0.5, frac * circ - gap)
    return { s, dash: `${len} ${circ - len}`, off: -(before / total) * circ, pct: Math.round(frac * 100) }
  })
  const activeSeg = segments.find((seg) => seg.s.label === active) ?? null

  return (
    <div className="flex flex-wrap items-center gap-5" aria-label={ariaLabel}>
      <div className="relative shrink-0" style={{ width: size, height: size }} onPointerLeave={() => setActive(null)}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90 overflow-visible" role="img" aria-label={ariaLabel}>
          <circle cx={c} cy={c} r={r} fill="none" strokeWidth={thickness} className="stroke-slate-100 dark:stroke-slate-800" />
          {total > 0 &&
            segments.map(({ s, dash, off, pct }) => {
              const on = active === s.label
              return (
                <circle
                  key={s.label}
                  cx={c}
                  cy={c}
                  r={r}
                  fill="none"
                  stroke={color(s)}
                  strokeWidth={on ? thickness + 4 : thickness}
                  strokeDasharray={dash}
                  strokeDashoffset={off}
                  tabIndex={0}
                  role="img"
                  aria-label={`${s.label}: ${format(s.value)} (${pct}%)`}
                  className="cursor-pointer outline-none transition-[stroke-width,opacity]"
                  style={{ opacity: active && !on ? 0.3 : 1 }}
                  onPointerEnter={() => setActive(s.label)}
                  onFocus={() => setActive(s.label)}
                  onBlur={() => setActive(null)}
                />
              )
            })}
        </svg>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-1 text-center">
          {activeSeg ? (
            <>
              <span className="text-lg font-bold leading-tight tabular-nums text-slate-900 dark:text-white">
                {compact(activeSeg.s.value)}
              </span>
              <span
                className={`max-w-full truncate text-[11px] leading-tight text-slate-500 dark:text-slate-400 ${activeSeg.s.mono ? 'font-mono' : ''}`}
                style={{ maxWidth: hole }}
                title={activeSeg.s.label}
              >
                {activeSeg.s.label}
              </span>
              <span className="text-[11px] font-medium tabular-nums text-slate-400 dark:text-slate-500">{activeSeg.pct}%</span>
            </>
          ) : (
            <>
              <span className="text-lg font-bold tabular-nums text-slate-900 dark:text-white">{centerLabel}</span>
              {centerSub && <span className="text-[11px] text-slate-500 dark:text-slate-400">{centerSub}</span>}
            </>
          )}
        </div>
      </div>

      <ul className="min-w-0 flex-1 space-y-1.5 text-sm">
        {slices.map((s) => {
          const pct = total ? Math.round((s.value / total) * 100) : 0
          const on = active === s.label
          return (
            <li key={s.label}>
              <button
                type="button"
                onPointerEnter={() => s.value > 0 && setActive(s.label)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => s.value > 0 && setActive(s.label)}
                onBlur={() => setActive(null)}
                className={`flex w-full items-center gap-2 rounded px-1 py-0.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-teal-500 ${on ? 'bg-slate-100 dark:bg-slate-800' : ''}`}
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: color(s) }} aria-hidden />
                <span className={`min-w-0 flex-1 truncate text-slate-700 dark:text-slate-200 ${s.mono ? 'font-mono text-xs' : ''}`}>{s.label}</span>
                <span className="shrink-0 tabular-nums text-slate-500 dark:text-slate-400">
                  {format(s.value)} · {pct}%
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
