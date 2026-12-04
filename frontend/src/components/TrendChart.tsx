// An interactive stacked-area trend chart (usage over time). No chart library; plain inline SVG + HTML tooltip.
// Follows the dataviz guidance: one shared x-crosshair that snaps to the nearest bucket and a single tooltip that
// lists every series at that bucket (value leads, label follows); thin 1.5px layer edges with a surface gap; a
// legend is always present for >= 2 series; colours come in fixed order (never cycled), "Other" is a neutral grey.
// Keyboard: focus the plot and use ← / → to move the readout. The per-model/agent tables are the table view.
import { useEffect, useRef, useState } from 'react'
import { useTheme } from '../themeContext'
import type { UsageSeries } from '../api'

export interface TrendColor {
  light: string
  dark: string
}

const H = 200 // plot height in px (width is measured from the container)
const PAD = { top: 10, right: 12, bottom: 22, left: 44 }

function compact(x: number): string {
  if (x >= 1_000_000) return `${(x / 1_000_000).toFixed(1)}M`
  if (x >= 1_000) return `${(x / 1_000).toFixed(x >= 10_000 ? 0 : 1)}k`
  return String(x)
}

function tickLabel(iso: string, unit: 'hour' | 'day'): string {
  const d = new Date(iso)
  return unit === 'hour'
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

export default function TrendChart({
  data,
  colors,
  format = (n) => n.toLocaleString(),
}: {
  data: UsageSeries
  colors: TrendColor[]
  format?: (n: number) => string
}) {
  const { theme } = useTheme()
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(680)
  const [active, setActive] = useState<number | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => setW(Math.max(280, Math.round(entries[0].contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const { unit, series, points } = data
  const n = points.length
  const color = (i: number) => {
    const c = colors[Math.min(i, colors.length - 1)]
    return theme === 'dark' ? c.dark : c.light
  }

  if (n < 2 || series.length === 0) {
    return (
      <div ref={ref} className="flex h-[200px] items-center justify-center text-sm text-slate-400 dark:text-slate-500">
        Not enough data yet to chart over time.
      </div>
    )
  }

  const plotW = w - PAD.left - PAD.right
  const plotH = H - PAD.top - PAD.bottom
  const maxTotal = Math.max(1, ...points.map((p) => p.total_tokens))
  const x = (i: number) => PAD.left + (plotW * i) / (n - 1)
  const y = (v: number) => PAD.top + plotH * (1 - v / maxTotal)

  // Stack the series bottom-to-top; each layer's area path runs along its upper edge, back along its lower edge.
  const upper: number[][] = []
  const lower: number[][] = []
  points.forEach((p, i) => {
    let acc = 0
    series.forEach((name, k) => {
      const lo = acc
      acc += p.tokens[name] || 0
      ;(lower[k] ??= [])[i] = lo
      ;(upper[k] ??= [])[i] = acc
    })
  })
  const areaPath = (k: number) => {
    const top = points.map((_, i) => `${x(i)},${y(upper[k][i])}`).join(' L')
    const bot = points.map((_, i) => `${x(n - 1 - i)},${y(lower[k][n - 1 - i])}`).join(' L')
    return `M${top} L${bot} Z`
  }
  const topLine = (k: number) => 'M' + points.map((_, i) => `${x(i)},${y(upper[k][i])}`).join(' L')

  const gridVals = [0, 0.5, 1].map((f) => Math.round(maxTotal * f))
  const tickEvery = Math.max(1, Math.ceil(n / 6))

  const pickFromClientX = (clientX: number) => {
    const rect = ref.current?.getBoundingClientRect()
    if (!rect) return
    const rel = clientX - rect.left - PAD.left
    setActive(Math.max(0, Math.min(n - 1, Math.round((rel / plotW) * (n - 1)))))
  }

  const ap = active === null ? null : points[active]
  // Keep the tooltip inside the card: flip it to the left of the crosshair past the midpoint.
  const tipLeft = active === null ? 0 : x(active) > w / 2 ? x(active) - 12 : x(active) + 12
  const tipAlign = active !== null && x(active) > w / 2 ? 'translateX(-100%)' : 'none'

  return (
    <div className="relative">
      <div ref={ref} className="w-full">
        <svg
          width={w}
          height={H}
          viewBox={`0 0 ${w} ${H}`}
          role="img"
          aria-label="AI token usage over time"
          tabIndex={0}
          className="touch-none outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
          onPointerMove={(e) => pickFromClientX(e.clientX)}
          onPointerLeave={() => setActive(null)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') setActive((a) => Math.max(0, (a ?? n) - 1))
            else if (e.key === 'ArrowRight') setActive((a) => Math.min(n - 1, (a ?? -1) + 1))
          }}
        >
          {/* gridlines + y labels */}
          {gridVals.map((v) => (
            <g key={v}>
              <line x1={PAD.left} x2={w - PAD.right} y1={y(v)} y2={y(v)} className="stroke-slate-200 dark:stroke-slate-700" strokeWidth={1} />
              <text x={PAD.left - 6} y={y(v) + 3} textAnchor="end" className="fill-slate-400 text-[10px] tabular-nums dark:fill-slate-500">
                {compact(v)}
              </text>
            </g>
          ))}

          {/* stacked areas (bottom to top) with a 1.5px edge and a surface gap between layers */}
          {series.map((name, k) => (
            <g key={name}>
              <path d={areaPath(k)} fill={color(k)} fillOpacity={0.85} />
              <path d={topLine(k)} fill="none" stroke={theme === 'dark' ? '#0f172a' : '#ffffff'} strokeWidth={2} />
              <path d={topLine(k)} fill="none" stroke={color(k)} strokeWidth={1.5} />
            </g>
          ))}

          {/* x labels */}
          {points.map((p, i) =>
            i % tickEvery === 0 || i === n - 1 ? (
              <text key={p.iso} x={x(i)} y={H - 6} textAnchor="middle" className="fill-slate-400 text-[10px] dark:fill-slate-500">
                {tickLabel(p.iso, unit)}
              </text>
            ) : null,
          )}

          {/* crosshair + per-series dots at the active bucket */}
          {active !== null && (
            <g pointerEvents="none">
              <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={H - PAD.bottom} className="stroke-slate-400 dark:stroke-slate-500" strokeWidth={1} strokeDasharray="3 3" />
              {series.map((name, k) => (
                <circle key={name} cx={x(active)} cy={y(upper[k][active])} r={3} fill={color(k)} stroke={theme === 'dark' ? '#0f172a' : '#ffffff'} strokeWidth={1.5} />
              ))}
            </g>
          )}
        </svg>
      </div>

      {/* tooltip: value leads, label follows; lists every series at this bucket */}
      {ap && (
        <div
          className="pointer-events-none absolute top-1 z-10 w-max max-w-[220px] rounded-md bg-slate-900 px-2.5 py-1.5 text-xs shadow-lg ring-1 ring-black/10 dark:bg-slate-700"
          style={{ left: tipLeft, transform: tipAlign }}
        >
          <div className="mb-1 flex items-center justify-between gap-3 border-b border-white/15 pb-1">
            <span className="text-slate-300">{tickLabel(ap.iso, unit)}</span>
            <span className="font-bold tabular-nums text-white">{format(ap.total_tokens)}</span>
          </div>
          {series.map((name, k) => (
            <div key={name} className="flex items-center gap-2 py-0.5">
              <span className="h-0.5 w-3 shrink-0 rounded" style={{ backgroundColor: color(k) }} aria-hidden />
              <span className="min-w-0 flex-1 truncate text-slate-300">{name}</span>
              <span className="shrink-0 font-medium tabular-nums text-white">{format(ap.tokens[name] || 0)}</span>
            </div>
          ))}
        </div>
      )}

      {/* legend (always present for >= 2 series) */}
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {series.map((name, k) => (
          <li key={name} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: color(k) }} aria-hidden />
            <span className="truncate text-slate-600 dark:text-slate-300">{name}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
