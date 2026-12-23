import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import {
  BrowserRouter,
  Routes,
  Route,
  NavLink,
  Navigate,
  useNavigate,
  useLocation,
} from 'react-router-dom'
import {
  AudioLines,
  LayoutDashboard,
  Images,
  Mic2,
  Users,
  Sun,
  Moon,
  Search,
  LogOut,
  KeyRound,
} from 'lucide-react'
import { api, demo } from './api'
import type { User } from './api/types'
import { client, save, field, Modal, Toast, notify } from './ui'
import { Dashboard } from './Dashboard'
import { Gallery } from './Gallery'
import { Actors, Accounts } from './Catalog'
import { Uploads } from './Uploads'
import './style.css'
const brand = (
  <strong className="flex items-center gap-2 text-base">
    <AudioLines className="logo" />
    Seiyuu Bot
  </strong>
)
const pages = [
  { path: '/', label: '监控仪表盘', Icon: LayoutDashboard },
  { path: '/images', label: '图库管理', Icon: Images },
  { path: '/actors', label: '声优与别名', Icon: Mic2 },
  { path: '/users', label: '账号管理', Icon: Users },
]
function expire() {
  client.setQueryData(['me'], null)
  client.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' })
}
function Auth() {
  const { data: user, isPending } = useQuery({
    queryKey: ['me'],
    queryFn: api.me,
    staleTime: Infinity,
  })
  const location = useLocation()
  const nav = useNavigate()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    window.addEventListener('expired', expire)
    return () => window.removeEventListener('expired', expire)
  }, [])
  if (isPending) return <div className="p-10">正在连接…</div>
  if (user) return <Shell user={user} />
  if (location.pathname !== '/login')
    return (
      <Navigate
        replace
        to="/login"
        state={{ from: location.pathname + location.search }}
      />
    )
  return (
    <div className="grid min-h-dvh place-items-center p-4">
      <form
        className="panel login"
        onSubmit={async (e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          setBusy(true)
          try {
            const { user } = await api.login(
              field(f, 'username'),
              field(f, 'password'),
            )
            client.setQueryData(['me'], user)
            nav(location.state?.from || '/', { replace: true })
          } catch (e) {
            notify((e as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        {brand}
        <h1 className="mt-5">登录工作台</h1>
        <label>
          用户名
          <input
            name="username"
            required
            autoComplete="username"
            defaultValue={demo ? 'admin' : ''}
          />
        </label>
        <label>
          密码
          <input
            type="password"
            name="password"
            required
            autoComplete="current-password"
            defaultValue={demo ? 'admin123' : ''}
          />
        </label>
        <button disabled={busy} className="primary">
          {demo ? '登录演示环境' : '登录'}
        </button>
        {demo && <small>Mock · 刷新页面后恢复初始数据</small>}
      </form>
    </div>
  )
}
function Shell({ user }: { user: User }) {
  const nav = useNavigate(),
    location = useLocation()
  const [dialog, set] = useState(''),
    [term, search] = useState('')
  const [light, toggle] = useState(localStorage.theme === 'light')
  useEffect(() => {
    document.documentElement.classList.toggle('light', light)
    localStorage.theme = light ? 'light' : 'dark'
  }, [light])
  const admin = user.role === 'admin',
    editor = user.role !== 'contributor'
  const links = pages.slice(0, admin ? 4 : 3)
  const close = () => set('')
  function palette() {
    search('')
    set('commands')
  }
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
  const commands = [
    ...links.map((p) => ({ ...p, run: () => nav(p.path) })),
    { label: '切换主题', Icon: Sun, run: () => toggle(!light) },
    { label: '修改密码', Icon: KeyRound, run: () => set('password') },
  ].filter((c) => c.label.includes(term))
  return (
    <>
      <aside>
        {brand}
        <button className="mt-7 mb-5" onClick={palette}>
          <Search /> 快速查找 <kbd className="ml-auto">Ctrl K</kbd>
        </button>
        <nav>
          {links.map(({ path, label, Icon }) => (
            <NavLink key={path} to={path}>
              <Icon />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto">
          <b>{user.username}</b>
          <small className="block">{user.role}</small>
        </div>
      </aside>
      <main>
        <header className="row">
          <div className="flex items-center gap-2">
            <AudioLines className="md:hidden" />
            {links.find((p) => p.path === location.pathname)?.label}
            {demo && <small className="badge">Mock</small>}
          </div>
          <div className="flex gap-1">
            <button title="命令面板" className="md:hidden" onClick={palette}>
              <Search />
            </button>
            <button title="切换主题" onClick={() => toggle(!light)}>
              {light ? <Moon /> : <Sun />}
            </button>
            <button title="修改密码" onClick={() => set('password')}>
              <KeyRound />
            </button>
            <button title="退出登录" onClick={() => save(api.logout, expire)}>
              <LogOut />
            </button>
          </div>
        </header>
        <Uploads>
          <section className="workspace">
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route
                path="/images"
                element={<Gallery editor={editor} admin={admin} />}
              />
              <Route path="/actors" element={<Actors editor={editor} />} />
              {admin && <Route path="/users" element={<Accounts />} />}
              <Route path="*" element={<Navigate replace to="/" />} />
            </Routes>
          </section>
        </Uploads>
      </main>
      {dialog === 'commands' && (
        <Modal title="命令面板" close={close}>
          <input
            className="w-full mb-3"
            placeholder="查找页面或操作…"
            value={term}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.nativeEvent.isComposing &&
                commands.length
              ) {
                close()
                commands[0].run()
              }
            }}
          />
          {commands.map(({ label, Icon, run }) => (
            <button
              key={label}
              className="w-full mb-1"
              onClick={() => {
                close()
                run()
              }}
            >
              <Icon />
              {label}
            </button>
          ))}
        </Modal>
      )}
      {dialog === 'password' && (
        <Modal title="修改密码" close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              void save(
                () => api.password(field(f, 'old'), field(f, 'new')),
                expire,
              )
            }}
          >
            <input required type="password" name="old" placeholder="当前密码" />
            <input
              type="password"
              name="new"
              placeholder="新密码（8–72 字节）"
              required
            />
            <button className="primary">保存并重新登录</button>
          </form>
        </Modal>
      )}
    </>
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
