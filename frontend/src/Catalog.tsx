import { useContext, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Plus, X, Pencil, Upload, LogOut, KeyRound, Check, Image as ImageIcon } from 'lucide-react'
import { defaultBgPrefs, loadBgPrefs, saveBgPrefs, type BgPrefs } from './lib/bgPrefs'
import { api } from './api'
import type { Actor, User, Role } from './api/types'
import { UploadContext } from './Uploads'
import {
  Modal,
  useCatalog,
  field,
  save,
  roleLabels,
  Segmented,
  Select,
  Skeleton,
  Switch,
} from './ui'

const catalogKeys = ['actors', 'aliases', 'overview']
const userKeys = ['users']

const memberGradients = [
  'linear-gradient(135deg, #FFE4EC 0%, #FFBBCC 100%)',
  'linear-gradient(135deg, #FFD0DC 0%, #EE5577 100%)',
  'linear-gradient(135deg, #FFF7B2 0%, #FFEE55 100%)',
  'linear-gradient(135deg, #CFE2FF 0%, #4477CC 100%)',
  'linear-gradient(135deg, #E7DCFA 0%, #9977CC 100%)',
  'linear-gradient(135deg, #D3F7EA 0%, #34D399 100%)',
]

function actorAvatarGradient(id: number) {
  return memberGradients[Math.abs(id) % memberGradients.length]
}

type ActorView = 'cards' | 'table'
const actorViewOptions: { value: ActorView; label: string }[] = [
  { value: 'cards', label: '卡片' },
  { value: 'table', label: '表格' },
]

function readInitialActorView(): ActorView {
  try {
    return localStorage.getItem('actorView') === 'table' ? 'table' : 'cards'
  } catch {
    return 'cards'
  }
}

export function Actors({ editor }: { editor: boolean }) {
  const { aliases, search, isLoading, isError } = useCatalog()
  const { openUpload } = useContext(UploadContext)
  const [term, setTerm] = useState('')
  const [view, setViewState] = useState<ActorView>(readInitialActorView)
  const [edit, open] = useState<Actor | 'new'>()
  const lastEditRef = useRef<Actor | 'new'>('new')
  if (edit !== undefined) lastEditRef.current = edit
  const shownEdit = edit ?? lastEditRef.current
  const [active, setActive] = useState(true)
  const [addingAlias, setAddingAlias] = useState<Record<number, boolean>>({})
  const addingRef = useRef<Set<number>>(new Set())

  const setView = (next: ActorView) => {
    setViewState(next)
    try {
      localStorage.setItem('actorView', next)
    } catch {
      // ignore storage errors
    }
  }

  const actor = shownEdit === 'new' ? undefined : shownEdit
  const openEdit = (target: Actor | 'new') => {
    setActive(target === 'new' ? true : target.is_active)
    open(target)
  }
  const close = () => open(undefined)
  const items = search(term)
  const cols = editor ? 5 : 4

  const submitBatchAliases = (
    a: Actor,
    el: HTMLInputElement,
    existing: { id: number; alias_name: string }[],
  ) => {
    if (addingRef.current.has(a.id)) return
    const existingSet = new Set(existing.map((x) => x.alias_name.toLowerCase()))
    const names = Array.from(
      new Set(
        el.value
          .split(/[,，、\n]+/)
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ).filter((n) => !existingSet.has(n.toLowerCase()))
    if (names.length === 0) {
      el.value = ''
      return
    }
    addingRef.current.add(a.id)
    setAddingAlias((prev) => ({ ...prev, [a.id]: true }))
    void save(
      async () => {
        for (const name of names) {
          await api.alias(a.id, name)
        }
      },
      () => {
        el.value = ''
      },
      catalogKeys,
    ).finally(() => {
      addingRef.current.delete(a.id)
      setAddingAlias((prev) => ({ ...prev, [a.id]: false }))
    })
  }

  const removeLastAlias = (
    a: Actor,
    existing: { id: number; alias_name: string }[],
  ) => {
    if (existing.length === 0 || addingRef.current.has(a.id)) return
    const last = existing[existing.length - 1]
    addingRef.current.add(a.id)
    setAddingAlias((prev) => ({ ...prev, [a.id]: true }))
    void save(() => api.removeAlias(last.id), undefined, catalogKeys).finally(
      () => {
        addingRef.current.delete(a.id)
        setAddingAlias((prev) => ({ ...prev, [a.id]: false }))
      },
    )
  }

  const toggleActorActive = (a: Actor, next: boolean) => {
    void save(
      () => api.actor(a.name, a.description, a, next),
      undefined,
      catalogKeys,
    )
  }

  return (
    <div className="space-y-4">
      <div className="holo-sheet p-2.5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 md:px-4 md:py-3 md:flex md:flex-wrap md:justify-between md:gap-3">
        <div className="contents max-md:[&>[role=tablist]]:col-span-full md:flex md:items-center md:gap-2.5 md:flex-wrap">
          <input
            placeholder="搜索声优或别名…"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            className={`w-full h-9 md:h-auto md:w-52 text-xs ${editor ? "" : "col-span-full"}`}
          />
          <Segmented<ActorView>
            value={view}
            onChange={setView}
            options={actorViewOptions}
            ariaLabel="声优视图切换"
          />
        </div>
        {editor && (
          <button className="wire-btn-red col-start-2 row-start-1 max-md:h-9 inline-flex items-center gap-1.5" onClick={() => openEdit('new')}>
            <Plus className="w-3.5 h-3.5" />
            添加声优
          </button>
        )}
      </div>

      <div key={view} className="page-enter">
        {view === 'cards' ? (
          isLoading ? (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="holo-sheet p-4 space-y-3">
                  <div className="flex items-center gap-3">
                    <Skeleton className="w-10 h-10 rounded-full shrink-0" />
                    <div className="flex-1 space-y-1.5">
                      <Skeleton className="h-4 w-28" />
                      <Skeleton className="h-3 w-16" />
                    </div>
                    <Skeleton className="h-5 w-9 rounded-full" />
                  </div>
                  <div className="flex gap-1.5">
                    <Skeleton className="h-5 w-14 rounded-md" />
                    <Skeleton className="h-5 w-16 rounded-md" />
                  </div>
                  <div className="flex justify-between pt-2">
                    <Skeleton className="h-7 w-20 rounded-md" />
                    <Skeleton className="h-7 w-20 rounded-md" />
                  </div>
                </div>
              ))}
            </div>
          ) : isError ? (
            <div className="holo-sheet text-[var(--fg-dim)] text-center text-[13px] grid place-items-center py-14">
              加载失败
            </div>
          ) : items.length === 0 ? (
            <div className="holo-sheet text-[var(--fg-dim)] text-center text-[13px] grid place-items-center py-14">
              暂无声优
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {items.map((a, idx) => {
                const actorAliases = aliases.filter(
                  (x) => x.target_voice_actor_id === a.id,
                )
                return (
                  <div
                    key={a.id}
                    className="holo-sheet p-3 md:p-4 flex flex-col justify-between gap-2.5 md:gap-3.5 tile-enter"
                    style={{ animationDelay: `${Math.min(idx, 12) * 24}ms` }}
                  >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="w-10 h-10 rounded-full shrink-0 grid place-items-center text-sm font-bold text-[#1f1f24] border border-white/60"
                          style={{ background: actorAvatarGradient(a.id) }}
                        >
                          {a.name.slice(0, 1)}
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-sm truncate">
                            {a.name}
                          </div>
                          <div className="font-mono text-[11px] opacity-65">
                            {a.image_count} 张图片
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {editor ? (
                          <Switch
                            checked={a.is_active}
                            onChange={(next) => toggleActorActive(a, next)}
                          />
                        ) : (
                          <span className="inline-flex items-center gap-[5px] py-0.5 px-[9px] rounded-full text-[11px] font-semibold leading-[1.4] border border-[var(--hairline)] bg-white/10 text-[var(--fg)]">
                            <i className={a.is_active ? 'bg-[var(--ok)]' : ''} />
                            {a.is_active ? '启用' : '停用'}
                          </span>
                        )}
                      </div>
                    </div>

                    {a.description && (
                      <div className="text-xs opacity-70 line-clamp-2 break-words">
                        {a.description}
                      </div>
                    )}

                    <div className="flex gap-1.5 flex-wrap items-center">
                      {actorAliases.map((x) => (
                        <span
                          className="inline-flex items-center gap-[5px] bg-white/10 border border-[var(--hairline)] py-0.5 px-2 rounded-[6px] text-[var(--fg)] text-xs chip-enter"
                          key={x.id}
                        >
                          {x.alias_name}
                          {editor && (
                            <button
                              type="button"
                              className="!bg-transparent !p-0 !border-0"
                              title="删除别名"
                              onClick={() =>
                                save(
                                  () => api.removeAlias(x.id),
                                  undefined,
                                  catalogKeys,
                                )
                              }
                            >
                              <X />
                            </button>
                          )}
                        </span>
                      ))}
                      {editor && (
                        <input
                          className="w-32 bg-white/6 border-dashed border-[var(--hairline)] !py-1 !px-[9px] text-xs"
                          placeholder="+ 别名（逗号批量）"
                          maxLength={255}
                          disabled={!!addingAlias[a.id]}
                          onKeyDown={(e) => {
                            if (e.nativeEvent.isComposing) return
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              submitBatchAliases(a, e.currentTarget, actorAliases)
                            } else if (
                              e.key === 'Backspace' &&
                              e.currentTarget.value === ''
                            ) {
                              e.preventDefault()
                              removeLastAlias(a, actorAliases)
                            }
                          }}
                        />
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-white/15">
                    <div className="flex items-center gap-1.5">
                      <Link
                        to={`/images?actor=${a.id}`}
                        className="wire-btn inline-flex items-center gap-1 no-underline"
                      >
                        进图库 →
                      </Link>
                      {editor && (
                        <button
                          type="button"
                          className="wire-btn inline-flex items-center gap-1"
                          onClick={() => openUpload(a.id)}
                        >
                          <Upload className="w-3 h-3" />
                          直接传图
                        </button>
                      )}
                    </div>
                    {editor && (
                      <button
                        type="button"
                        className="wire-btn p-1.5"
                        title="编辑声优"
                        onClick={() => openEdit(a)}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )
      ) : (
        <div className="holo-sheet overflow-auto !p-[5px]">
          <table>
            <thead>
              <tr>
                <th>声优</th>
                <th>别名（回车支持逗号批量）</th>
                <th>图片</th>
                <th>启用</th>
                {editor && <th>操作</th>}
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx}>
                    <td>
                      <Skeleton className="h-4 w-24 mb-2" />
                      <Skeleton className="h-3 w-40" />
                    </td>
                    <td>
                      <div className="flex gap-2">
                        <Skeleton className="h-6 w-16 rounded-md" />
                        <Skeleton className="h-6 w-20 rounded-md" />
                      </div>
                    </td>
                    <td>
                      <Skeleton className="h-4 w-12" />
                    </td>
                    <td>
                      <Skeleton className="h-6 w-14 rounded-full" />
                    </td>
                    {editor && (
                      <td>
                        <Skeleton className="h-8 w-24 rounded-md" />
                      </td>
                    )}
                  </tr>
                ))
              ) : isError ? (
                <tr>
                  <td
                    colSpan={cols}
                    className="text-[var(--fg-dim)] text-center text-[13px] !py-7 !px-[15px]"
                  >
                    加载失败
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td
                    colSpan={cols}
                    className="text-[var(--fg-dim)] text-center text-[13px] !py-7 !px-[15px]"
                  >
                    暂无声优
                  </td>
                </tr>
              ) : (
                items.map((a) => {
                  const actorAliases = aliases.filter(
                    (x) => x.target_voice_actor_id === a.id,
                  )
                  return (
                    <tr key={a.id}>
                      <td>
                        <div className="flex items-center gap-2.5">
                          <div
                            className="w-7 h-7 rounded-full shrink-0 grid place-items-center text-xs font-bold text-[#1f1f24] border border-white/50"
                            style={{ background: actorAvatarGradient(a.id) }}
                          >
                            {a.name.slice(0, 1)}
                          </div>
                          <div>
                            <b>{a.name}</b>
                            {a.description && (
                              <small className="block max-w-52 whitespace-normal break-all">
                                {a.description}
                              </small>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="flex gap-1.5 flex-wrap items-center">
                          {actorAliases.map((x) => (
                            <span
                              className="inline-flex items-center gap-[5px] bg-white/10 border border-[var(--hairline)] py-0.5 px-2 rounded-[6px] text-[var(--fg)] text-xs chip-enter"
                              key={x.id}
                            >
                              {x.alias_name}
                              {editor && (
                                <button
                                  type="button"
                                  className="!bg-transparent !p-0 !border-0"
                                  title="删除别名"
                                  onClick={() =>
                                    save(
                                      () => api.removeAlias(x.id),
                                      undefined,
                                      catalogKeys,
                                    )
                                  }
                                >
                                  <X />
                                </button>
                              )}
                            </span>
                          ))}
                          {editor && (
                            <input
                              className="w-36 bg-white/6 border-dashed border-[var(--hairline)] !py-1 !px-[9px] text-xs"
                              placeholder="+ 别名（逗号批量）"
                              maxLength={255}
                              disabled={!!addingAlias[a.id]}
                              onKeyDown={(e) => {
                                if (e.nativeEvent.isComposing) return
                                if (e.key === 'Enter') {
                                  e.preventDefault()
                                  submitBatchAliases(
                                    a,
                                    e.currentTarget,
                                    actorAliases,
                                  )
                                } else if (
                                  e.key === 'Backspace' &&
                                  e.currentTarget.value === ''
                                ) {
                                  e.preventDefault()
                                  removeLastAlias(a, actorAliases)
                                }
                              }}
                            />
                          )}
                        </div>
                      </td>
                      <td>
                        <Link to={`/images?actor=${a.id}`}>
                          {a.image_count} 张 →
                        </Link>
                      </td>
                      <td>
                        {editor ? (
                          <Switch
                            checked={a.is_active}
                            onChange={(next) => toggleActorActive(a, next)}
                          />
                        ) : (
                          <span className="inline-flex items-center gap-[5px] py-0.5 px-[9px] rounded-full text-[11px] font-semibold leading-[1.4] border border-[var(--hairline)] bg-white/10 text-[var(--fg)]">
                            <i className={a.is_active ? 'bg-[var(--ok)]' : ''} />
                            {a.is_active ? '启用' : '停用'}
                          </span>
                        )}
                      </td>
                      {editor && (
                        <td>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              className="wire-btn inline-flex items-center gap-1"
                              onClick={() => openUpload(a.id)}
                            >
                              <Upload className="w-3 h-3" />
                              直接传图
                            </button>
                            <button
                              type="button"
                              className="wire-btn p-1.5"
                              title="编辑声优"
                              onClick={() => openEdit(a)}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      </div>

      <Modal
        open={Boolean(edit)}
        title={actor ? '编辑声优' : '添加声优'}
        close={close}
      >
        <form
          key={actor ? `actor-${actor.id}` : 'actor-new'}
          onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            void save(
              () =>
                api.actor(
                  field(f, 'name'),
                  field(f, 'description'),
                  actor,
                  active,
                ),
              close,
              catalogKeys,
            )
          }}
        >
          <label>
            姓名
            <input
              name="name"
              required
              maxLength={255}
              disabled={!!actor}
              defaultValue={actor?.name}
            />
          </label>
          <label>
            简介
            <input
              name="description"
              maxLength={2000}
              defaultValue={actor?.description}
            />
          </label>
          {actor && (
            <div className="flex items-center justify-between">
              <small>声优状态</small>
              <Switch
                checked={active}
                onChange={setActive}
                label={active ? '启用中' : '已停用'}
              />
            </div>
          )}
          <button className="wire-btn-red py-2">保存</button>
        </form>
      </Modal>
    </div>
  )
}

const roleHints: Record<Role, string> = {
  contributor: '只读与上传',
  trusted: '管理图库与声优',
  admin: '全部权限',
}
const roleOptions: { value: Role; label: string; hint: string }[] = (
  ['trusted', 'admin', 'contributor'] as Role[]
).map((r) => ({
  value: r,
  label: roleLabels[r],
  hint: roleHints[r],
}))

function userCapabilities(role: Role): string[] {
  if (role === 'admin') {
    return ['浏览监控与图库', '上传与管理声优别名', '删除图片与管理成员']
  }
  if (role === 'trusted') {
    return ['浏览监控与图库', '上传与管理声优别名']
  }
  return ['浏览监控与图库', '上传图片']
}

export function AccountPage({
  user,
  onLogout,
}: {
  user: User
  onLogout: () => void
}) {
  const admin = user.role === 'admin'
  const [bgPrefs, setBgPrefs] = useState<BgPrefs>(loadBgPrefs)
  const updateBg = (patch: Partial<BgPrefs>) => {
    setBgPrefs((prev) => {
      const next = { ...prev, ...patch }
      saveBgPrefs(next)
      return next
    })
  }
  return (
    <div className="space-y-5">
      {/* Personal Account Card */}
      <div className="grid lg:grid-cols-[1.1fr_1fr] gap-3 md:gap-4">
        <div className="holo-sheet p-3.5 md:p-5 flex flex-col justify-between gap-5">
          <div className="flex items-center gap-4">
            <div
              className="w-14 h-14 rounded-2xl shrink-0 grid place-items-center text-xl font-bold text-[#1f1f24] border border-white/60"
              style={{ background: actorAvatarGradient(user.id) }}
            >
              {user.username.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg font-bold truncate">{user.username}</h1>
                <span className="inline-flex items-center gap-[5px] py-0.5 px-[9px] rounded-full text-[11px] font-semibold leading-[1.4] border border-[var(--hairline)] bg-white/10 text-[var(--fg)]">
                  <i className="bg-[var(--ok)]" />
                  {roleLabels[user.role]}
                </span>
              </div>
              {user.nickname && (
                <small className="block mt-0.5">{user.nickname}</small>
              )}
            </div>
          </div>

          <div
            className="pt-4 space-y-2"
            style={{ borderTop: '1px solid var(--hairline, var(--line))' }}
          >
            <div className="text-xs opacity-65 mb-2">当前权限</div>
            {userCapabilities(user.role).map((cap) => (
              <div key={cap} className="flex items-center gap-2 text-xs">
                <Check className="w-3.5 h-3.5 shrink-0 text-emerald-300" />
                <span>{cap}</span>
              </div>
            ))}
          </div>

          <div className="pt-1">
            <button
              type="button"
              className="wire-btn inline-flex items-center gap-1.5"
              onClick={() => save(api.logout, onLogout, [])}
            >
              <LogOut className="w-3.5 h-3.5" />
              退出登录
            </button>
          </div>
        </div>

        <div className="holo-sheet p-3.5 md:p-5 flex flex-col justify-between gap-4">
          <div>
            <div
              className="flex items-center gap-2 pb-3 mb-4 text-sm font-semibold"
              style={{ borderBottom: '1px solid var(--hairline, var(--line))' }}
            >
              <KeyRound className="w-4 h-4 opacity-80" />
              修改密码
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const f = new FormData(e.currentTarget)
                void save(
                  () => api.password(field(f, 'old'), field(f, 'new')),
                  onLogout,
                  [],
                )
              }}
            >
              <input
                required
                type="password"
                name="old"
                autoComplete="current-password"
                placeholder="当前密码"
              />
              <input
                required
                type="password"
                name="new"
                autoComplete="new-password"
                placeholder="新密码（8–72 字节）"
              />
              <button className="wire-btn-red py-2">保存并重新登录</button>
            </form>
          </div>
        </div>
      </div>

      {/* Background Appearance Controls */}
      <div className="holo-sheet p-3.5 md:p-5 space-y-4">
        <div
          className="flex items-center justify-between gap-3 pb-3"
          style={{ borderBottom: '1px solid var(--hairline, var(--line))' }}
        >
          <span className="inline-flex items-center gap-2 text-sm font-semibold">
            <ImageIcon className="w-4 h-4 opacity-80" />
            背景外观
          </span>
          <button
            type="button"
            className="wire-btn text-xs py-1 px-2.5"
            onClick={() => updateBg(defaultBgPrefs)}
          >
            恢复默认
          </button>
        </div>

        <div className="grid sm:grid-cols-3 gap-5 items-center">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs opacity-85">显示背景图</span>
            <Switch
              checked={bgPrefs.enabled}
              onChange={(enabled) => updateBg({ enabled })}
            />
          </div>

          <label className="block space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="opacity-85">背景虚化</span>
              <span className="font-mono opacity-75 tabular-nums">
                {bgPrefs.blur}px
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={12}
              step={1}
              disabled={!bgPrefs.enabled}
              value={bgPrefs.blur}
              onChange={(e) => updateBg({ blur: Number(e.target.value) })}
              className="w-full"
            />
          </label>

          <label className="block space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="opacity-85">遮罩浓度</span>
              <span className="font-mono opacity-75 tabular-nums">
                {bgPrefs.veil}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={75}
              step={1}
              disabled={!bgPrefs.enabled}
              value={bgPrefs.veil}
              onChange={(e) => updateBg({ veil: Number(e.target.value) })}
              className="w-full"
            />
          </label>
        </div>
      </div>

      {admin && <Accounts currentUserId={user.id} />}
    </div>
  )
}

export function Accounts({ currentUserId }: { currentUserId?: number }) {
  const usersQuery = useQuery({ queryKey: ['users'], queryFn: api.users })
  const users = usersQuery.data ?? []
  const [edit, open] = useState<User | 'new'>()
  const lastEditRef = useRef<User | 'new'>('new')
  if (edit !== undefined) lastEditRef.current = edit
  const shownEdit = edit ?? lastEditRef.current
  const [newRole, setNewRole] = useState<Role>('trusted')
  const openModal = (target: User | 'new') => {
    if (target === 'new') setNewRole('trusted')
    open(target)
  }
  const close = () => open(undefined)
  return (
    <div className="space-y-3.5">
      <div className="holo-sheet px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold">成员管理</h2>
          <span className="font-mono text-xs opacity-65">{users.length}</span>
        </div>
        <button
          className="wire-btn-red inline-flex items-center gap-1.5"
          onClick={() => openModal('new')}
        >
          <Plus className="w-3.5 h-3.5" />
          添加成员
        </button>
      </div>

      {usersQuery.isLoading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="holo-sheet p-4 space-y-3">
              <div className="flex items-center gap-3">
                <Skeleton className="w-10 h-10 rounded-full shrink-0" />
                <div className="flex-1 space-y-1.5">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-3 w-16" />
                </div>
              </div>
              <Skeleton className="h-8 w-full rounded-md" />
            </div>
          ))}
        </div>
      ) : usersQuery.isError ? (
        <div className="holo-sheet text-[var(--fg-dim)] text-center text-[13px] grid place-items-center py-10">
          加载失败
        </div>
      ) : users.length === 0 ? (
        <div className="holo-sheet text-[var(--fg-dim)] text-center text-[13px] grid place-items-center py-10">
          暂无成员
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {users.map((u, idx) => {
            const isSelf = u.id === currentUserId
            return (
              <div
                key={u.id}
                className={`holo-sheet p-4 flex flex-col gap-3 tile-enter ${
                  u.is_active ? '' : 'opacity-65'
                }`}
                style={{ animationDelay: `${Math.min(idx, 8) * 24}ms` }}
              >
                <div className="flex items-center gap-3">
                  <div
                    className="w-10 h-10 rounded-full shrink-0 grid place-items-center text-sm font-bold text-[#1f1f24] border border-white/50"
                    style={{ background: actorAvatarGradient(u.id) }}
                  >
                    {u.username.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <b className="truncate">{u.username}</b>
                      {isSelf && (
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/15 border border-white/30">
                          当前
                        </span>
                      )}
                    </div>
                    <small className="block truncate">
                      {u.nickname || roleLabels[u.role]}
                    </small>
                  </div>
                  <Switch
                    checked={u.is_active}
                    disabled={isSelf}
                    onChange={(next) =>
                      save(
                        () => api.user(u.id, { is_active: next }),
                        undefined,
                        userKeys,
                      )
                    }
                  />
                </div>

                <div
                  className="flex items-center justify-between gap-2 pt-3"
                  style={{ borderTop: '1px solid var(--hairline, var(--line))' }}
                >
                  <Select<Role>
                    ariaLabel="角色"
                    value={u.role}
                    disabled={isSelf}
                    options={roleOptions}
                    onChange={(role) =>
                      save(() => api.user(u.id, { role }), undefined, userKeys)
                    }
                  />
                  <button
                    type="button"
                    className="wire-btn shrink-0"
                    onClick={() => openModal(u)}
                  >
                    重置密码
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <Modal
        open={Boolean(edit)}
        title={
          shownEdit === 'new' ? '添加成员' : `重置密码 · ${shownEdit.username}`
        }
        close={close}
      >
        <form
          key={shownEdit === 'new' ? 'user-new' : `user-${shownEdit.id}`}
          onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            const password = field(f, 'password')
            const nickname = field(f, 'nickname') || undefined
            void save(
              () =>
                shownEdit === 'new'
                  ? api.createUser({
                      username: field(f, 'username'),
                      nickname,
                      role: newRole,
                      password,
                    })
                  : api.user(shownEdit.id, { password }),
              close,
              userKeys,
            )
          }}
        >
          {shownEdit === 'new' && (
            <>
              <input
                required
                maxLength={64}
                name="username"
                placeholder="用户名"
              />
              <input
                maxLength={64}
                name="nickname"
                placeholder="昵称（可选）"
              />
              <Select<Role>
                ariaLabel="角色"
                value={newRole}
                options={roleOptions}
                onChange={setNewRole}
              />
            </>
          )}
          <input
            required
            type="password"
            name="password"
            placeholder="新密码（8–72 字节）"
          />
          <button className="wire-btn-red py-2">保存</button>
        </form>
      </Modal>
    </div>
  )
}
