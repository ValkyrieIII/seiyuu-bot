import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Plus, X, Pencil } from 'lucide-react'
import { api } from './api'
import type { Actor, User, Role } from './api/types'
import { Modal, useCatalog, field, save } from './ui'
export function Actors({ editor }: { editor: boolean }) {
  const { aliases, search } = useCatalog()
  const [term, set] = useState('')
  const [edit, open] = useState<Actor | 'new'>()
  const actor = edit === 'new' ? undefined : edit
  const close = () => open(undefined)
  return (
    <>
      <div className="row mb-5">
        <input
          placeholder="搜索声优或别名"
          value={term}
          onChange={(e) => set(e.target.value)}
        />
        {editor && (
          <button className="primary" onClick={() => open('new')}>
            <Plus />
            添加声优
          </button>
        )}
      </div>
      <div className="panel scroll">
        <table>
          <thead>
            <tr>
              <th>声优</th>
              <th>别名</th>
              <th>已上线</th>
              <th>状态</th>
              {editor && <th>操作</th>}
            </tr>
          </thead>
          <tbody>
            {search(term).map((a) => (
              <tr key={a.id}>
                <td>
                  <b>{a.name}</b>
                  <small className="block max-w-52 whitespace-normal break-all">
                    {a.description}
                  </small>
                </td>
                <td>
                  <div className="flex gap-2 flex-wrap items-center">
                    {aliases
                      .filter((x) => x.target_voice_actor_id === a.id)
                      .map((x) => (
                        <span className="badge" key={x.id}>
                          {x.alias_name}
                          {editor && (
                            <button
                              title="删除别名"
                              onClick={() => save(() => api.removeAlias(x.id))}
                            >
                              <X />
                            </button>
                          )}
                        </span>
                      ))}
                    {editor && (
                      <input
                        className="alias"
                        placeholder="+ 别名 ↵"
                        maxLength={255}
                        onKeyDown={(e) => {
                          const el = e.currentTarget,
                            name = el.value.trim()
                          if (
                            e.key === 'Enter' &&
                            !e.nativeEvent.isComposing &&
                            name
                          )
                            void save(
                              () => api.alias(a.id, name),
                              () => {
                                el.value = ''
                              },
                            )
                        }}
                      />
                    )}
                  </div>
                </td>
                <td>
                  <Link to={'/images?actor=' + a.id}>{a.image_count} 张</Link>
                </td>
                <td>{a.is_active ? '启用' : '停用'}</td>
                {editor && (
                  <td>
                    <button title="编辑声优" onClick={() => open(a)}>
                      <Pencil />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && (
        <Modal title={actor ? '编辑声优' : '添加声优'} close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              void save(
                () =>
                  api.actor(
                    field(f, 'name'),
                    field(f, 'description'),
                    actor,
                    f.has('active'),
                  ),
                close,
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
              <label>
                <input
                  type="checkbox"
                  name="active"
                  defaultChecked={actor.is_active}
                />{' '}
                启用
              </label>
            )}
            <button className="primary">保存</button>
          </form>
        </Modal>
      )}
    </>
  )
}
const roles = ['contributor', 'trusted', 'admin'].map((r) => (
  <option key={r}>{r}</option>
))
export function Accounts() {
  const users = useQuery({ queryKey: ['users'], queryFn: api.users }).data ?? []
  const [edit, open] = useState<User | 'new'>()
  const close = () => open(undefined)
  return (
    <>
      <div className="row mb-5">
        <h1>账号 · {users.length}</h1>
        <button className="primary" onClick={() => open('new')}>
          <Plus />
          创建账号
        </button>
      </div>
      <div className="panel scroll">
        <table>
          <thead>
            <tr>
              <th>用户名</th>
              <th>角色</th>
              <th>账号状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>
                  {u.username}
                  <small className="block">{u.nickname}</small>
                </td>
                <td>
                  <select
                    aria-label="角色"
                    value={u.role}
                    onChange={(e) =>
                      save(() =>
                        api.user(u.id, { role: e.target.value as Role }),
                      )
                    }
                  >
                    {roles}
                  </select>
                </td>
                <td>
                  <button
                    role="switch"
                    aria-checked={u.is_active}
                    onClick={() =>
                      save(() => api.user(u.id, { is_active: !u.is_active }))
                    }
                  >
                    <i className={u.is_active ? 'ok' : ''} />
                    {u.is_active ? '已启用' : '已停用'}
                  </button>
                </td>
                <td>
                  <button onClick={() => open(u)}>重置密码</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && (
        <Modal
          title={edit === 'new' ? '创建账号' : '重置密码 · ' + edit.username}
          close={close}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              const password = field(f, 'password')
              void save(
                () =>
                  edit === 'new'
                    ? api.createUser({
                        username: field(f, 'username'),
                        role: field(f, 'role') as Role,
                        password,
                      })
                    : api.user(edit.id, { password }),
                close,
              )
            }}
          >
            {edit === 'new' && (
              <>
                <input
                  required
                  maxLength={64}
                  name="username"
                  placeholder="用户名"
                />
                <select name="role">{roles}</select>
              </>
            )}
            <input
              required
              type="password"
              name="password"
              placeholder="新密码（8–72 字节）"
            />
            <button className="primary">保存</button>
          </form>
        </Modal>
      )}
    </>
  )
}
