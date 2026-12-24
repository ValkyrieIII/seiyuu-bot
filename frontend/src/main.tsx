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
  <span className="brand-link inline-flex items-center gap-2 text-white no-underline font-bold text-[14px] tracking-[0.02em] shrink-0">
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
      <div className="relative mb-2.5">
        <Search className="absolute left-[11px] top-1/2 -translate-y-1/2 !w-[15px] !h-[15px] text-[var(--fg-dim)] pointer-events-none" />
        <input
          className="w-full !pl-[34px]"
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
      <div className="max-h-[320px] overflow-y-auto grid gap-2">
        {filteredActions.length > 0 && (
          <div className="grid gap-0.5">
            <div className="text-[11px] font-semibold text-[var(--fg-dim)] px-2.5 pt-1 pb-0.5">
              页面与操作
            </div>
            {filteredActions.map((item, idx) => {
              const Icon = item.Icon
              const isHi = idx === highlight
              return (
                <button
                  key={item.key}
                  type="button"
                  className={
                    'group w-full border py-2 px-2.5 rounded-[7px] text-[var(--fg)] text-[13px] hover:bg-white/14 hover:border-[var(--hairline)] ' +
                    (isHi
                      ? 'bg-white/14 border-[var(--hairline)]'
                      : 'border-transparent bg-transparent')
                  }
                  onMouseEnter={() => setHighlight(idx)}
                  onClick={() => {
                    close()
                    item.run()
                  }}
                >
                  <Icon />
                  <span>{item.label}</span>
                  <ArrowRight
                    className={
                      'ml-auto !w-3.5 !h-3.5 text-[var(--fg-dim)] transition-[opacity,transform] duration-150 group-hover:opacity-100 group-hover:translate-x-0.5 ' +
                      (isHi ? 'opacity-100 translate-x-0.5' : 'opacity-0')
                    }
                  />
                </button>
              )
            })}
          </div>
        )}
        {matchedActors.length > 0 && (
          <div className="grid gap-0.5">
            <div className="text-[11px] font-semibold text-[var(--fg-dim)] px-2.5 pt-1 pb-0.5">
              声优图库
            </div>
            {matchedActors.map((actor, idx) => {
              const flatIdx = actionCount + idx
              const isHi = flatIdx === highlight
              return (
                <button
                  key={actor.id}
                  type="button"
                  className={
                    'group w-full border py-2 px-2.5 rounded-[7px] text-[var(--fg)] text-[13px] hover:bg-white/14 hover:border-[var(--hairline)] ' +
                    (isHi
                      ? 'bg-white/14 border-[var(--hairline)]'
                      : 'border-transparent bg-transparent')
                  }
                  onMouseEnter={() => setHighlight(flatIdx)}
                  onClick={() => {
                    close()
                    nav(`/images?actor=${actor.id}`)
                  }}
                >
                  <Mic2 />
                  <span>{actor.name}</span>
                  <small className="ml-auto font-mono">{actor.image_count}</small>
                </button>
              )
            })}
          </div>
        )}
        {allItems.length === 0 && (
          <div className="text-[var(--fg-dim)] text-center text-[13px] grid place-items-center py-8">
            未找到匹配项
          </div>
        )}
      </div>
      <div className="flex items-center gap-3.5 mt-3 pt-2.5 border-t border-[var(--hairline)] text-[11px] text-[var(--fg-dim)]">
        <span className="inline-flex items-center gap-[5px]">
          <kbd className="inline-flex items-center justify-center text-[10px] font-mono leading-none px-1.5 py-[3px] rounded-[5px] border border-[var(--hairline)] bg-white/8 text-[var(--fg-soft)]">
            ↑↓
          </kbd>{' '}
          选择
        </span>
        <span className="inline-flex items-center gap-[5px]">
          <kbd className="inline-flex items-center justify-center text-[10px] font-mono leading-none px-1.5 py-[3px] rounded-[5px] border border-[var(--hairline)] bg-white/8 text-[var(--fg-soft)]">
            Enter
          </kbd>{' '}
          跳转
        </span>
        <span className="inline-flex items-center gap-[5px]">
          <kbd className="inline-flex items-center justify-center text-[10px] font-mono leading-none px-1.5 py-[3px] rounded-[5px] border border-[var(--hairline)] bg-white/8 text-[var(--fg-soft)]">
            Esc
          </kbd>{' '}
          关闭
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
      className="min-h-dvh relative flex flex-col px-4 pt-3.5 pb-6 md:px-[clamp(20px,4.5vw,56px)] md:pt-[22px] md:pb-7"
      onPointerMove={handleMove}
      onPointerLeave={resetTilt}
    >
      <div className="flex items-center justify-between gap-3 z-[5]">
        <div className="inline-flex items-center gap-2.5 py-1.5 pl-2.5 pr-3 rounded-full bg-[#121016]/44 border border-white/26 backdrop-blur-[10px]">
          {brand}
          <span className="font-mono text-[10px] px-2 py-0.5 rounded-full border border-white/30 bg-white/10 text-white">
            CONSOLE
          </span>
        </div>
        <ThemePill light={light} toggle={toggle} />
      </div>

      <div className="flex-1 w-full flex flex-col md:flex-row items-center justify-center md:justify-end relative gap-[18px] md:gap-0 py-4 md:pr-[clamp(0px,4vw,64px)]">
        <div className="hidden md:flex items-center gap-2 text-xs text-white/90 absolute left-0 bottom-1 bg-[#121016]/44 border border-white/24 backdrop-blur-[10px] rounded-full py-[5px] px-3">
          <span className="w-2 h-2 rounded-full bg-emerald-300 live-dot" />
          <span>{demo ? 'Mock 演示模式' : '已连接服务'}</span>
        </div>

        <form
          className={`holo-sheet login-card !px-5 !py-6 md:!px-[34px] md:!pt-8 md:!pb-7 flex flex-col justify-between gap-5 overflow-hidden ${focused ? 'is-focused' : ''}`}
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
          <div
            className="login-sheen absolute inset-0 pointer-events-none opacity-75 transition-opacity duration-200"
            aria-hidden="true"
          />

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
                <div className="relative mt-1.5 group">
                  <UserIcon className="w-4 h-4 absolute left-[11px] top-1/2 -translate-y-1/2 text-[var(--fg-dim)] pointer-events-none transition-colors duration-150 group-focus-within:text-[var(--accent)]" />
                  <input
                    name="username"
                    required
                    autoComplete="username"
                    placeholder="输入用户名"
                    defaultValue={demo ? 'admin' : ''}
                    className="w-full h-[46px] !py-2.5 !pl-[38px] !pr-3.5 !mt-0 text-sm"
                  />
                </div>
              </label>

              <label className="block">
                <span className="text-xs font-medium opacity-75">密码</span>
                <div className="relative mt-1.5 group">
                  <Lock className="w-4 h-4 absolute left-[11px] top-1/2 -translate-y-1/2 text-[var(--fg-dim)] pointer-events-none transition-colors duration-150 group-focus-within:text-[var(--accent)]" />
                  <input
                    type="password"
                    name="password"
                    required
                    autoComplete="current-password"
                    placeholder="输入密码"
                    defaultValue={demo ? 'admin123' : ''}
                    className="w-full h-[46px] !py-2.5 !pl-[38px] !pr-3.5 !mt-0 text-sm"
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
      <div
        className="min-h-dvh flex flex-col items-center justify-center gap-3 text-[var(--fg-soft)]"
        role="status"
      >
        <Loader2 className="animate-spin !w-[22px] !h-[22px] text-[var(--lemon)]" />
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
  useEffect(() => {
    if (window.matchMedia('(width < 48rem)').matches) window.scrollTo(0, 0)
  }, [location.pathname])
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
        <header className="md:sticky top-0 z-20 w-full max-w-[1280px] mx-auto px-3 pt-2.5 md:px-5 md:pt-3.5">
          <div className="holo-sheet !py-2 !px-2.5 md:!px-3.5 flex flex-wrap items-center justify-between gap-x-3.5 gap-y-2.5">
            <div className="flex items-center gap-4 min-w-0 flex-wrap">
              <Link
                to="/"
                className="brand-link inline-flex items-center gap-2 text-[var(--fg)] no-underline font-bold text-[14px] tracking-[0.02em] shrink-0"
              >
                {brandLogo}
                <span>Seiyuu∞Bot</span>
              </Link>
              <nav className="hidden md:flex items-center gap-1" aria-label="主导航">
                {links.map(({ path, label }) => (
                  <NavLink
                    key={path}
                    to={path}
                    end={path === '/'}
                    className={({ isActive }) =>
                      'py-1.5 px-3 rounded-[7px] text-[13px] border no-underline gap-1.5 transition-[background-color,border-color,color,transform] duration-200 hover:-translate-y-px active:scale-95 ' +
                      (isActive
                        ? 'bg-[var(--nav-active-bg)] border-[var(--nav-active-border)] text-white font-semibold'
                        : 'text-[var(--fg-soft)] border-transparent bg-transparent hover:bg-[var(--nav-hover-bg)] hover:text-[var(--btn-hover-fg)]')
                    }
                  >
                    {label}
                  </NavLink>
                ))}
              </nav>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="wire-btn font-mono text-[11px] max-md:size-9 max-md:justify-center"
                aria-label="快速查找"
                onClick={palette}
                title="快速查找 (Ctrl+K)"
              >
                <Search className="md:hidden" />
                <span className="hidden md:inline">⌘K</span>
              </button>
              <ThemePill light={light} toggle={toggle} />
              <NavLink
                to="/account"
                className={({ isActive }) =>
                  'hidden md:inline-flex items-center gap-2 leading-[1.2] px-2 py-1 border-l border-[var(--hairline)] rounded-lg text-inherit no-underline cursor-pointer hover:bg-white/15 transition-colors' +
                  (isActive ? ' bg-white/15' : '')
                }
                title="进入个人账号页"
              >
                <span className="w-6 h-6 rounded-full grid place-items-center text-[11px] font-bold bg-[var(--avatar-bg)] border border-[var(--avatar-border)] text-[var(--avatar-fg)] shrink-0">
                  {user.username.slice(0, 1).toUpperCase()}
                </span>
                <span className="flex flex-col items-start leading-tight">
                  <b className="text-xs font-semibold">{user.username}</b>
                  <small className="text-[10px] text-[var(--fg-dim)]">
                    {roleLabels[user.role]}
                  </small>
                </span>
              </NavLink>
              <button
                type="button"
                className="hidden md:flex py-[5px] px-[7px] border-[var(--hairline)] bg-[var(--icon-btn-bg)] hover:bg-[var(--icon-btn-hover)] text-[var(--fg-soft)] hover:text-[var(--btn-hover-fg)]"
                title="退出登录"
                aria-label="退出登录"
                onClick={() => save(api.logout, expire, [])}
              >
                <LogOut />
              </button>
            </div>
          </div>
        </header>
        <main className="flex-1 w-full max-w-[1280px] mx-auto px-3 pt-2.5 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:px-5 md:pt-[18px] md:pb-24">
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
        <nav
          aria-label="主导航"
          className="holo-sheet !fixed z-20 inset-x-3 bottom-[calc(.625rem+env(safe-area-inset-bottom))] grid grid-cols-4 gap-1 !p-1.5 !bg-[var(--menu-bg)] shadow-lg md:hidden"
        >
          {[...pages, { path: '/account', label: '我的', Icon: UserCircle2 }].map(
            ({ path, label, Icon }) => (
              <NavLink
                key={path}
                to={path}
                end
                className="flex-col justify-center gap-0.5 h-12 p-0 text-xs text-[var(--fg-soft)] bg-transparent border-transparent no-underline aria-[current=page]:bg-[var(--nav-active-bg)] aria-[current=page]:border-[var(--nav-active-border)] aria-[current=page]:text-white"
              >
                <Icon className="size-5" />
                {label}
              </NavLink>
            ),
          )}
        </nav>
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
