import { useEffect, useMemo, useState, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import {
  BrowserRouter,
  Routes,
  Route,
  NavLink,
  Navigate,
  Link,
  useNavigate,
  useLocation,
} from 'react-router-dom'
import {
  Mic2,
  Sun,
  Moon,
  Search,
  LogOut,
  Loader2,
  ArrowRight,
  LayoutDashboard,
  Images,
  UserCircle2,
  Lock,
  User as UserIcon,
} from 'lucide-react'
import { api, demo } from './api'
import type { User } from './api/types'
import {
  client,
  save,
  field,
  Modal,
  Toast,
  notify,
  roleLabels,
  useCatalog,
} from './ui'
import { Dashboard } from './Dashboard'
import { Gallery } from './Gallery'
import { Actors, AccountPage } from './Catalog'
import { Uploads } from './Uploads'
import { applyBgPrefs, loadBgPrefs, pickRandomLoginBg } from './lib/bgPrefs'
import './style.css'

const brandLogo = (
  <img
    src="/icons/ufo.svg"
    alt=""
    width={26}
    height={26}
    className="shrink-0 block"
    aria-hidden="true"
  />
)

const bunnyIcon = (
  <img
    src="/icons/nono-bunny.svg"
    alt=""
    width={24}
    height={24}
    className="block"
    aria-hidden="true"
  />
)

const catHeadphoneIcon = (
  <img
    src="/icons/yuno-cat-headphones.svg"
    alt=""
    width={24}
    height={24}
    className="block"
    aria-hidden="true"
  />
)

const brand = (
  <span className="brand-link">
    {brandLogo}
    <span>Seiyuu∞Bot</span>
  </span>
)

const pages = [
  { path: '/', label: '监控', Icon: LayoutDashboard },
  { path: '/images', label: '图库', Icon: Images },
  { path: '/actors', label: '声优', Icon: Mic2 },
]

function expire() {
  client.setQueryData(['me'], null)
  client.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' })
}

function ThemePill({
  light,
  toggle,
}: {
  light: boolean
  toggle: (next: boolean) => void
}) {
  return (
    <button
      type="button"
      className={`theme-toggle${light ? ' is-light' : ''}`}
      role="switch"
      aria-checked={light}
      aria-label={light ? '当前 NONO 浅色模式，点击切换 YUNO 深色模式' : '当前 YUNO 深色模式，点击切换 NONO 浅色模式'}
      title={light ? 'NONO → 切换 YUNO' : 'YUNO → 切换 NONO'}
      onClick={() => toggle(!light)}
    >
      <span className="theme-toggle-thumb" aria-hidden="true">
        {light ? bunnyIcon : catHeadphoneIcon}
      </span>
    </button>
  )
}

function CommandPalette({
  open,
  actions,
  close,
}: {
  open: boolean
  actions: {
    key: string
    label: string
    Icon: ComponentType<{ className?: string }>
    run: () => void
  }[]
  close: () => void
}) {
  const nav = useNavigate()
  const { actors, search } = useCatalog()
  const [term, setTerm] = useState('')
  const [highlight, setHighlight] = useState(0)

  const filteredActions = useMemo(() => {
    const t = term.trim().toLowerCase()
    if (!t) return actions
    return actions.filter((a) => a.label.toLowerCase().includes(t))
  }, [actions, term])

  const matchedActors = useMemo(() => {
    const t = term.trim()
    const list = t ? search(t) : actors.slice(0, 6)
    return list.slice(0, 8)
  }, [actors, search, term])

  const allItems = useMemo(
    () => [
      ...filteredActions.map((a) => ({
        group: 'action' as const,
        key: a.key,
        label: a.label,
        hint: '',
        Icon: a.Icon,
        run: a.run,
      })),
      ...matchedActors.map((a) => ({
        group: 'actor' as const,
        key: 'actor-' + a.id,
        label: a.name,
        hint: `${a.image_count} 张`,
        Icon: Mic2,
        run: () => nav(`/images?actor=${a.id}`),
      })),
    ],
    [filteredActions, matchedActors, nav],
  )

  useEffect(() => {
    setHighlight(0)
  }, [term])

  useEffect(() => {
    if (open) {
      setTerm('')
      setHighlight(0)
    }
  }, [open])

  const actionCount = filteredActions.length

  return (
    <Modal title="命令面板" open={open} close={close}>
      <div className="palette-search">
        <Search className="palette-search-icon" />
        <input
          className="w-full"
          placeholder="查找页面、操作或声优…"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setHighlight((h) => (allItems.length ? (h + 1) % allItems.length : 0))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setHighlight((h) =>
                allItems.length ? (h - 1 + allItems.length) % allItems.length : 0,
              )
            } else if (e.key === 'Enter' && allItems[highlight]) {
              e.preventDefault()
              close()
              allItems[highlight].run()
            }
          }}
        />
      </div>
      <div className="palette-list">
        {filteredActions.length > 0 && (
          <div className="palette-group">
            <div className="palette-group-title">页面与操作</div>
            {filteredActions.map((item, idx) => {
              const Icon = item.Icon
              return (
                <button
                  key={item.key}
                  type="button"
                  className={
                    'palette-item' + (idx === highlight ? ' highlighted' : '')
                  }
                  onMouseEnter={() => setHighlight(idx)}
                  onClick={() => {
                    close()
                    item.run()
                  }}
                >
                  <Icon />
                  <span>{item.label}</span>
                  <ArrowRight className="palette-arrow" />
                </button>
              )
            })}
          </div>
        )}
        {matchedActors.length > 0 && (
          <div className="palette-group">
            <div className="palette-group-title">声优图库</div>
            {matchedActors.map((actor, idx) => {
              const flatIdx = actionCount + idx
              return (
                <button
                  key={actor.id}
                  type="button"
                  className={
                    'palette-item' +
                    (flatIdx === highlight ? ' highlighted' : '')
                  }
                  onMouseEnter={() => setHighlight(flatIdx)}
                  onClick={() => {
                    close()
                    nav(`/images?actor=${actor.id}`)
                  }}
                >
                  <Mic2 />
                  <span>{actor.name}</span>
                  <small className="ml-auto mono">{actor.image_count}</small>
                </button>
              )
            })}
          </div>
        )}
        {allItems.length === 0 && (
          <div className="empty py-8">未找到匹配项</div>
        )}
      </div>
      <div className="palette-footer">
        <span>
          <kbd className="kbd">↑↓</kbd> 选择
        </span>
        <span>
          <kbd className="kbd">Enter</kbd> 跳转
        </span>
        <span>
          <kbd className="kbd">Esc</kbd> 关闭
        </span>
      </div>
    </Modal>
  )
}

function LoginScreen({
  light,
  toggle,
  onSuccess,
}: {
  light: boolean
  toggle: (next: boolean) => void
  onSuccess: (user: User) => void
}) {
  const [busy, setBusy] = useState(false)
  const [focused, setFocused] = useState(false)
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, mx: 50, my: 50 })

  useEffect(() => {
    const chosen = pickRandomLoginBg()
    document.documentElement.style.setProperty(
      '--login-bg-image',
      `url('${chosen}')`,
    )
    return () => {
      document.documentElement.style.removeProperty('--login-bg-image')
    }
  }, [])

  const handleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5
    setTilt({
      rx: focused ? 0 : -ny * 5,
      ry: focused ? 0 : nx * 6,
      mx: (nx + 0.5) * 100,
      my: (ny + 0.5) * 100,
    })
    document.documentElement.style.setProperty(
      '--login-px',
      `${(-nx * 12).toFixed(1)}px`,
    )
    document.documentElement.style.setProperty(
      '--login-py',
      `${(-ny * 10).toFixed(1)}px`,
    )
  }

  const resetTilt = () => {
    setTilt({ rx: 0, ry: 0, mx: 50, my: 50 })
    document.documentElement.style.setProperty('--login-px', '0px')
    document.documentElement.style.setProperty('--login-py', '0px')
  }

  return (
    <div
      className="login-stage"
      onPointerMove={handleMove}
      onPointerLeave={resetTilt}
    >
      <div className="login-topbar">
        <div className="login-hero-brand">
          {brand}
          <span className="font-mono text-[10px] px-2 py-0.5 rounded-full border border-white/30 bg-white/10 text-white">
            CONSOLE
          </span>
        </div>
        <ThemePill light={light} toggle={toggle} />
      </div>

      <div className="login-grid">
        <div className="login-hero-footer hidden md:flex items-center gap-2 text-xs text-white/90">
          <span className="w-2 h-2 rounded-full bg-emerald-300 live-dot" />
          <span>{demo ? 'Mock 演示模式' : '已连接服务'}</span>
        </div>

        <form
          className={`holo-sheet login-card ${focused ? 'is-focused' : ''}`}
          style={{
            transform: `perspective(960px) rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg)`,
            ['--mx' as string]: `${tilt.mx.toFixed(1)}%`,
            ['--my' as string]: `${tilt.my.toFixed(1)}%`,
          }}
          onFocusCapture={() => {
            setFocused(true)
            setTilt((prev) => ({ ...prev, rx: 0, ry: 0 }))
          }}
          onBlurCapture={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setFocused(false)
            }
          }}
          onSubmit={async (e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            setBusy(true)
            try {
              const { user } = await api.login(
                field(f, 'username'),
                field(f, 'password'),
              )
              onSuccess(user)
            } catch (err) {
              notify((err as Error).message, 'error')
            } finally {
              setBusy(false)
            }
          }}
        >
          <div className="login-sheen" aria-hidden="true" />

          {/* Top Zone: Brand + Status */}
          <div className="flex items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2.5">
              {brandLogo}
              <span className="font-bold text-base tracking-tight">
                Seiyuu∞Bot
              </span>
            </div>
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] px-2 py-0.5 rounded-full border border-current/15 opacity-75">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 live-dot" />
              {demo ? 'DEMO' : 'ONLINE'}
            </span>
          </div>

          {/* Middle Zone: Heading + Form Fields */}
          <div className="grid gap-6 my-auto py-4">
            <div className="space-y-2">
              <h1 className="text-[28px] font-bold tracking-tight leading-none">
                登录工作台
              </h1>
              <div
                className="h-[2px] w-10 rounded-full"
                style={{ background: 'var(--accent)' }}
              />
            </div>

            <div className="grid gap-4">
              <label className="block">
                <span className="text-xs font-medium opacity-75">用户名</span>
                <div className="login-input-wrap">
                  <UserIcon className="w-4 h-4 login-input-icon" />
                  <input
                    name="username"
                    required
                    autoComplete="username"
                    placeholder="输入用户名"
                    defaultValue={demo ? 'admin' : ''}
                  />
                </div>
              </label>

              <label className="block">
                <span className="text-xs font-medium opacity-75">密码</span>
                <div className="login-input-wrap">
                  <Lock className="w-4 h-4 login-input-icon" />
                  <input
                    type="password"
                    name="password"
                    required
                    autoComplete="current-password"
                    placeholder="输入密码"
                    defaultValue={demo ? 'admin123' : ''}
                  />
                </div>
              </label>
            </div>

            <button disabled={busy} className="wire-btn-red h-[48px] text-sm w-full">
              {busy ? (
                <Loader2 className="animate-spin" />
              ) : (
                <>
                  <span>{demo ? '登录演示环境' : '登录'}</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </div>

          {/* Bottom Zone: Hairline Meta + Mewtype 5-dot Strip */}
          <div
            className="pt-4 flex items-center justify-between text-[11px] font-mono opacity-60"
            style={{ borderTop: '1px solid var(--hairline)' }}
          >
            <span>{demo ? 'MOCK SESSION' : 'PRIVATE CONSOLE'}</span>
            <span className="inline-flex items-center gap-1" aria-hidden="true">
              <i style={{ background: '#ffee55', marginRight: 0, width: 6, height: 6 }} />
              <i style={{ background: '#ffbbcc', marginRight: 0, width: 6, height: 6 }} />
              <i style={{ background: '#4477cc', marginRight: 0, width: 6, height: 6 }} />
              <i style={{ background: '#9977cc', marginRight: 0, width: 6, height: 6 }} />
              <i style={{ background: '#ee5577', marginRight: 0, width: 6, height: 6 }} />
            </span>
          </div>
        </form>
      </div>
    </div>
  )
}

function Auth() {
  const [light, toggle] = useState(localStorage.theme === 'light')
  useEffect(() => {
    document.documentElement.classList.toggle('light', light)
    localStorage.theme = light ? 'light' : 'dark'
  }, [light])
  useEffect(() => {
    applyBgPrefs(loadBgPrefs())
  }, [])
  const { data: user, isPending } = useQuery({
    queryKey: ['me'],
    queryFn: api.me,
    staleTime: Infinity,
  })
  const location = useLocation()
  const nav = useNavigate()
  useEffect(() => {
    window.addEventListener('expired', expire)
    return () => window.removeEventListener('expired', expire)
  }, [])
  useEffect(() => {
    const onLogin = !user && location.pathname === '/login'
    document.documentElement.classList.toggle('is-login', onLogin)
    return () => {
      document.documentElement.classList.remove('is-login')
      document.documentElement.style.removeProperty('--login-px')
      document.documentElement.style.removeProperty('--login-py')
    }
  }, [user, location.pathname])
  if (isPending)
    return (
      <div className="boot-screen" role="status">
        <Loader2 className="animate-spin" />
        <span className="text-xs">正在连接…</span>
      </div>
    )
  if (user) return <Shell user={user} light={light} toggle={toggle} />
  if (location.pathname !== '/login')
    return (
      <Navigate
        replace
        to="/login"
        state={{ from: location.pathname + location.search }}
      />
    )
  return (
    <LoginScreen
      light={light}
      toggle={toggle}
      onSuccess={(signedIn) => {
        client.setQueryData(['me'], signedIn)
        nav(location.state?.from || '/', { replace: true })
      }}
    />
  )
}

function Shell({
  user,
  light,
  toggle,
}: {
  user: User
  light: boolean
  toggle: (next: boolean) => void
}) {
  const nav = useNavigate()
  const location = useLocation()
  const [dialog, set] = useState('')
  const admin = user.role === 'admin',
    editor = user.role !== 'contributor'
  const links = pages
  const close = () => set('')
  const palette = () => set('commands')
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (!document.querySelector('[role=dialog]')) palette()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const actions = [
    ...links.map((p) => ({
      key: p.path,
      label: p.label,
      Icon: p.Icon,
      run: () => nav(p.path),
    })),
    {
      key: 'account',
      label: '我的账号',
      Icon: UserCircle2,
      run: () => nav('/account'),
    },
    {
      key: 'theme',
      label: light ? '切换 YUNO (深色)' : '切换 NONO (浅色)',
      Icon: light ? Moon : Sun,
      run: () => toggle(!light),
    },
  ]
  return (
    <Uploads>
      <div className="min-h-dvh flex flex-col">
        <header className="topbar-wrap">
          <div className="holo-sheet topbar">
            <div className="flex items-center gap-4 min-w-0 flex-wrap">
              <Link to="/" className="brand-link">
                {brandLogo}
                <span>Seiyuu∞Bot</span>
              </Link>
              <nav className="topnav" aria-label="主导航">
                {links.map(({ path, label }) => (
                  <NavLink
                    key={path}
                    to={path}
                    end={path === '/'}
                    className={({ isActive }) =>
                      'nav-tab' + (isActive ? ' active' : '')
                    }
                  >
                    {label}
                  </NavLink>
                ))}
              </nav>
            </div>
            <div className="topbar-right">
              <button
                type="button"
                className="wire-btn mono text-[11px] hidden sm:inline-flex"
                onClick={palette}
                title="快速查找 (Ctrl+K)"
              >
                ⌘K
              </button>
              <ThemePill light={light} toggle={toggle} />
              <NavLink
                to="/account"
                className={({ isActive }) =>
                  'topbar-user hover:bg-white/15 transition-colors rounded-lg px-2 py-1 no-underline text-inherit flex items-center gap-2' +
                  (isActive ? ' bg-white/15' : '')
                }
                title="进入个人账号页"
              >
                <span className="w-6 h-6 rounded-full grid place-items-center text-[11px] font-bold bg-white/20 border border-white/40 text-white shrink-0">
                  {user.username.slice(0, 1).toUpperCase()}
                </span>
                <span className="flex flex-col items-start leading-tight">
                  <b>{user.username}</b>
                  <small>{roleLabels[user.role]}</small>
                </span>
              </NavLink>
              <button
                type="button"
                className="topbar-icon-btn"
                title="退出登录"
                aria-label="退出登录"
                onClick={() => save(api.logout, expire, [])}
              >
                <LogOut />
              </button>
            </div>
          </div>
        </header>
        <main className="workspace flex-1">
          <div key={location.pathname} className="page-enter">
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route
                path="/images"
                element={<Gallery editor={editor} admin={admin} />}
              />
              <Route path="/actors" element={<Actors editor={editor} />} />
              <Route
                path="/account"
                element={<AccountPage user={user} onLogout={expire} />}
              />
              <Route path="/users" element={<Navigate replace to="/account" />} />
              <Route path="*" element={<Navigate replace to="/" />} />
            </Routes>
          </div>
        </main>
        <CommandPalette
          open={dialog === 'commands'}
          actions={actions}
          close={close}
        />
      </div>
    </Uploads>
  )
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <BrowserRouter>
      <Auth />
      <Toast />
    </BrowserRouter>
  </QueryClientProvider>,
)
