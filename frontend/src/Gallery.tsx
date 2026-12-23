import { useContext, useEffect, useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Upload, Trash2, X } from 'lucide-react'
import { api } from './api'
import type { Photo, Status } from './api/types'
import { Modal, useCatalog, save } from './ui'
import { UploadContext } from './Uploads'
const states = { active: '已上线', pending: '待审核', rejected: '已拒绝' }
export function Gallery({
  editor,
  admin,
}: {
  editor: boolean
  admin: boolean
}) {
  const [params, setParams] = useSearchParams()
  const { actors, search } = useCatalog()
  const actor = Number(params.get('actor'))
  const term = params.get('q') || '',
    status = params.get('status') || ''
  const [selected, select] = useState<number[]>([])
  const [current, view] = useState<number>()
  const [upload, open] = useState(false)
  const enqueue = useContext(UploadContext)
  const matches = term.trim() ? search(term).map((a) => a.id) : [actor]
  const query = useInfiniteQuery({
    queryKey: ['images', matches, status],
    initialPageParam: { index: 0, page: 1 },
    queryFn: async ({ pageParam: { index, page } }) => {
      if (!matches.length) return { items: [], next: undefined }
      const q = new URLSearchParams({ page: String(page), page_size: '60' })
      if (matches[index]) q.set('voice_actor_id', String(matches[index]))
      if (status) q.set('status', status)
      const result = await api.images(q)
      return {
        items: result.items ?? [],
        next:
          page * 60 < result.total
            ? { index, page: page + 1 }
            : index + 1 < matches.length
              ? { index: index + 1, page: 1 }
              : undefined,
      }
    },
    getNextPageParam: (last) => last.next,
  })
  const photos = query.data?.pages.flatMap((p) => p.items) ?? []
  const photo = photos.find((p) => p.id === current)
  useEffect(() => {
    select([])
    view(undefined)
  }, [params])
  useEffect(() => {
    if (
      query.hasNextPage &&
      !query.isFetching &&
      !photos.length &&
      !query.isError
    )
      void query.fetchNextPage()
  }, [query, photos.length])
  function move(step: number) {
    view(
      photos[
        (photos.findIndex((p) => p.id === current) + step + photos.length) %
          photos.length
      ].id,
    )
  }
  useEffect(() => {
    if (!photo) return
    function arrow(e: KeyboardEvent) {
      if (e.target instanceof HTMLSelectElement) return
      if (e.key === 'ArrowLeft') move(-1)
      if (e.key === 'ArrowRight') move(1)
    }
    window.addEventListener('keydown', arrow)
    return () => window.removeEventListener('keydown', arrow)
  })
  function review(ids: number[], action: Status | 'delete') {
    if (
      action === 'delete' &&
      !window.confirm('永久删除 ' + ids.length + ' 张图片？')
    )
      return
    void save(async () => {
      const failed: number[] = []
      for (const id of ids) {
        try {
          await api.review(id, action)
        } catch {
          failed.push(id)
        }
      }
      select(failed)
      if (failed.length) throw Error(failed.length + ' 张操作失败，请重试')
      view(undefined)
    })
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 mb-5">
        {actor ? (
          <button onClick={() => setParams({ status })}>
            {actors.find((a) => a.id === actor)?.name || actor}
            <X />
          </button>
        ) : (
          <input
            placeholder="搜索声优或别名"
            value={term}
            onChange={(e) =>
              setParams({ q: e.target.value, status }, { replace: true })
            }
          />
        )}
        <select
          aria-label="图片状态"
          value={status}
          onChange={(e) =>
            setParams({ ...Object.fromEntries(params), status: e.target.value })
          }
        >
          <option value="">全部状态</option>
          {Object.entries(states).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <button className="primary ml-auto" onClick={() => open(true)}>
          <Upload />
          上传图片
        </button>
      </div>
      <div className="gallery">
        {photos.map((p) => (
          <Tile
            key={p.id}
            photo={p}
            editor={editor}
            show={() => view(p.id)}
            checked={selected.includes(p.id)}
            toggle={() =>
              select((all) =>
                all.includes(p.id)
                  ? all.filter((id) => id !== p.id)
                  : [...all, p.id],
              )
            }
          />
        ))}
      </div>
      {!photos.length && (
        <p className="text-center my-14">
          {query.isError
            ? '加载失败'
            : query.isFetching
              ? '加载中…'
              : '暂无图片'}
        </p>
      )}
      {query.hasNextPage && (
        <button
          className="mx-auto my-5"
          disabled={query.isFetching}
          onClick={() => query.fetchNextPage()}
        >
          加载更多
        </button>
      )}
      {editor && selected.length > 0 && (
        <div className="panel batch">
          <b>{selected.length} 项</b>
          <button onClick={() => review(selected, 'active')}>上线</button>
          <button onClick={() => review(selected, 'rejected')}>拒绝</button>
          {admin && (
            <button title="删除" onClick={() => review(selected, 'delete')}>
              <Trash2 />
            </button>
          )}
          <button onClick={() => select([])}>
            <X />
          </button>
        </div>
      )}
      {photo && (
        <Modal
          wide
          initialFocus="dialog"
          title={photo.voice_actor_name}
          close={() => view(undefined)}
        >
          <div className="grid md:grid-cols-[1fr_230px] gap-5">
            <div className="relative grid place-items-center bg-black rounded-md">
              <img
                className="max-h-[60vh]"
                src={photo.url}
                alt={photo.filename}
              />
              <button className="absolute left-2" onClick={() => move(-1)}>
                <ChevronLeft />
              </button>
              <button className="absolute right-2" onClick={() => move(1)}>
                <ChevronRight />
              </button>
            </div>
            <div className="grid content-start gap-4 break-all">
              <b>{photo.filename}</b>
              <small>
                {photo.size_kb} KB ·{' '}
                {new Date(photo.created_at).toLocaleString()}
              </small>
              <small>{photo.file_hash}</small>
              {editor ? (
                <select
                  value={photo.status}
                  onChange={(e) => review([photo.id], e.target.value as Status)}
                >
                  {Object.entries(states).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              ) : (
                states[photo.status]
              )}
              {admin && (
                <button onClick={() => review([photo.id], 'delete')}>
                  <Trash2 />
                  删除图片
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}
      {upload && (
        <Modal title="上传图片" close={() => open(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const data = new FormData(e.currentTarget)
              enqueue(Number(data.get('actor')), data.getAll('files') as File[])
              open(false)
            }}
          >
            <select required name="actor" defaultValue={actor || ''}>
              <option value="">请选择声优</option>
              {actors.map((a) => (
                <option value={a.id} key={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <input
              type="file"
              required
              multiple
              accept="image/jpeg,image/png,image/webp"
              name="files"
            />
            <small>自动压缩为 WebP · 每张压缩后不超过 5 MiB</small>
            <button className="primary">加入队列</button>
          </form>
        </Modal>
      )}
    </>
  )
}
function Tile({
  photo: p,
  editor,
  checked,
  toggle,
  show,
}: {
  photo: Photo
  editor: boolean
  checked: boolean
  toggle: () => void
  show: () => void
}) {
  const [ratio, set] = useState(1)
  return (
    <div
      className={'tile ' + (checked ? 'chosen' : '')}
      style={{
        flexGrow: ratio,
        flexBasis: 'calc(' + ratio + ' * var(--row-height))',
        aspectRatio: ratio,
      }}
    >
      <button className="preview" onClick={show}>
        <img
          alt={p.voice_actor_name}
          src={p.thumb_url || p.url}
          onLoad={(e) =>
            set(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)
          }
        />
        <span>{p.voice_actor_name}</span>
      </button>
      {editor && (
        <input
          aria-label={'选择 ' + p.filename}
          type="checkbox"
          checked={checked}
          onChange={toggle}
        />
      )}
      {p.status !== 'active' && (
        <i className={p.status} title={states[p.status]} />
      )}
    </div>
  )
}
