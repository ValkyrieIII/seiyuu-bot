import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mock, put } from '../src/api/mock.ts'
async function ok(...args) {
  const r = await mock(...args)
  assert.equal(r.status, 'ok', r.detail)
  return r.data
}
const login = (username, password = 'admin123') =>
  ok('auth/login', 'POST', { username, password })
test('账号、权限、密码和会话', async () => {
  await login('admin')
  assert.equal(
    (await mock('users/1', 'PATCH', { is_active: false })).status,
    'error',
  )
  const u = await ok('users', 'POST', {
    username: 'tester',
    role: 'trusted',
    password: 'test1234',
  })
  await ok('users/' + u.id, 'PATCH', {
    role: 'contributor',
    password: 'changed123',
  })
  await login('tester', 'changed123')
  assert.equal((await mock('users')).status, 'error')
  await ok('auth/change-password', 'POST', {
    old_password: 'changed123',
    new_password: 'another123',
  })
  assert.equal((await mock('auth/me')).status, 'error')
  await login('tester', 'another123')
  await login('admin')
  const secondAdmin = await ok('users', 'POST', {
    username: 'admin2',
    role: 'admin',
    password: 'admin234',
  })
  await ok('users/1', 'PATCH', { is_active: false })
  assert.equal((await mock('auth/me')).status, 'error')
  assert.equal((await mock('auth/login', 'POST', { username: 'admin', password: 'admin123' })).status, 'error')
  await login('admin2', 'admin234')
  await ok('users/1', 'PATCH', { is_active: true })
  await ok('users/' + secondAdmin.id, 'PATCH', { is_active: false })
  await login('admin')
})
test('别名去重、投稿、审核、计数和删除', async () => {
  await login('trusted')
  const actor = await ok('voice-actors', 'POST', { name: 'test' })
  const alias = { target_voice_actor_id: actor.id, alias_name: 'Kana' }
  const a = await ok('aliases', 'POST', alias)
  assert.equal((await mock('aliases', 'POST', alias)).status, 'error')
  await ok('aliases/' + a.id, 'DELETE')
  await login('contributor')
  const meta = { voice_actor_id: actor.id, file_hash: 'a'.repeat(64) }
  const ticket = await ok('images/presign', 'POST', meta)
  await put(ticket.upload_url, new Blob(['test']))
  const photo = await ok('images/confirm', 'POST', {
    ...meta,
    storage_key: ticket.storage_key,
  })
  assert.equal(photo.status, 'pending')
  assert.equal((await mock('images/presign', 'POST', meta)).status, 'error')
  const path = 'images/' + photo.id
  assert.equal(
    (await mock(path, 'PATCH', { status: 'active' })).status,
    'error',
  )
  await login('trusted')
  await ok(path, 'PATCH', { status: 'active' })
  assert.equal(
    (await ok('voice-actors')).find((x) => x.id === actor.id).image_count,
    1,
  )
  assert.equal((await mock(path, 'DELETE')).status, 'error')
  await login('admin')
  await ok(path, 'DELETE')
  assert.equal((await ok('images?voice_actor_id=' + actor.id)).total, 0)
})
test('指标分桶与总请求数一致', async () => {
  await login('admin')
  for (const range of ['24h', '7d', '30d']) {
    const m = await ok('metrics?range=' + range)
    assert.equal(m.time_series.length, parseInt(range))
    assert.equal(
      Object.values(m.status_distribution).reduce((a, b) => a + b),
      m.total_requests,
    )
  }
})

test('图库多选按图片 ID 倒序统一分页，重复声优不重复计数', async () => {
  await login('admin')
  const path = 'images?voice_actor_id=1&voice_actor_id=2&voice_actor_id=1&page_size=2'
  const first = await ok(path)
  const second = await ok(path + '&page=2')
  assert.equal(first.total, 14)
  assert.deepEqual(first.items.map((p) => p.id), [56, 55])
  assert.deepEqual(second.items.map((p) => p.id), [48, 47])
  assert.equal((await mock('images?voice_actor_id=1&voice_actor_id=0')).status, 'error')
})
