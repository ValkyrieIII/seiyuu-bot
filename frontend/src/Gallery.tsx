import {
  useContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
} from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  ImagePlus,
  Search,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { api } from './api'
import type { Photo } from './api/types'
import {
  ConfirmModal,
  Segmented,
  Skeleton,
  notify,
  save,
  useCatalog,
  usePresence,
} from './ui'
import { UploadContext } from './Uploads'

type Density = 'compact' | 'cozy' | 'large'

const DENSITY_HEIGHT: Record<Density, string> = {
  compact: '155px',
  cozy: '215px',
  large: '295px',
}

function cleanParams(entries: Record<string, string>) {
  const next = new URLSearchParams()
  for (const [k, v] of Object.entries(entries)) {
    if (v) next.set(k, v)
  }
  return next
}

export function Gallery({ admin }: { editor?: boolean; admin: boolean }) {
  const [params, setParams] = useSearchParams()
  const { actors, search } = useCatalog()
  const actor = Number(params.get('actor'))
  const term = params.get('q') || ''
  const [density, setDensity] = useState<Density>(() => {
    const saved = localStorage.getItem('galleryDensity')
    return saved === 'compact' || saved === 'cozy' || saved === 'large'
      ? saved
      : 'cozy'
  })
  const [selected, select] = useState<number[]>([])
  const [lastSelected, setLastSelected] = useState<number>()
  const [current, view] = useState<number>()
  const [zoomed, setZoomed] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<number[] | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [pageDrag, setPageDrag] = useState(false)
  const dragDepth = useRef(0)
  const filmstripRefs = useRef(new Map<number, HTMLButtonElement>())
  const { openUpload } = useContext(UploadContext)

  const activeActorName = actor
    ? actors.find((a) => a.id === actor)?.name || String(actor)
    : undefined

  useEffect(() => {
    localStorage.setItem('galleryDensity', density)
  }, [density])

  const matches = term.trim() ? search(term).map((a) => a.id) : [actor]
  const query = useInfiniteQuery({
    queryKey: ['images', matches],
    initialPageParam: { index: 0, page: 1 },
    queryFn: async ({ pageParam: { index, page } }) => {
      if (!matches.length) return { items: [], next: undefined }
      let i = index
      let p = page
      while (i < matches.length) {
        const q = new URLSearchParams({ page: String(p), page_size: '60' })
        if (matches[i]) q.set('voice_actor_id', String(matches[i]))
        const result = await api.images(q)
        const items = result.items ?? []
        const next =
          p * 60 < result.total
            ? { index: i, page: p + 1 }
            : i + 1 < matches.length
              ? { index: i + 1, page: 1 }
              : undefined
        if (items.length || !next) return { items, next }
        i = next.index
        p = next.page
      }
      return { items: [], next: undefined }
    },
    getNextPageParam: (last) => last.next,
  })

  const photos = query.data?.pages.flatMap((p) => p.items) ?? []
  const photoIndex = photos.findIndex((p) => p.id === current)
  const photo = photoIndex >= 0 ? photos[photoIndex] : undefined
  const allSelected =
    photos.length > 0 && photos.every((p) => selected.includes(p.id))

  const dropPresence = usePresence(pageDrag, 180)
  const batchPresence = usePresence(admin && selected.length > 0, 200)
  const lastBatchCountRef = useRef(0)
  if (selected.length > 0) lastBatchCountRef.current = selected.length

  const lightboxPresence = usePresence(Boolean(photo), 220)
  const lastLightboxRef = useRef<{
    photo: Photo
    index: number
    total: number
  } | null>(null)
  if (photo) {
    lastLightboxRef.current = {
      photo,
      index: photoIndex,
      total: photos.length,
    }
  }
  const activeLb = photo
    ? { photo, index: photoIndex, total: photos.length }
    : lastLightboxRef.current

  const confirmPresence = usePresence(Boolean(confirmDelete), 220)
  const lastConfirmRef = useRef<number[]>([])
  if (confirmDelete) lastConfirmRef.current = confirmDelete
  const activeConfirmIds = confirmDelete ?? lastConfirmRef.current

  useEffect(() => {
    select([])
    setLastSelected(undefined)
    view(undefined)
    setZoomed(false)
  }, [params])

  useEffect(() => {
    setZoomed(false)
    if (current !== undefined) {
      const el = filmstripRefs.current.get(current)
      el?.scrollIntoView({ inline: 'center', behavior: 'smooth', block: 'nearest' })
    }
  }, [current])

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
    if (!photos.length) return
    const index = photos.findIndex((p) => p.id === current)
    if (index < 0) return
    view(photos[(index + step + photos.length) % photos.length].id)
  }

  function toggleSelect(id: number, shiftKey: boolean) {
    if (shiftKey && lastSelected !== undefined) {
      const start = photos.findIndex((p) => p.id === lastSelected)
      const end = photos.findIndex((p) => p.id === id)
      if (start >= 0 && end >= 0) {
        const [lo, hi] = start < end ? [start, end] : [end, start]
        const rangeIds = photos.slice(lo, hi + 1).map((p) => p.id)
        select((all) => Array.from(new Set([...all, ...rangeIds])))
        setLastSelected(id)
        return
      }
    }
    select((all) =>
      all.includes(id) ? all.filter((x) => x !== id) : [...all, id],
    )
    setLastSelected(id)
  }

  function executeDelete(ids: number[]) {
    const idx =
      current !== undefined ? photos.findIndex((p) => p.id === current) : -1
    const adjacent =
      idx >= 0
        ? (photos.find((p, i) => i > idx && !ids.includes(p.id))?.id ??
          photos.find((p, i) => i < idx && !ids.includes(p.id))?.id)
        : undefined
    setDeleting(true)
    void save(
      async () => {
        const failed: number[] = []
        for (const id of ids) {
          try {
            await api.review(id, 'delete')
          } catch {
            failed.push(id)
          }
        }
        select(failed)
        if (
          current !== undefined &&
          ids.includes(current) &&
          !failed.includes(current)
        ) {
          view(adjacent)
        }
        if (failed.length) throw Error(failed.length + ' 张删除失败，请重试')
      },
      () => {
        setDeleting(false)
        setConfirmDelete(null)
      },
      ['images', 'actors', 'overview'],
    ).finally(() => setDeleting(false))
  }

  async function copyUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      notify('已复制图片链接', 'success')
    } catch {
      notify('复制失败，请手动打开原图复制', 'error')
    }
  }

  // Lightbox keyboard shortcuts
  useEffect(() => {
    if (!photo || confirmDelete) return
    function onKeyDown(e: KeyboardEvent) {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        move(-1)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        move(1)
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault()
        void copyUrl(photo!.url)
      } else if (admin && e.key === 'Delete') {
        e.preventDefault()
        setConfirmDelete([photo!.id])
      } else if (e.key === 'Escape') {
        e.preventDefault()
        view(undefined)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [photo, photos, current, confirmDelete, admin])

  // Escape clears multi-selection when no modal or lightbox is open
  useEffect(() => {
    if (photo || confirmDelete || !selected.length) return
    function onEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') select([])
    }
    window.addEventListener('keydown', onEsc)
    return () => window.removeEventListener('keydown', onEsc)
  }, [photo, confirmDelete, selected.length])

  // Full-page drag & drop handlers
  function onDragEnter(e: DragEvent<HTMLDivElement>) {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    dragDepth.current++
    setPageDrag(true)
  }

  function onDragOver(e: DragEvent<HTMLDivElement>) {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
  }

  function onDragLeave(e: DragEvent<HTMLDivElement>) {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setPageDrag(false)
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    dragDepth.current = 0
    setPageDrag(false)
    const files = Array.from(e.dataTransfer.files ?? [])
    if (files.length) openUpload(actor || undefined, files)
  }

  return (
    <div
      className="relative"
      style={{ '--row-height': DENSITY_HEIGHT[density] } as CSSProperties}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {/* Top translucent glass toolbar + quick actor filter strip */}
      <div className="holo-sheet p-3 sm:p-3.5 mb-5 grid gap-3">
        <div className="relative z-10 flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 opacity-60 pointer-events-none" />
            <input
              className="w-full pl-8"
              placeholder="搜索声优或别名"
              value={term}
              onChange={(e) =>
                setParams(cleanParams({ q: e.target.value }), { replace: true })
              }
            />
          </div>

          <Segmented<Density>
            ariaLabel="图库密度"
            value={density}
            onChange={setDensity}
            options={[
              { value: 'compact', label: '紧凑' },
              { value: 'cozy', label: '舒适' },
              { value: 'large', label: '大图' },
            ]}
          />

          <div className="ml-auto flex items-center gap-2">
            {admin && photos.length > 0 && (
              <button
                type="button"
                className="wire-btn"
                onClick={() =>
                  select(allSelected ? [] : photos.map((p) => p.id))
                }
              >
                {allSelected ? '取消全选' : '全选当前'}
              </button>
            )}
            <button
              type="button"
              className="wire-btn-red inline-flex items-center gap-1.5"
              onClick={() => openUpload(actor || undefined)}
            >
              <Upload className="w-3.5 h-3.5" />
              上传图片
            </button>
          </div>
        </div>

        {actors.length > 0 && (
          <div className="relative z-10 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <button
              type="button"
              className={
                'inline-flex items-center gap-1.5 py-1 px-[11px] rounded-full text-xs whitespace-nowrap border cursor-pointer ' +
                (!actor && !term
                  ? 'bg-[var(--nav-active-bg)] border-[var(--nav-active-border)] text-white font-semibold'
                  : 'bg-[var(--chip-bg)] border-[var(--chip-border)] text-[var(--chip-fg)] hover:bg-[var(--btn-hover)] hover:text-[var(--btn-hover-fg)]')
              }
              onClick={() => setParams(cleanParams({}))}
            >
              全部
            </button>
            {actors.map((a) => (
              <button
                key={a.id}
                type="button"
                className={
                  'inline-flex items-center gap-1.5 py-1 px-[11px] rounded-full text-xs whitespace-nowrap border cursor-pointer ' +
                  (actor === a.id
                    ? 'bg-[var(--nav-active-bg)] border-[var(--nav-active-border)] text-white font-semibold'
                    : 'bg-[var(--chip-bg)] border-[var(--chip-border)] text-[var(--chip-fg)] hover:bg-[var(--btn-hover)] hover:text-[var(--btn-hover-fg)]')
                }
                onClick={() => setParams(cleanParams({ actor: String(a.id) }))}
              >
                <span>{a.name}</span>
                <span className="opacity-65 tabular-nums">{a.image_count}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Gallery Grid */}
      {query.isPending && !photos.length ? (
        <div className="gallery" aria-busy="true" aria-label="加载中">
          {Array.from({ length: 12 }).map((_, i) => (
            <Skeleton
              key={i}
              className="h-[var(--row-height)] grow basis-[200px] rounded-[10px]"
            />
          ))}
        </div>
      ) : (
        <div className="gallery">
          {photos.map((p) => (
            <Tile
              key={p.id}
              photo={p}
              selectable={admin}
              show={() => view(p.id)}
              checked={selected.includes(p.id)}
              toggle={(shiftKey) => toggleSelect(p.id, shiftKey)}
            />
          ))}
        </div>
      )}

      {!photos.length && !query.isPending && (
        <p className="text-center my-16 opacity-75">
          {query.isError ? '加载失败' : '暂无图片'}
        </p>
      )}

      {query.hasNextPage && (
        <div className="flex justify-center my-6">
          <button
            type="button"
            className="wire-btn px-5 py-2"
            disabled={query.isFetching}
            onClick={() => query.fetchNextPage()}
          >
            {query.isFetching ? '加载中…' : '加载更多'}
          </button>
        </div>
      )}

      {/* Floating batch action bar (admin) */}
      {batchPresence.mounted && (
        <div
          className="holo-red batch fixed left-1/2 bottom-4 md:bottom-[22px] -translate-x-1/2 py-2 px-2.5 md:py-[9px] md:px-3.5 z-[25] whitespace-nowrap flex items-center justify-between gap-1.5 md:gap-3"
          data-state={batchPresence.closing ? 'closed' : 'open'}
        >
          <div className="relative z-10 flex items-center gap-3">
            <b className="text-sm tabular-nums">
              已选{' '}
              {selected.length > 0
                ? selected.length
                : lastBatchCountRef.current}{' '}
              张
            </b>
            <button
              type="button"
              className="wire-btn-red inline-flex items-center gap-1.5"
              onClick={() => setConfirmDelete(selected)}
            >
              <Trash2 className="w-3.5 h-3.5" />
              批量删除
            </button>
            <button
              type="button"
              className="wire-btn"
              onClick={() => select([])}
            >
              取消
            </button>
          </div>
        </div>
      )}

      {/* Full-page drag & drop overlay */}
      {dropPresence.mounted && (
        <div
          className="drop-overlay fixed inset-0 z-50 p-6 pointer-events-none flex items-center justify-center bg-black/45 backdrop-blur-sm"
          data-state={dropPresence.closing ? 'closed' : 'open'}
        >
          <div className="holo-red w-full h-full flex flex-col items-center justify-center gap-3">
            <ImagePlus className="w-12 h-12" />
            <div className="text-xl font-semibold">
              释放图片上传到「{activeActorName || '图库'}」
            </div>
            <div className="text-sm opacity-80">支持 JPG / PNG / WebP</div>
          </div>
        </div>
      )}

      {/* Immersive Lightbox + Filmstrip */}
      {lightboxPresence.mounted && activeLb && (
        <div
          className="lightbox fixed inset-0 z-40 flex flex-col gap-3 p-3 sm:p-5 bg-black/80 backdrop-blur-md"
          data-state={lightboxPresence.closing ? 'closed' : 'open'}
          role="dialog"
          aria-modal="true"
          aria-label={activeLb.photo.voice_actor_name}
          onClick={() => view(undefined)}
        >
          {/* Top bar */}
          <div
            className="holo-sheet px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative z-10 flex items-center gap-3 min-w-0">
              <b className="truncate">{activeLb.photo.voice_actor_name}</b>
              <span className="text-xs opacity-75 tabular-nums shrink-0">
                {activeLb.index + 1} / {activeLb.total}
              </span>
            </div>
            <div className="relative z-10 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                className="wire-btn inline-flex items-center gap-1"
                onClick={() => setZoomed((z) => !z)}
              >
                {zoomed ? (
                  <>
                    <ZoomOut className="w-3.5 h-3.5" />
                    缩小
                  </>
                ) : (
                  <>
                    <ZoomIn className="w-3.5 h-3.5" />
                    放大
                  </>
                )}
              </button>
              <button
                type="button"
                className="wire-btn inline-flex items-center gap-1"
                onClick={() => void copyUrl(activeLb.photo.url)}
              >
                <Copy className="w-3.5 h-3.5" />
                复制链接
              </button>
              <a
                className="wire-btn inline-flex items-center gap-1 no-underline"
                href={activeLb.photo.url}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                打开原图
              </a>
              {admin && (
                <button
                  type="button"
                  className="wire-btn-red inline-flex items-center gap-1"
                  onClick={() => setConfirmDelete([activeLb.photo.id])}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  删除
                </button>
              )}
              <button
                type="button"
                aria-label="关闭"
                className="wire-btn inline-flex items-center gap-1"
                onClick={() => view(undefined)}
              >
                <X className="w-3.5 h-3.5" />
                关闭
              </button>
            </div>
          </div>

          {/* Center viewer */}
          <div
            className="relative flex-1 min-h-0 flex items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              key={activeLb.photo.id}
              className={
                'page-enter w-full h-full flex items-center justify-center rounded-xl ' +
                (zoomed ? 'overflow-auto cursor-zoom-out' : 'cursor-zoom-in')
              }
              onClick={() => setZoomed((z) => !z)}
            >
              <img
                src={activeLb.photo.url}
                alt={activeLb.photo.filename}
                className={
                  'transition-transform duration-200 select-none rounded-lg ' +
                  (zoomed
                    ? 'max-w-none max-h-none scale-150 origin-center'
                    : 'max-w-full max-h-full object-contain')
                }
              />
            </div>

            {photos.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="上一张"
                  className="wire-btn absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/50"
                  onClick={(e) => {
                    e.stopPropagation()
                    move(-1)
                  }}
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  aria-label="下一张"
                  className="wire-btn absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/50"
                  onClick={(e) => {
                    e.stopPropagation()
                    move(1)
                  }}
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}
          </div>

          {/* File metadata + shortcuts */}
          <div
            className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-white/75 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
              <span
                className="truncate max-w-[260px]"
                title={activeLb.photo.filename}
              >
                {activeLb.photo.filename}
              </span>
              <span className="tabular-nums">{activeLb.photo.size_kb} KB</span>
              <span className="tabular-nums">
                {new Date(activeLb.photo.created_at).toLocaleString()}
              </span>
              <span
                className="font-mono text-[11px] opacity-65 truncate max-w-[180px]"
                title={activeLb.photo.file_hash}
              >
                {activeLb.photo.file_hash}
              </span>
            </div>
            <div className="opacity-65 hidden sm:block">
              ←/→ 翻页 · C 复制链接{admin ? ' · Delete 删除' : ''} · Esc 关闭
            </div>
          </div>

          {/* Bottom Filmstrip */}
          {photos.length > 1 && (
            <div
              className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1 px-1 shrink-0"
              onClick={(e) => e.stopPropagation()}
            >
              {photos.map((p) => {
                const active = p.id === activeLb.photo.id
                return (
                  <button
                    key={p.id}
                    type="button"
                    ref={(el) => {
                      if (el) filmstripRefs.current.set(p.id, el)
                      else filmstripRefs.current.delete(p.id)
                    }}
                    className={
                      'w-12 h-12 rounded-[7px] shrink-0 cursor-pointer border-[1.5px] overflow-hidden !p-0 bg-black/40 transition-[opacity,border-color,transform] duration-150 ' +
                      (active
                        ? 'opacity-100 border-[var(--lemon)] -translate-y-0.5'
                        : 'border-white/25 opacity-60 hover:opacity-92')
                    }
                    aria-label={p.filename}
                    aria-current={active ? 'true' : undefined}
                    onClick={() => view(p.id)}
                  >
                    <img
                      src={p.thumb_url || p.url}
                      alt={p.voice_actor_name}
                      loading="lazy"
                      className="w-full h-full object-cover block"
                    />
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}

      {confirmPresence.mounted && (
        <ConfirmModal
          open={Boolean(confirmDelete)}
          title="删除图片"
          description={`确定永久删除 ${activeConfirmIds.length} 张图片吗？此操作无法撤销。`}
          confirmLabel="确认删除"
          danger
          busy={deleting}
          onConfirm={() => executeDelete(activeConfirmIds)}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
    </div>
  )
}

function Tile({
  photo: p,
  selectable,
  checked,
  toggle,
  show,
}: {
  photo: Photo
  selectable: boolean
  checked: boolean
  toggle: (shiftKey: boolean) => void
  show: () => void
}) {
  const [ratio, set] = useState(1)
  const [failed, setFailed] = useState(false)
  return (
    <div
      className={
        'tile tile-enter group relative min-w-0 overflow-hidden rounded-[10px] border-[1.25px] border-[var(--pane-border)] bg-[var(--pane-bg)] ' +
        (checked ? 'chosen' : '')
      }
      style={{
        flexGrow: ratio,
        flexBasis: 'calc(' + ratio + ' * var(--row-height))',
        aspectRatio: ratio,
      }}
    >
      <button
        className="absolute inset-0 w-full h-full !p-0 !border-0 object-contain overflow-hidden"
        onClick={show}
      >
        {failed ? (
          <div className="absolute inset-0 grid place-items-center p-3 text-center text-[var(--fg-dim)] text-xs bg-white/6">
            图片加载失败
          </div>
        ) : (
          <img
            alt={p.voice_actor_name}
            src={p.thumb_url || p.url}
            loading="lazy"
            decoding="async"
            className="absolute inset-0 w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
            onLoad={(e) => {
              const { naturalWidth, naturalHeight } = e.currentTarget
              if (naturalWidth > 0 && naturalHeight > 0) {
                set(naturalWidth / naturalHeight)
              }
            }}
            onError={() => setFailed(true)}
          />
        )}
        <span className="absolute inset-x-0 bottom-0 bg-gradient-to-b from-transparent to-[#0a0c10]/80 text-white text-left pt-7 px-2.5 pb-[9px] opacity-0 transition-opacity duration-150">
          {p.voice_actor_name}
        </span>
      </button>
      {selectable && (
        <button
          type="button"
          aria-label={'选择 ' + p.filename}
          aria-pressed={checked}
          className={
            'tile-check absolute top-[9px] left-[9px] z-10 flex h-6 w-6 items-center justify-center rounded-[7px] border-[1.5px] !p-0 cursor-pointer backdrop-blur-[4px] transition-[opacity,background-color,border-color] duration-150 ' +
            (checked
              ? 'checked opacity-100 text-[#121316]'
              : 'opacity-80 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 border-white/75 bg-[#0c0e12]/56 text-transparent hover:bg-black/65')
          }
          onClick={(e) => {
            e.stopPropagation()
            toggle(e.shiftKey)
          }}
        >
          <Check className="w-3.5 h-3.5 stroke-[3]" />
        </button>
      )}
    </div>
  )
}
