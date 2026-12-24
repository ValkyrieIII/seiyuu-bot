import type {
  User,
  Actor,
  Photo,
  Alias,
  Envelope,
  Status,
  Metrics,
} from './types'
let sequence = 100
let current: User | undefined
const users: User[] = ['admin', 'trusted', 'contributor'].map(
  (username, i) => ({
    id: i + 1,
    username,
    role: username as User['role'],
    nickname: ['管理者', '审校员', '投稿人'][i],
    is_active: true,
  }),
)
const passwords = new Map(users.map((u) => [u.id, 'admin123']))
const actors: Actor[] = [
  '花澤香菜',
  '早見沙織',
  '水瀬いのり',
  '悠木碧',
  '上坂すみれ',
  '高橋李依',
  '雨宮天',
  '佐倉綾音',
].map((name, i) => ({
  id: i + 1,
  name,
  description: '',
  image_count: 0,
  is_active: true,
}))
const aliases: Alias[] = [
  '香菜',
  '早见',
  '水濑',
  '凹酱',
  '政委',
  '李依',
  '天酱',
  '佐仓',
].map((alias_name, i) => ({
  id: i + 1,
  alias_name,
  target_voice_actor_id: i + 1,
}))
const ago = (ms: number) => new Date(Date.now() - ms).toISOString()
function artwork(i: number) {
  const [w, h] = [
    [360, 480],
    [640, 360],
    [420, 420],
    [360, 640],
    [480, 360],
  ][i % 5]
  const hue = (215 + i * 39) % 360
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="a" x2=".6" y2="1"><stop stop-color="hsl(${hue},48%,42%)"/><stop offset="1" stop-color="hsl(${hue + 54},85%,84%)"/></linearGradient></defs><rect width="400" height="400" fill="url(#a)"/><circle cx="${120 + ((i * 73) % 165)}" cy="160" r="${48 + (i % 4) * 14}" fill="#fff5da" opacity=".85"/>${[0, 1, 2].map((j) => `<path d="M0 ${160 + j * 40} Q ${(i * 31) % 400} ${360 - j * 95} 400 ${130 + j * 78} V400 H0Z" fill="hsl(${hue},40%,${38 - j * 12}%)" opacity=".8"/>`).join('')}</svg>`
  return 'data:image/svg+xml,' + encodeURIComponent(svg)
}
const photos: Photo[] = Array.from({ length: 56 }, (_, i) => {
  const a = actors[i % 8],
    url = artwork(i)
  return {
    id: 56 - i,
    voice_actor_id: a.id,
    voice_actor_name: a.name,
    filename: 'collection-' + i + '.webp',
    url,
    thumb_url: url,
    size_kb: 180 + i * 9,
    created_at: ago(i * 3600000),
    file_hash: '',
    status: i % 7 === 2 ? 'pending' : i % 11 === 4 ? 'rejected' : 'active',
  }
})
function metrics(range: string): Metrics {
  const days = range === '24h' ? 1 : range === '7d' ? 7 : 30
  const step = days === 1 ? 3600000 : 86400000
  const time_series = Array.from({ length: days === 1 ? 24 : days }, (_, i) => {
    const total =
      (86 +
        Math.round(30 * Math.sin(i * 1.5) + 21 * Math.cos(i * 3.3) + i * 2)) *
      (days === 1 ? 1 : 24)
    return {
      bucket: ago(((days === 1 ? 24 : days) - 1 - i) * step).slice(0, 19),
      total,
      success: Math.floor(total * 0.942),
    }
  })
  const total_requests = time_series.reduce((s, t) => s + t.total, 0),
    success = time_series.reduce((s, t) => s + t.success, 0)
  const error = days * 19,
    cooldown = days * 54
  return {
    time_series,
    total_requests,
    success_rate: Math.round((success / total_requests) * 10000) / 100,
    active_users: 340 + days * 35,
    active_groups: 41 + days,
    status_distribution: {
      success,
      cooldown,
      notfound: total_requests - success - error - cooldown,
      error,
    },
    duration_ms: { p50: 40 + days, p95: 132 + days, p99: 250 + days },
    top_voice_actors: actors
      .slice(0, 5)
      .map(({ id, name }) => ({ id, name, requests: (612 - id * 98) * days })),
  }
}
const objects = new Map<string, Blob>()
export async function put(key: string, blob: Blob) {
  await new Promise((resolve) => setTimeout(resolve, 550))
  objects.set(key, blob)
}
function requireValue<T>(value: T | undefined, message = '记录不存在'): T {
  if (value === undefined) throw Error(message)
  return value
}
function check(ok: unknown, message = '无操作权限') {
  if (!ok) throw Error(message)
}
function validate(password: string) {
  const n = new TextEncoder().encode(password).length
  check(n >= 8 && n <= 72, '密码长度需为 8–72 字节')
}
type Body = Partial<User & Actor & Alias & Photo> & {
  password?: string
  old_password?: string
  new_password?: string
  storage_key?: string
  with_thumb?: boolean
  thumb_size_bytes?: number
  thumb_key?: string
}
function dispatch(path: string, method: string, b: Body) {
  const url = new URL(path, 'https://mock.invalid/')
  const route = url.pathname.slice(1),
    q = url.searchParams
  const [resource, key] = route.split('/'),
    id = Number(key)
  if (route === 'auth/login') {
    const user = users.find(
      (u) =>
        u.username === b.username &&
        u.is_active &&
        passwords.get(u.id) === b.password,
    )
    current = requireValue(user, '账号或密码错误')
    return { user: current, token: 'mock' }
  }
  if (route === 'auth/logout') {
    current = undefined
    return true
  }
  const me = requireValue(current, '请登录')
  check(me.is_active)
  if (route === 'auth/me') return me
  if (route === 'auth/change-password') {
    check(passwords.get(me.id) === b.old_password, '原密码错误')
    validate(b.new_password!)
    passwords.set(me.id, b.new_password!)
    current = undefined
    return true
  }
  if (resource === 'users') {
    check(me.role === 'admin')
    if (method === 'GET') return users
    if (b.password !== undefined) validate(b.password)
    if (method === 'POST') {
      const username = b.username!.trim()
      check(
        username && !users.some((u) => u.username === username),
        '用户名无效或已存在',
      )
      users.push({
        id: ++sequence,
        username,
        nickname: b.nickname?.trim() ?? '',
        role: b.role ?? 'contributor',
        is_active: true,
      })
    }
    const user = requireValue(users.find((u) => u.id === (id || sequence)))
    const next = {
      ...user,
      role: b.role ?? user.role,
      is_active: b.is_active ?? user.is_active,
    }
    check(
      users.some((u) => {
        const item = u === user ? next : u
        return item.role === 'admin' && item.is_active
      }),
      '必须保留一个启用的管理员',
    )
    if (b.password) passwords.set(user.id, b.password)
    Object.assign(user, next)
    if (user.id === me.id && !user.is_active) {
      current = undefined
      if (typeof window !== 'undefined')
        window.dispatchEvent(new Event('expired'))
    }
    return user
  }
  if (route === 'system') {
    const t = Math.floor(Date.now() / 1000)
    const mem = Math.max(42, Math.min(82, Math.round(62 + Math.sin(t / 7) * 5 + (Math.random() - 0.5) * 3)))
    const disk = 38
    const cpuRatio = Math.max(0.18, Math.min(3.4, 0.84 + Math.cos(t / 5) * 0.42 + (Math.random() - 0.5) * 0.28))
    const goroutines = Math.max(32, Math.round(48 + Math.sin(t / 4) * 6 + (Math.random() - 0.5) * 4))
    const allocMb = Math.round((32 + Math.sin(t / 6) * 4 + (Math.random() - 0.5) * 2) * 10) / 10
    return {
      uptime_seconds: 389025 + (t % 86400),
      runtime: {
        go_version: 'go1.25',
        os: 'linux',
        arch: 'amd64',
        num_cpu: 4,
        goroutines,
        alloc_mb: allocMb,
      },
      dependencies: { db: true, r2: true, bot: true },
      host: {
        mem: { used_percent: mem },
        disk: { used_percent: disk },
        load_avg: [cpuRatio.toFixed(2)],
      },
    }
  }
  if (route === 'metrics') return metrics(q.get('range')!)
  if (route === 'overview')
    return {
      image_total: photos.length,
      pending_image_total: photos.filter((p) => p.status === 'pending').length,
      voice_actor_total: actors.length,
      alias_total: aliases.length,
      recent_logs: actors
        .slice(0, 8)
        .map((a, i) => ({
          id: i,
          user_id: 318230 + i * 153,
          created_at: ago(i * 84000),
          command: '/seiyuu ' + a.name,
          status: i === 3 ? 'cooldown' : 'success',
          response_time_ms: 45 + i * 11,
        })),
    }
  if (method === 'GET') {
    if (resource === 'voice-actors')
      return actors.map((a) => ({
        ...a,
        image_count: photos.filter(
          (p) => p.voice_actor_id === a.id && p.status === 'active',
        ).length,
      }))
    if (resource === 'aliases') return aliases
    if (resource === 'images') {
      const actorIds = q.getAll('voice_actor_id').map(Number)
      if (actorIds.some((id) => !Number.isSafeInteger(id) || id <= 0))
        throw new Error('invalid filter')
      const filtered = photos.filter(
        (p) =>
          (!q.has('status') || p.status === q.get('status')) &&
          (!actorIds.length || actorIds.includes(p.voice_actor_id)),
      )
      const size = Number(q.get('page_size')) || 30,
        start = ((Number(q.get('page')) || 1) - 1) * size
      return {
        total: filtered.length,
        items: filtered.slice(start, start + size),
      }
    }
  }
  if (route === 'images/presign' || route === 'images/confirm') {
    const actor = requireValue(actors.find((a) => a.id === b.voice_actor_id))
    check(!photos.some((p) => p.file_hash === b.file_hash), 'duplicate')
    const prefix = me.id + '-' + actor.id + '-'
    if (key === 'presign') {
      const storage_key = prefix + ++sequence + '.webp'
      if (b.with_thumb) {
        const thumb_key = prefix + ++sequence + '-thumb.webp'
        return {
          storage_key,
          upload_url: storage_key,
          headers: {},
          thumb_key,
          thumb_upload_url: thumb_key,
          thumb_headers: {},
        }
      }
      return { storage_key, upload_url: storage_key, headers: {} }
    }
    const filename = b.storage_key!
    check(filename.startsWith(prefix))
    const blob = requireValue(objects.get(filename))
    objects.delete(filename)
    const src = URL.createObjectURL(blob)
    let thumb_url = src
    if (b.thumb_key) {
      check(b.thumb_key.startsWith(prefix))
      const thumbBlob = requireValue(objects.get(b.thumb_key))
      objects.delete(b.thumb_key)
      thumb_url = URL.createObjectURL(thumbBlob)
    }
    photos.unshift({
      id: ++sequence,
      voice_actor_id: actor.id,
      voice_actor_name: actor.name,
      url: src,
      thumb_url,
      filename,
      size_kb: Math.ceil(blob.size / 1024),
      created_at: ago(0),
      file_hash: b.file_hash!,
      status: me.role === 'contributor' ? 'pending' : 'active',
    })
    return photos[0]
  }
  check(me.role !== 'contributor')
  if (resource === 'voice-actors') {
    if (method === 'PATCH')
      return Object.assign(requireValue(actors.find((a) => a.id === id)), b)
    const name = b.name!.trim()
    check(name && !actors.some((a) => a.name === name), '名称无效或已存在')
    actors.push({
      id: ++sequence,
      name,
      description: b.description ?? '',
      image_count: 0,
      is_active: true,
    })
    return actors.at(-1)
  }
  if (resource === 'aliases') {
    if (method === 'DELETE') {
      const index = aliases.findIndex((a) => a.id === id)
      check(index >= 0)
      aliases.splice(index, 1)
      return true
    }
    const alias_name = b.alias_name!.trim()
    check(
      alias_name &&
        !aliases.some(
          (a) => a.alias_name.toLowerCase() === alias_name.toLowerCase(),
        ),
      '别名无效或已存在',
    )
    aliases.push({
      id: ++sequence,
      alias_name,
      target_voice_actor_id: b.target_voice_actor_id!,
    })
    return aliases.at(-1)
  }
  if (resource === 'images') {
    const photo = requireValue(photos.find((p) => p.id === id))
    if (method === 'DELETE') {
      check(me.role === 'admin')
      photos.splice(photos.indexOf(photo), 1)
      if (photo.url.startsWith('blob:')) URL.revokeObjectURL(photo.url)
    } else photo.status = b.status as Status
    return photo
  }
  throw Error('未知接口')
}
export async function mock(
  path: string,
  method = 'GET',
  body: object = {},
): Promise<Envelope<unknown>> {
  try {
    return { status: 'ok', data: structuredClone(dispatch(path, method, body)) }
  } catch (e) {
    return { status: 'error', detail: (e as Error).message }
  }
}
