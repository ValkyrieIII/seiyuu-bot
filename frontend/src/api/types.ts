export type Role = 'admin' | 'trusted' | 'contributor'
export type User = {
  id: number
  username: string
  nickname: string
  role: Role
  is_active: boolean
}
export type Actor = {
  id: number
  name: string
  description: string
  image_count: number
  is_active: boolean
}
export type Alias = {
  id: number
  alias_name: string
  target_voice_actor_id: number
}
export type Status = 'active' | 'pending' | 'rejected'
export type Photo = {
  id: number
  voice_actor_id: number
  voice_actor_name: string
  url: string
  thumb_url: string
  filename: string
  size_kb: number
  created_at: string
  status: Status
  file_hash: string
}
export type Page = { items: Photo[]; total: number }
export type System = {
  uptime_seconds: number
  runtime: {
    go_version: string
    os: string
    arch: string
    num_cpu: number
    goroutines: number
    alloc_mb: number
  }
  dependencies: { db: boolean; r2: boolean; bot?: boolean }
  host?: {
    mem?: { used_percent: number }
    disk?: { used_percent: number }
    load_avg?: string[]
  }
}
export type Overview = {
  image_total: number
  voice_actor_total: number
  alias_total: number
  pending_image_total: number
  recent_logs: {
    id: number
    command: string
    created_at: string
    status: string
    response_time_ms: number | null
    user_id: number
  }[]
}
export type Metrics = {
  total_requests: number
  success_rate: number
  active_users: number
  active_groups: number
  status_distribution: Record<string, number>
  duration_ms: Record<string, number | null>
  time_series: { bucket: string; total: number; success: number }[]
  top_voice_actors: { id: number; name: string; requests: number }[]
}
export type Signature = {
  storage_key: string
  upload_url: string
  headers: Record<string, string>
  thumb_key?: string
  thumb_upload_url?: string
  thumb_headers?: Record<string, string>
}
export type Envelope<T> =
  { status: 'ok'; data: T } | { status: 'error'; detail: string }
