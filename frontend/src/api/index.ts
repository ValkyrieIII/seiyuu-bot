import { DuplicateImage, storageError, type UploadStage } from '../lib/uploadFeedback'
import type {
  User,
  Actor,
  Alias,
  Page,
  System,
  Overview,
  Metrics,
  Status,
  Signature,
  Envelope,
} from './types'
export const demo = import.meta.env.VITE_USE_MOCK !== 'false'
const errorMessages: Record<string, string> = {
  'invalid credentials': '账号或密码错误',
  duplicate: '记录已存在',
  'not found': '记录不存在',
  'wrong password': '原密码错误',
  'password must be 8-72 bytes': '密码长度需为 8–72 字节',
  'empty update': '没有需要更新的内容',
  'cannot disable or demote the last active admin': '不能停用或降级最后一个启用的管理员',
  'missing object or invalid size': '文件缺失或大小无效',
  'invalid file_hash': '文件哈希无效',
  'unsupported content type': '不支持的图片格式',
  'invalid upload key': '上传凭证无效',
  'operation failed': '操作失败，请稍后重试',
  'internal error': '服务器内部错误，请稍后重试',
  'invalid body': '请求参数格式错误',
  'invalid filter': '筛选条件无效',
  'invalid range': '时间范围无效',
  'empty name': '名称不能为空',
  'empty alias': '别名不能为空',
  'invalid username': '用户名无效',
  'password changed': '密码已修改，请重新登录',
}
function translateError(detail: string) {
  return errorMessages[detail.trim().toLowerCase()] ?? detail
}
async function request<T>(
  path: string,
  method = 'GET',
  body?: object,
): Promise<T> {
  let result: Envelope<T>
  if (demo) {
    result = (await (
      await import('./mock')
    ).mock(path, method, body)) as Envelope<T>
    if (
      result.status === 'error' &&
      (result.detail === '请登录' || result.detail === '账号已停用') &&
      path !== 'auth/login' &&
      typeof window !== 'undefined'
    )
      window.dispatchEvent(new Event('expired'))
  } else {
    const response = await fetch('/admin/api/' + path, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
    if (response.status === 401 && path !== 'auth/login')
      window.dispatchEvent(new Event('expired'))
    const contentType = response.headers.get('content-type') ?? ''
    const text = await response.text()
    if (!contentType.includes('application/json'))
      throw Error(`服务暂时不可用 (${response.status})`)
    try {
      result = JSON.parse(text) as Envelope<T>
    } catch {
      throw Error(`服务暂时不可用 (${response.status})`)
    }
  }
  if (result.status === 'error') {
    if (result.detail === 'duplicate' && (path === 'images/presign' || path === 'images/confirm'))
      throw new DuplicateImage()
    throw Error(translateError(result.detail))
  }
  return result.data
}

async function putImage(url: string, headers: HeadersInit | undefined, body: Blob, signal: AbortSignal) {
  signal.throwIfAborted()
  if (demo) return (await import('./mock')).put(url, body)
  const response = await fetch(url, { method: 'PUT', headers, body, signal })
  if (!response.ok) throw storageError(response.status)
}

export const api = {
  me: () => request<User>('auth/me'),
  login: (username: string, password: string) =>
    request<{ user: User }>('auth/login', 'POST', { username, password }),
  logout: () => request<boolean>('auth/logout', 'POST'),
  password: (old_password: string, new_password: string) =>
    request<boolean>('auth/change-password', 'POST', {
      old_password,
      new_password,
    }),
  users: () => request<User[]>('users'),
  createUser: (
    body: Pick<User, 'username' | 'role'> & {
      password: string
      nickname?: string
    },
  ) => request<User>('users', 'POST', body),
  user: (
    id: number,
    body: Partial<Pick<User, 'role' | 'is_active'>> & { password?: string },
  ) => request<User>('users/' + id, 'PATCH', body),
  actors: () => request<Actor[]>('voice-actors'),
  actor: (
    name: string,
    description: string,
    actor?: Actor,
    is_active = true,
  ) =>
    actor
      ? request<Actor>('voice-actors/' + actor.id, 'PATCH', {
          description,
          is_active,
        })
      : request<Actor>('voice-actors', 'POST', { name, description }),
  aliases: () => request<Alias[]>('aliases'),
  alias: (target_voice_actor_id: number, alias_name: string) =>
    request<Alias>('aliases', 'POST', { target_voice_actor_id, alias_name }),
  removeAlias: (id: number) => request<boolean>('aliases/' + id, 'DELETE'),
  images: (params: URLSearchParams) => request<Page>('images?' + params),
  review: (id: number, status: Status | 'delete') =>
    status === 'delete'
      ? request('images/' + id, 'DELETE')
      : request('images/' + id, 'PATCH', { status }),
  system: () => request<System>('system'),
  overview: () => request<Overview>('overview'),
  metrics: (range: string) => request<Metrics>('metrics?range=' + range),
  async upload(
    voice_actor_id: number,
    blob: Blob,
    file_hash: string,
    progress: (n: number, stage: UploadStage) => void,
    signal: AbortSignal,
    thumb?: Blob,
  ) {
    const meta = { voice_actor_id, file_hash }
    signal.throwIfAborted()
    progress(25, 'presign')
    const signed = await request<Signature>('images/presign', 'POST', {
      ...meta,
      size_bytes: blob.size,
      content_type: blob.type,
      ...(thumb ? { thumb_size_bytes: thumb.size, with_thumb: true } : {}),
    })
    const hasThumb = Boolean(thumb && signed.thumb_upload_url && signed.thumb_key)
    progress(40, 'original')
    let thumb_key: string | undefined
    if (hasThumb && thumb && signed.thumb_upload_url && signed.thumb_key) {
      thumb_key = signed.thumb_key
      let done = 0
      let failed = false
      const runPut = (
        stage: 'original' | 'thumbnail',
        url: string,
        headers: HeadersInit | undefined,
        body: Blob,
      ) =>
        putImage(url, headers, body, signal).then(
          () => {
            if (!failed && ++done === 1) {
              progress(65, stage === 'original' ? 'thumbnail' : 'original')
            }
          },
          (err) => {
            if (!failed) {
              failed = true
              progress(stage === 'original' ? 40 : 65, stage)
            }
            throw err
          },
        )
      await Promise.all([
        runPut('original', signed.upload_url, signed.headers, blob),
        runPut('thumbnail', signed.thumb_upload_url, signed.thumb_headers, thumb),
      ])
    } else {
      await putImage(signed.upload_url, signed.headers, blob, signal)
    }
    progress(85, 'confirm')
    signal.throwIfAborted()
    await request('images/confirm', 'POST', {
      ...meta,
      storage_key: signed.storage_key,
      ...(thumb_key ? { thumb_key } : {}),
    })
  },
}
