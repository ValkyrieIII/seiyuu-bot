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
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: JSON.stringify(body),
    })
    if (response.status === 401 && path !== 'auth/login')
      window.dispatchEvent(new Event('expired'))
    result = await response.json()
  }
  if (result.status === 'error') throw Error(result.detail)
  return result.data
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
  createUser: (body: Pick<User, 'username' | 'role'> & { password: string }) =>
    request<User>('users', 'POST', body),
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
    progress: (n: number) => void,
    signal: AbortSignal,
  ) {
    const meta = { voice_actor_id, file_hash }
    signal.throwIfAborted()
    const signed = await request<Signature>('images/presign', 'POST', {
      ...meta,
      size_bytes: blob.size,
      content_type: blob.type,
    })
    progress(40)
    if (demo) await (await import('./mock')).put(signed.upload_url, blob)
    else if (
      !(
        await fetch(signed.upload_url, {
          method: 'PUT',
          headers: signed.headers,
          body: blob,
          signal,
        })
      ).ok
    )
      throw Error('对象上传失败')
    progress(85)
    signal.throwIfAborted()
    await request('images/confirm', 'POST', {
      ...meta,
      storage_key: signed.storage_key,
    })
  },
}
