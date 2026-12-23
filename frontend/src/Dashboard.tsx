import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Activity, Server, ArrowUpRight, Radio, RefreshCw } from 'lucide-react'
import { api } from './api'
import type { Metrics } from './api/types'
import { client } from './ui'
const colors = ['#69ceac', '#f5b96c', '#929bee', '#ee8093']
function Gauge({
  label,
  value,
  color,
}: {
  label: string
  value?: number
  color: string
}) {
  return (
    <div className="text-center">
      <svg viewBox="0 0 100 100" className="w-full max-w-28 mx-auto mb-1">
        <g
          fill="none"
          strokeWidth="7"
          strokeLinecap="round"
          transform="rotate(135 50 50)"
        >
          <circle
            cx="50"
            cy="50"
            r="41"
            pathLength="100"
            stroke="var(--line)"
            strokeDasharray="75 100"
          />
          <circle
            cx="50"
            cy="50"
            r="41"
            pathLength="100"
            stroke={color}
            strokeDasharray={Math.min(value ?? 0, 100) * 0.75 + ' 100'}
          />
        </g>
        <text
          x="50"
          y="56"
          textAnchor="middle"
          fill="currentColor"
          fontWeight="600"
          fontSize="17"
        >
          {value === undefined ? '—' : value + '%'}
        </text>
      </svg>
      {label}
    </div>
  )
}
function Chart({ series }: { series: Metrics['time_series'] }) {
  const [hover, set] = useState<number>()
  const max = Math.max(1, ...series.map((p) => p.total)) * 1.1
  const x = (i: number) => (i * 600) / Math.max(series.length - 1, 1)
  const y = (n: number) => 170 - (n / max) * 164
  const points = series.map((p, i) => x(i) + ',' + y(p.total)).join(' ')
  const point = hover === undefined ? undefined : series[hover]
  return (
    <div className="relative mt-5">
      <svg
        className="w-full h-44"
        viewBox="0 0 600 175"
        preserveAspectRatio="none"
        onPointerLeave={() => set(undefined)}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          set(
            Math.round(
              ((e.clientX - box.left) / box.width) * (series.length - 1),
            ),
          )
        }}
      >
        <defs>
          <linearGradient id="area" x2="0" y2="1">
            <stop stopColor="#818cf8" stopOpacity=".38" />
            <stop offset="1" stopColor="#818cf8" stopOpacity=".01" />
          </linearGradient>
        </defs>
        {[10, 50, 90, 130, 170].map((v) => (
          <path
            key={v}
            d={'M0 ' + v + 'H600'}
            stroke="var(--line)"
            strokeDasharray="4 4"
          />
        ))}
        <polygon points={'0,170 ' + points + ' 600,170'} fill="url(#area)" />
        <polyline
          points={points}
          fill="none"
          stroke="#8993ff"
          strokeWidth="2.5"
          vectorEffect="non-scaling-stroke"
        />
        {point && (
          <g stroke="currentColor">
            <path d={'M' + x(hover!) + ' 0V170'} />
            <circle cx={x(hover!)} cy={y(point.total)} r="4" fill="#5e6ad2" />
          </g>
        )}
      </svg>
      <div className="row">
        {series.map(
          (p, i) =>
            i % Math.ceil(series.length / 6) === 0 && (
              <small key={i}>
                {series.length === 24
                  ? p.bucket.slice(11, 16)
                  : p.bucket.slice(5, 10)}
              </small>
            ),
        )}
      </div>
      {point && (
        <div
          className="panel tooltip"
          style={{ left: Math.max(20, Math.min(80, x(hover!) / 6)) + '%' }}
        >
          {point.bucket.replace('T', ' ')}
          <br />
          请求 {point.total} · 成功 {point.success}
        </div>
      )}
    </div>
  )
}
export function Dashboard() {
  const [range, set] = useState('24h')
  const system = useQuery({
    queryKey: ['system'],
    queryFn: api.system,
    refetchInterval: 30000,
  })
  const s = system.data,
    r = s?.runtime,
    h = s?.host
  const o = useQuery({
    queryKey: ['overview'],
    queryFn: api.overview,
    refetchInterval: 60000,
  }).data
  const m = useQuery({
    queryKey: ['metrics', range],
    queryFn: () => api.metrics(range),
    refetchInterval: 60000,
  }).data
  const services = {
    'QQ Bot': s?.dependencies.bot,
    'Admin API': system.isError ? false : s ? true : undefined,
    MySQL: s?.dependencies.db,
    R2: s?.dependencies.r2,
  }
  return (
    <div className="grid gap-4">
      <div className="row">
        <h1>系统概览</h1>
        <button title="刷新" onClick={() => client.invalidateQueries()}>
          <RefreshCw />
          刷新
        </button>
      </div>
      <div className="grid lg:grid-cols-[1.85fr_1fr] gap-4">
        <div className="panel">
          <h2>
            <Server />
            服务器资源
          </h2>
          <div className="grid grid-cols-3 my-4">
            <Gauge
              label="主机内存"
              value={h?.mem?.used_percent}
              color="#949aff"
            />
            <Gauge
              label="磁盘空间"
              value={h?.disk?.used_percent}
              color="#6ccaba"
            />
            <Gauge
              label="CPU 负载"
              value={
                h?.load_avg && r
                  ? Math.round((Number(h.load_avg[0]) * 100) / r.num_cpu)
                  : undefined
              }
              color="#e9b07d"
            />
          </div>
          <small title="CPU 负载为一分钟平均负载除以逻辑核心数">
            {r && s
              ? `${r.go_version} · ${r.os}/${r.arch} · ${r.num_cpu} 核 · ${r.goroutines} goroutines · ${r.alloc_mb} MB · 运行 ${Math.floor(s.uptime_seconds / 3600)}h ${Math.floor(s.uptime_seconds / 60) % 60}m`
              : '暂无运行数据'}
          </small>
        </div>
        <div className="panel">
          <h2>
            <Radio />
            服务健康
          </h2>
          {Object.entries(services).map(([name, ok]) => (
            <div className="row service" key={name}>
              {name}
              <small>
                <i className={ok === undefined ? '' : ok ? 'ok' : 'rejected'} />
                {ok === undefined ? '未知' : ok ? '正常' : '异常'}
              </small>
            </div>
          ))}
        </div>
      </div>
      <div className="row mt-3">
        <h1>请求监控</h1>
        <div className="tabs">
          {['24h', '7d', '30d'].map((t) => (
            <button
              key={t}
              className={t === range ? 'active' : ''}
              onClick={() => set(t)}
            >
              {t}
            </button>
          ))}
        </div>
      </div>
      {m && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {Object.entries({
              请求总量: m.total_requests,
              成功率: m.success_rate + '%',
              活跃用户: m.active_users,
              活跃群组: m.active_groups,
            }).map(([label, n]) => (
              <div key={label} className="panel">
                <small>{label}</small>
                <div className="text-2xl font-semibold mt-1">
                  {n.toLocaleString()}
                </div>
              </div>
            ))}
          </div>
          <div className="grid lg:grid-cols-[1.85fr_1fr] gap-4">
            <div className="panel min-w-0">
              <h2>
                <Activity />
                请求趋势 <small className="ml-auto">UTC</small>
              </h2>
              <Chart series={m.time_series} />
            </div>
            <div className="panel">
              <h2>热门声优</h2>
              {m.top_voice_actors.slice(0, 5).map((a, i) => (
                <Link
                  className="row service"
                  key={a.id}
                  to={'/images?actor=' + a.id}
                >
                  <span>
                    <small>0{i + 1}　</small>
                    {a.name}
                  </span>
                  <span className="flex items-center gap-2">
                    {a.requests}
                    <ArrowUpRight />
                  </span>
                </Link>
              ))}
            </div>
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            <div className="panel">
              <h2>状态分布</h2>
              <div className="flex rounded-full overflow-hidden h-3 my-5">
                {Object.entries(m.status_distribution).map(([k, n], i) => (
                  <div key={k} style={{ flex: n, background: colors[i % 4] }} />
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3">
                {Object.entries(m.status_distribution).map(([k, n], i) => (
                  <span key={k}>
                    <i style={{ background: colors[i % 4] }} />
                    {k}　{n}
                  </span>
                ))}
              </div>
            </div>
            <div className="panel">
              <h2>响应延迟</h2>
              {Object.entries(m.duration_ms).map(([k, n]) => (
                <div key={k} className="row mt-4">
                  <small>{k.toUpperCase()}</small>
                  <progress
                    className="flex-1 min-w-0"
                    max={m.duration_ms.p99 || 1}
                    value={n ?? 0}
                  />
                  {n ?? '—'} ms
                </div>
              ))}
            </div>
          </div>
        </>
      )}
      {o && (
        <div className="panel scroll">
          <div className="row mb-4 flex-wrap">
            <h2>最近请求</h2>
            <small>
              声优 {o.voice_actor_total} · 别名 {o.alias_total} · 图片{' '}
              {o.image_total} · 待审核 {o.pending_image_total}
            </small>
          </div>
          <table>
            <thead>
              <tr>
                <th>时间</th>
                <th>用户</th>
                <th>指令</th>
                <th>状态</th>
                <th>延迟</th>
              </tr>
            </thead>
            <tbody>
              {o.recent_logs?.map((l) => (
                <tr key={l.id}>
                  <td>{new Date(l.created_at).toLocaleString()}</td>
                  <td>{l.user_id}</td>
                  <td>{l.command}</td>
                  <td>
                    <i className={l.status === 'success' ? 'ok' : 'pending'} />
                    {l.status}
                  </td>
                  <td>{l.response_time_ms ?? '—'} ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
