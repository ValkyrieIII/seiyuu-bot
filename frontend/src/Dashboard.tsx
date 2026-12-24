import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { RefreshCw } from 'lucide-react'
import { api } from './api'
import type { Metrics } from './api/types'
import { client, Segmented, Skeleton, usePresence } from './ui'

type Range = '24h' | '7d' | '30d'
const rangeOptions: { value: Range; label: string }[] = [
  { value: '24h', label: '24h' },
  { value: '7d', label: '7d' },
  { value: '30d', label: '30d' },
]

function Knob({
  label,
  value,
  accent,
  delayMs = 0,
}: {
  label: string
  value?: number
  accent?: string
  delayMs?: number
}) {
  const target = Math.max(0, Math.min(100, value ?? 0))
  const [shown, setShown] = useState(0)
  const shownRef = useRef(0)

  useEffect(() => {
    if (value === undefined) return
    let raf = 0
    let timer = 0
    const startVal = shownRef.current
    const delta = target - startVal
    const duration = 720
    const begin = () => {
      const startTime = performance.now()
      const tick = (now: number) => {
        const t = Math.min(1, (now - startTime) / duration)
        const eased = 1 - Math.pow(1 - t, 3)
        const next = startVal + delta * eased
        shownRef.current = next
        setShown(next)
        if (t < 1) raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    }
    if (delayMs > 0) timer = window.setTimeout(begin, delayMs)
    else begin()
    return () => {
      clearTimeout(timer)
      cancelAnimationFrame(raf)
    }
  }, [target, value, delayMs])

  const fill = (shown / 100) * 75
  return (
    <div className="text-center">
      <svg viewBox="0 0 96 96" className="w-[84px] sm:w-[94px] mx-auto">
        <circle
          cx="48"
          cy="48"
          r="41"
          fill="none"
          stroke="var(--knob-orbit)"
          strokeWidth="1.5"
          strokeDasharray="4 6"
          className="knob-orbit"
        />
        <circle
          cx="48"
          cy="48"
          r="38"
          fill="none"
          stroke="var(--knob-track)"
          strokeWidth="1.2"
        />
        <circle
          cx="48"
          cy="48"
          r="32"
          pathLength={100}
          fill="none"
          stroke="var(--knob-track)"
          strokeWidth="6.5"
          strokeDasharray="75 100"
          transform="rotate(135 48 48)"
          strokeLinecap="round"
        />
        <circle
          cx="48"
          cy="48"
          r="32"
          pathLength={100}
          fill="none"
          stroke={accent ?? 'var(--knob-arc)'}
          strokeWidth="6.5"
          strokeDasharray={`${fill} 100`}
          transform="rotate(135 48 48)"
          strokeLinecap="round"
        />
        <text
          x="48"
          y="53"
          textAnchor="middle"
          fill="var(--knob-fg)"
          fontSize="17"
          fontWeight="700"
        >
          {value === undefined ? '—' : `${Math.round(shown)}%`}
        </text>
      </svg>
      <div className="text-xs opacity-90 mt-1">{label}</div>
    </div>
  )
}

function buildSmoothPath(pts: { x: number; y: number }[]) {
  if (pts.length === 0) return ''
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`
  let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]
    const p1 = pts[i]
    const p2 = pts[i + 1]
    const p3 = pts[i + 2] ?? p2
    const cp1x = p1.x + (p2.x - p0.x) / 6
    const cp1y = Math.max(12, Math.min(154, p1.y + (p2.y - p0.y) / 6))
    const cp2x = p2.x - (p3.x - p1.x) / 6
    const cp2y = Math.max(12, Math.min(154, p2.y - (p3.y - p1.y) / 6))
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`
  }
  return d
}

function Chart({ series }: { series: Metrics['time_series'] }) {
  const [hover, setHover] = useState<number>()
  const lastTipRef = useRef<{
    bucket: string
    total: number
    success: number
    xPct: number
  } | null>(null)
  const clampedHover =
    series.length === 0 || hover === undefined
      ? undefined
      : Math.max(0, Math.min(series.length - 1, hover))
  const point = clampedHover === undefined ? undefined : series[clampedHover]
  const tooltip = usePresence(Boolean(point), 150)

  if (series.length === 0) {
    return (
      <div className="text-[var(--fg-dim)] text-center text-[13px] grid place-items-center h-44">
        暂无趋势数据
      </div>
    )
  }
  const single = series.length === 1
  const rawMax = Math.max(1, ...series.map((p) => p.total))
  const max = Math.ceil(rawMax * 1.12)
  const left = 40
  const right = 592
  const top = 16
  const bottom = 154
  const width = right - left
  const height = bottom - top

  const x = (i: number) =>
    single ? left + width / 2 : left + (i * width) / Math.max(series.length - 1, 1)
  const y = (n: number) => bottom - (n / max) * height

  const pts = series.map((p, i) => ({ x: x(i), y: y(p.total) }))
  const linePath = single
    ? `M ${left} ${pts[0].y.toFixed(2)} L ${right} ${pts[0].y.toFixed(2)}`
    : buildSmoothPath(pts)
  const areaPath = single
    ? `${linePath} L ${right} ${bottom} L ${left} ${bottom} Z`
    : `${linePath} L ${pts[pts.length - 1].x.toFixed(2)} ${bottom} L ${pts[0].x.toFixed(2)} ${bottom} Z`

  const activeIdx = clampedHover ?? (single ? 0 : undefined)
  const xPct = activeIdx === undefined ? 0 : (x(activeIdx) / 600) * 100
  const yPct =
    activeIdx === undefined ? 0 : (y(series[activeIdx].total) / 175) * 100

  if (point) {
    lastTipRef.current = {
      bucket: point.bucket,
      total: point.total,
      success: point.success,
      xPct,
    }
  }
  const shownTip = lastTipRef.current

  const yTicks = [
    { val: max, y: top },
    { val: Math.round((max * 2) / 3), y: top + height / 3 },
    { val: Math.round(max / 3), y: top + (height * 2) / 3 },
    { val: 0, y: bottom },
  ]

  const xStep = Math.max(1, Math.ceil(series.length / 5))

  return (
    <div className="relative">
      <div
        className="relative w-full h-44"
        onPointerLeave={() => setHover(undefined)}
        onPointerMove={(e) => {
          if (single) {
            setHover(0)
            return
          }
          const box = e.currentTarget.getBoundingClientRect()
          if (box.width <= 0) return
          const plotLeft = (left / 600) * box.width
          const plotWidth = (width / 600) * box.width
          const rel = (e.clientX - box.left - plotLeft) / plotWidth
          const raw = Math.round(rel * (series.length - 1))
          setHover(Math.max(0, Math.min(series.length - 1, raw)))
        }}
      >
        <svg
          className="w-full h-full block"
          viewBox="0 0 600 175"
          preserveAspectRatio="none"
        >
          <g stroke="var(--chart-grid)" strokeWidth="1">
            {yTicks.map((t, i) => (
              <line
                key={i}
                x1="34"
                y1={t.y}
                x2="594"
                y2={t.y}
                stroke={
                  i === yTicks.length - 1
                    ? 'var(--chart-axis)'
                    : 'var(--chart-grid)'
                }
              />
            ))}
          </g>
          <path d={areaPath} fill="var(--chart-area)" />
          <path
            d={linePath}
            fill="none"
            stroke="var(--chart-stroke)"
            strokeWidth="2"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        <div className="pointer-events-none absolute inset-y-0 left-0 flex flex-col justify-between py-[9px] font-mono text-[10px] opacity-65">
          {yTicks.map((t, i) => (
            <span key={i} className="leading-none">
              {t.val}
            </span>
          ))}
        </div>

        {point && (
          <div
            className="absolute top-0 bottom-[3%] w-px bg-white/55 pointer-events-none -translate-x-1/2"
            style={{ left: `${xPct}%` }}
          />
        )}
        {activeIdx !== undefined && (
          <div
            className="absolute w-[9px] h-[9px] rounded-full bg-[var(--lemon)] border-[1.5px] border-white -translate-x-1/2 -translate-y-1/2 pointer-events-none"
            style={{
              left: `${xPct}%`,
              top: `${yPct}%`,
              background: '#ffee66',
              borderColor: '#ffffff',
            }}
          />
        )}
        {tooltip.mounted && shownTip && (
          <div
            className="holo-sheet absolute top-[10%] -translate-x-1/2 pointer-events-none text-xs !py-2 !px-2.5"
            data-state={tooltip.closing ? 'closed' : 'open'}
            style={{ left: `${Math.max(18, Math.min(82, shownTip.xPct))}%` }}
          >
            <div className="font-mono text-[11px]">
              {shownTip.bucket.replace('T', ' ')}
            </div>
            <div className="text-[11px] opacity-85 mt-0.5">
              请求 {shownTip.total} · 成功 {shownTip.success}
            </div>
          </div>
        )}
      </div>
      <div className="flex justify-between pl-9 pt-1 font-mono text-[11px] opacity-60">
        {series.map(
          (p, i) =>
            (i % xStep === 0 || i === series.length - 1) && (
              <span key={i}>
                {series.length <= 24
                  ? p.bucket.slice(11, 16)
                  : p.bucket.slice(5, 10)}
              </span>
            ),
        )}
      </div>
    </div>
  )
}

function statusShortLabel(key: string): string {
  const lower = key.toLowerCase()
  if (lower === 'success' || lower === 'ok') return 'OK'
  if (lower.includes('cool')) return 'CD'
  if (lower.includes('not_found') || lower === '404') return '404'
  if (lower.includes('err') || lower.includes('fail')) return 'ERR'
  return key.slice(0, 4).toUpperCase()
}

export function Dashboard() {
  const [range, setRange] = useState<Range>('24h')
  const [live, setLive] = useState(true)
  const system = useQuery({
    queryKey: ['system'],
    queryFn: api.system,
    refetchInterval: live ? 3000 : false,
    refetchIntervalInBackground: false,
  })
  const overview = useQuery({
    queryKey: ['overview'],
    queryFn: api.overview,
    refetchInterval: live ? 5000 : false,
    refetchIntervalInBackground: false,
  })
  const metrics = useQuery({
    queryKey: ['metrics', range],
    queryFn: () => api.metrics(range),
    refetchInterval: live ? 10000 : false,
    refetchIntervalInBackground: false,
  })

  const lastUpdated = Math.max(
    system.dataUpdatedAt,
    overview.dataUpdatedAt,
    metrics.dataUpdatedAt,
  )

  const s = system.data
  const r = s?.runtime
  const h = s?.host
  const o = overview.data
  const m = metrics.data
  const refreshing =
    system.isFetching || overview.isFetching || metrics.isFetching

  const cpuPct =
    h?.load_avg && r && r.num_cpu > 0
      ? Math.round((Number(h.load_avg[0]) * 100) / r.num_cpu)
      : undefined

  const services: [string, boolean | undefined][] = [
    ['Admin API', system.isError ? false : s ? true : undefined],
    ['MySQL', s?.dependencies.db],
    ['R2', s?.dependencies.r2],
    ...(typeof s?.dependencies.bot === 'boolean'
      ? ([['QQ Bot', s.dependencies.bot]] as [string, boolean | undefined][])
      : []),
  ]

  const statusEntries = m ? Object.entries(m.status_distribution) : []
  const statusTotal = statusEntries.reduce((sum, [, n]) => sum + n, 0)
  const faders = statusEntries.slice(0, 5)
  const latency = m?.duration_ms

  return (
    <div className="space-y-4">
      <div className="grid lg:grid-cols-[1.65fr_1fr] gap-4">
        {/* Top-left Hologram Sheet: KPIs + Smooth Curve + Waveform */}
        <div className="holo-sheet p-3.5 md:p-5 flex flex-col justify-between gap-3 md:gap-4 min-w-0">
          {metrics.isPending && !m ? (
            <>
              <div
                className="grid grid-cols-2 sm:grid-cols-4 pb-4 gap-3"
                style={{ borderBottom: '1px solid var(--hairline, var(--line))' }}
              >
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i}>
                    <Skeleton className="h-3 w-14 mb-2" />
                    <Skeleton className="h-7 w-20" />
                  </div>
                ))}
              </div>
              <div>
                <div className="flex items-center justify-between mb-3">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-7 w-36 rounded-md" />
                </div>
                <Skeleton className="h-44 w-full" />
              </div>
              <Skeleton className="h-5 w-full" />
            </>
          ) : m ? (
            <>
              <div
                className="grid grid-cols-2 sm:grid-cols-4 pb-4 gap-3"
                style={{ borderBottom: '1px solid var(--hairline, var(--line))' }}
              >
                {[
                  { label: '请求总量', value: m.total_requests.toLocaleString() },
                  { label: '成功率', value: `${m.success_rate}%` },
                  { label: '活跃用户', value: m.active_users.toLocaleString() },
                  { label: '活跃群组', value: m.active_groups.toLocaleString() },
                ].map((kpi, idx) => (
                  <div
                    key={kpi.label}
                    className={
                      idx === 0 || idx === 2
                        ? 'pr-3 border-r'
                        : idx === 1
                          ? 'sm:pr-3 sm:border-r'
                          : ''
                    }
                    style={{
                      borderColor:
                        idx < 3 ? 'var(--hairline, var(--line))' : undefined,
                    }}
                  >
                    <div className="text-[11px] opacity-65">{kpi.label}</div>
                    <div className="text-2xl font-bold mt-0.5 tracking-tight">
                      {kpi.value}
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
                  <span className="text-xs font-medium opacity-90">
                    请求趋势 · {range}
                  </span>
                  <div className="flex items-center gap-2">
                    <Segmented<Range>
                      value={range}
                      onChange={setRange}
                      options={rangeOptions}
                      ariaLabel="统计时间范围"
                    />
                    <button
                      type="button"
                      className="wire-btn inline-flex items-center gap-1.5"
                      title="刷新数据"
                      onClick={() => client.invalidateQueries()}
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
                      />
                      <span className="hidden sm:inline">刷新</span>
                    </button>
                  </div>
                </div>
                <div key={range} className="page-enter">
                  <Chart series={m.time_series} />
                </div>
              </div>

              <div
                className="pt-3 flex items-center justify-between gap-3"
                style={{ borderTop: '1px solid var(--hairline, var(--line))' }}
              >
                <svg
                  viewBox="0 0 420 20"
                  className="flex-1 h-4 opacity-75 min-w-0 max-sm:hidden"
                  preserveAspectRatio="none"
                >
                  <path
                    d="M0 10 H24 L28 4 L32 16 L36 10 H68 L72 2 L76 18 L80 7 L84 13 L88 10 H140 L144 5 L148 15 L152 10 H210 L214 1 L218 19 L222 6 L226 14 L230 10 H290 L294 4 L298 16 L302 10 H360 L364 3 L368 17 L372 8 L376 12 L380 10 H420"
                    fill="none"
                    stroke="var(--wave-stroke)"
                    strokeWidth="1.2"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
                <span className="font-mono text-[11px] opacity-70 max-sm:mx-auto">
                  P50 {latency?.p50 ?? '—'}ms · P95 {latency?.p95 ?? '—'}ms · P99{' '}
                  {latency?.p99 ?? '—'}ms
                </span>
              </div>
            </>
          ) : (
            <div className="text-[var(--fg-dim)] text-center text-[13px] grid place-items-center py-16">
              暂无监控数据
            </div>
          )}
        </div>

        {/* Top-right Coral-Red DAW Console Sheet */}
        <div className="holo-red p-3.5 md:p-5 flex flex-col justify-between gap-3 md:gap-4 min-w-0">
          <div>
            <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-white/25">
              <span className="text-xs font-semibold">节点控制台</span>
              <div className="flex items-center gap-2">
                {lastUpdated > 0 && (
                  <span className="font-mono text-[10px] opacity-70 tabular-nums">
                    {new Date(lastUpdated).toLocaleTimeString('zh-CN', {
                      hour12: false,
                    })}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setLive((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border border-white/35 bg-white/10 hover:bg-white/20 font-mono text-[10px] transition-colors"
                  title={live ? '点击暂停实时刷新（3s/5s/10s）' : '点击恢复实时刷新'}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      system.isError
                        ? 'bg-rose-300'
                        : live
                          ? 'bg-emerald-300 live-dot'
                          : 'bg-white/50'
                    }`}
                  />
                  {system.isError
                    ? 'OFFLINE'
                    : live
                      ? 'LIVE'
                      : 'PAUSED'}
                </button>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <Knob label="内存" value={h?.mem?.used_percent} delayMs={0} />
              <Knob label="磁盘" value={h?.disk?.used_percent} delayMs={100} />
              <Knob label="CPU" value={cpuPct} accent="var(--knob-cpu)" delayMs={200} />
            </div>
            {r && s && (
              <div
                className="font-mono text-[10px] opacity-75 text-center mt-3 truncate"
                title={`${r.go_version} · ${r.os}/${r.arch} · ${r.num_cpu} 核 · ${r.goroutines} goroutines · ${r.alloc_mb} MB`}
              >
                {r.num_cpu} 核 · {r.goroutines} goroutines · {r.alloc_mb} MB ·{' '}
                {Math.floor(s.uptime_seconds / 3600)}h{' '}
                {Math.floor(s.uptime_seconds / 60) % 60}m
              </div>
            )}
          </div>

          <div className="py-3.5 border-y border-white/25">
            {statusTotal === 0 ? (
              <div className="h-[92px] flex items-center justify-center text-xs opacity-75">
                {metrics.isPending ? '加载中…' : '暂无请求数据'}
              </div>
            ) : (
              <div className="space-y-2.5">
                {faders.map(([key, count], idx) => {
                  const ratio = Math.round((count / statusTotal) * 100)
                  const widthPct = count > 0 ? Math.max(4, ratio) : 0
                  const barColor =
                    key.toLowerCase() === 'success'
                      ? 'var(--ok)'
                      : key.toLowerCase().includes('cool')
                        ? 'var(--knob-cpu)'
                        : 'var(--knob-arc)'
                  return (
                    <div key={`${range}-${key}`} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="font-medium opacity-90">
                          {statusShortLabel(key)}
                        </span>
                        <span className="opacity-80 tabular-nums">
                          {count.toLocaleString()} · {ratio}%
                        </span>
                      </div>
                      <div className="status-bar-track h-[7px] rounded-full bg-white/14 overflow-hidden">
                        <div
                          className="status-bar-fill h-full rounded-full bg-white/90"
                          style={{
                            width: `${widthPct}%`,
                            background: barColor,
                            animationDelay: `${idx * 70}ms`,
                          }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <div
            className={`grid gap-2 text-center text-xs ${
              services.length >= 4 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'
            }`}
          >
            {services.map(([name, ok]) => (
              <div
                key={name}
                className="py-1.5 px-1 rounded border border-white/35 bg-white/10"
              >
                <div className="font-mono text-[10px] opacity-75 truncate">
                  {name === 'Admin API' ? 'API' : name}
                </div>
                <div className="font-semibold mt-0.5 flex items-center justify-center gap-1">
                  <i
                    className={
                      ok === undefined
                        ? ''
                        : ok
                          ? 'bg-[var(--ok)]'
                          : 'bg-[var(--accent)]'
                    }
                    style={{ marginRight: 0 }}
                  />
                  {ok === undefined ? '未知' : ok ? '正常' : '异常'}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom Divided Hologram Window: Top Actors + Recent Requests */}
      <div className="holo-sheet p-3.5 md:p-5 grid md:grid-cols-[1fr_1.4fr] gap-4 md:gap-6 min-w-0">
        <div className="min-w-0">
          <div
            className="text-xs font-semibold pb-2.5 mb-2 opacity-90"
            style={{ borderBottom: '1px solid var(--hairline, var(--line))' }}
          >
            热门声优
          </div>
          {metrics.isPending && !m ? (
            <div className="grid gap-2.5 py-1">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-7 w-full" />
              ))}
            </div>
          ) : !m || m.top_voice_actors.length === 0 ? (
            <div className="text-[var(--fg-dim)] text-center text-[13px] grid place-items-center py-8">
              暂无数据
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--hairline)' }}>
              {m.top_voice_actors.slice(0, 5).map((a, i) => (
                <Link
                  key={a.id}
                  to={`/images?actor=${a.id}`}
                  className="flex items-center justify-between py-2 px-1.5 -mx-1.5 rounded text-sm text-inherit transition-colors"
                  style={{ borderColor: 'var(--hairline)' }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = 'var(--panel-tint-hover)'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'transparent'
                  }}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono text-xs opacity-65 shrink-0">
                      0{i + 1}
                    </span>
                    <span className="truncate">{a.name}</span>
                  </span>
                  <span className="font-mono text-xs opacity-80 shrink-0">
                    {a.requests} →
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div
          className="md:pl-6 md:border-l min-w-0"
          style={{ borderColor: 'var(--hairline)' }}
        >
          <div
            className="flex items-center justify-between gap-2 flex-wrap text-xs pb-2.5 mb-2 opacity-90"
            style={{ borderBottom: '1px solid var(--hairline, var(--line))' }}
          >
            <span className="font-semibold">最近请求</span>
            {o && (
              <span className="font-mono opacity-75">
                声优 {o.voice_actor_total} · 别名 {o.alias_total} · 图片{' '}
                {o.image_total}
              </span>
            )}
          </div>
          {overview.isPending && !o ? (
            <div className="grid gap-2 py-1">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-7 w-full" />
              ))}
            </div>
          ) : !o?.recent_logs || o.recent_logs.length === 0 ? (
            <div className="text-[var(--fg-dim)] text-center text-[13px] grid place-items-center py-8">
              暂无请求记录
            </div>
          ) : (
            <div className="space-y-1.5 text-xs font-mono overflow-x-auto no-scrollbar">
              {o.recent_logs.map((l) => {
                const ok = l.status === 'success'
                return (
                  <div
                    key={l.id}
                    className="grid grid-cols-[1fr_auto] sm:grid-cols-[72px_1fr_72px_58px] gap-x-2 gap-y-1 items-center py-1.5 px-2 rounded transition-colors sm:min-w-[340px]"
                    style={{ background: 'var(--panel-tint)' }}
                  >
                    <span className="opacity-65">
                      {new Date(l.created_at).toLocaleTimeString('zh-CN', {
                        hour12: false,
                      })}
                    </span>
                    <span className="truncate font-sans max-sm:row-start-1" title={String(l.user_id)}>
                      {l.command}
                    </span>
                    <span
                      className="max-sm:col-start-2 max-sm:row-start-1 max-sm:text-right"
                      style={{ color: ok ? 'var(--ok)' : 'var(--pending)' }}
                    >
                      {l.status}
                    </span>
                    <span className="text-right opacity-80">
                      {l.response_time_ms ?? '—'} ms
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
