import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  SkipForward,
  Loader2,
  X,
} from 'lucide-react'
import { api } from './api'
import {
  Combobox,
  Modal,
  ProgressBar,
  client,
  notify,
  useCatalog,
  usePresence,
} from './ui'
import { uploadIssue, uploadStages, type UploadStage } from './lib/uploadFeedback'
import { processImage } from './lib/imageProcessor'

export type UploadContextValue = {
  enqueue: (actor: number, files: File[]) => void
  openUpload: (actorId?: number, initialFiles?: File[]) => void
}

export const UploadContext = createContext<UploadContextValue>({
  enqueue: () => {},
  openUpload: () => {},
})

const ACCEPTED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const UPLOAD_CONCURRENCY = 5

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

type Job = {
  id: number
  name: string
  percent: number
  stage?: UploadStage
  issue?: ReturnType<typeof uploadIssue>
}

type UploadModalState = {
  open: boolean
  nonce: number
  actorId?: number
  initialFiles?: File[]
}

export function Uploads({ children }: { children: ReactNode }) {
  const [jobs, set] = useState<Job[]>([])
  const [collapsed, setCollapsed] = useState(false)
  const [modal, setModal] = useState<UploadModalState>({
    open: false,
    nonce: 0,
  })
  const sequence = useRef(0),
    queue = useRef<Array<() => Promise<void>>>([]),
    active = useRef(0),
    decodeQueue = useRef(Promise.resolve()),
    controller = useRef(new AbortController()),
    pending = useRef(0),
    succeeded = useRef(0)

  useEffect(() => () => controller.current.abort(), [])

  const pump = useCallback(() => {
    while (active.current < UPLOAD_CONCURRENCY && queue.current.length > 0) {
      const task = queue.current.shift()!
      active.current++
      void task().finally(() => {
        active.current--
        pump()
      })
    }
  }, [])

  const decodeSerial = useCallback((file: File, signal: AbortSignal) => {
    const next = decodeQueue.current.then(() => {
      signal.throwIfAborted()
      return processImage(file)
    })
    decodeQueue.current = next.then(
      () => undefined,
      () => undefined,
    )
    return next
  }, [])

  const enqueue = useCallback(
    (actor: number, files: File[]) => {
      if (!files.length) return
      const signal = controller.current.signal
      pending.current += files.length
      setCollapsed(false)
      // 最多 5 张并发上传；Canvas 解码仍保持串行，避免同时分配多张大图画布。
      for (const file of files) {
        const id = ++sequence.current
        set((all) => [...all, { id, name: file.name, percent: 0 }])
        let stage: UploadStage = 'process'
        function update(percent: number, next: UploadStage) {
          stage = next
          set((all) =>
            all.map((j) => (j.id === id ? { ...j, percent, stage: next } : j)),
          )
        }
        queue.current.push(async () => {
          try {
            if (signal.aborted) return
            update(10, 'process')
            const { blob, hash, thumb } = await decodeSerial(file, signal)
            await api.upload(actor, blob, hash, update, signal, thumb)
            update(100, 'confirm')
            succeeded.current++
          } catch (e) {
            if (signal.aborted || (e instanceof Error && e.name === 'AbortError'))
              return
            const issue = uploadIssue(stage, e)
            set((all) => all.map((j) => (j.id === id ? { ...j, issue } : j)))
          } finally {
            pending.current = Math.max(0, pending.current - 1)
            if (pending.current === 0 && succeeded.current > 0) {
              succeeded.current = 0
              for (const key of ['images', 'actors', 'overview'])
                void client.invalidateQueries({ queryKey: [key] })
            }
          }
        })
      }
      pump()
    },
    [decodeSerial, pump],
  )

  const openUpload = useCallback((actorId?: number, initialFiles?: File[]) => {
    setModal((prev) => ({
      open: true,
      nonce: prev.nonce + 1,
      actorId,
      initialFiles,
    }))
  }, [])

  const ctx = useMemo<UploadContextValue>(
    () => ({ enqueue, openUpload }),
    [enqueue, openUpload],
  )

  const uploadPresence = usePresence(modal.open, 220)
  const queuePresence = usePresence(jobs.length > 0, 200)
  const lastJobsRef = useRef<Job[]>([])
  if (jobs.length > 0) lastJobsRef.current = jobs
  const displayJobs = jobs.length > 0 ? jobs : lastJobsRef.current
  const skipped = displayJobs.filter((j) => j.issue?.skipped).length
  const failed = displayJobs.filter((j) => j.issue && !j.issue.skipped).length
  const finished = displayJobs.filter((j) => j.percent === 100 || j.issue).length

  return (
    <UploadContext.Provider value={ctx}>
      {children}
      {uploadPresence.mounted && (
        <UploadModal
          key={modal.nonce}
          open={modal.open}
          defaultActor={modal.actorId || ''}
          initialFiles={modal.initialFiles}
          onClose={() => setModal((prev) => ({ ...prev, open: false }))}
          onSubmit={(selectedActor, files) => {
            enqueue(selectedActor, files)
            setModal((prev) => ({ ...prev, open: false }))
          }}
        />
      )}
      {queuePresence.mounted && (
        <div
          className="queue holo-sheet fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-[18px] md:bottom-[18px] w-[min(90vw,340px)] max-h-[36vh] overflow-auto z-[22] !p-3.5"
          data-state={queuePresence.closing ? 'closed' : 'open'}
        >
          <div className="relative z-10 flex items-center justify-between gap-2">
            <button
              type="button"
              className="flex items-center gap-1.5 border-0 bg-transparent p-0 font-semibold text-left min-w-0 text-inherit cursor-pointer"
              onClick={() => setCollapsed((v) => !v)}
              aria-expanded={!collapsed}
            >
              {collapsed ? (
                <ChevronUp className="w-4 h-4 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 shrink-0" />
              )}
              <span className="flex flex-wrap gap-x-2 gap-y-1 text-xs" aria-live="polite">
                <span>上传队列 · {finished}/{displayJobs.length}</span>
                {(skipped > 0 || failed > 0) && (
                  <span className="flex gap-2 font-normal">
                    {skipped > 0 && <span>跳过 {skipped}</span>}
                    {failed > 0 && <span className="text-[var(--danger)]">失败 {failed}</span>}
                  </span>
                )}
              </span>
            </button>
            <button
              type="button"
              className="wire-btn shrink-0 text-[11px] py-1 px-2"
              onClick={() =>
                set((all) => all.filter((j) => !j.issue && j.percent < 100))
              }
            >
              清除已结束
            </button>
          </div>
          <div
            className="collapse-panel relative z-10"
            data-open={!collapsed}
          >
            <div className="min-h-0 overflow-hidden">
              <div className="mt-3 grid gap-2.5 max-h-60 overflow-y-auto no-scrollbar">
                {displayJobs.map((j) => {
                  const isDone = j.percent === 100
                  const issue = j.issue
                  const status = isDone
                    ? '已上传'
                    : j.stage
                      ? `${uploadStages[j.stage]} ${j.percent}%`
                      : '等待中'
                  return (
                    <div key={j.id} className="grid min-w-0 gap-1">
                      <div className="flex items-center gap-1.5 text-xs min-w-0">
                        {issue?.skipped ? (
                          <SkipForward className="size-3.5 text-[var(--fg-soft)]" />
                        ) : issue ? (
                          <AlertCircle className="w-3.5 h-3.5 shrink-0 text-[var(--danger)]" />
                        ) : isDone ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-300" />
                        ) : (
                          <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin opacity-85" />
                        )}
                        <span className="truncate flex-1" title={j.name}>
                          {j.name}
                        </span>
                        <span className={`shrink-0 tabular-nums ${issue && !issue.skipped ? 'text-[var(--danger)]' : 'opacity-85'}`}>
                          {issue?.label ?? status}
                        </span>
                      </div>
                      {issue ? (
                        <p className="pl-5 text-xs leading-relaxed break-words text-[var(--fg-soft)]" role="status">
                          {issue.message}
                        </p>
                      ) : (
                        <ProgressBar value={j.percent} max={100} tone={isDone ? 'ok' : 'accent'} />
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </UploadContext.Provider>
  )
}

type StagedFile = {
  id: string
  file: File
  url: string
}

function makeStaged(files: File[]) {
  return files.map((file) => ({
    id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2)}`,
    file,
    url: URL.createObjectURL(file),
  }))
}

function UploadModal({
  open,
  defaultActor,
  initialFiles,
  onClose,
  onSubmit,
}: {
  open: boolean
  defaultActor: number | ''
  initialFiles?: File[]
  onClose: () => void
  onSubmit: (actor: number, files: File[]) => void
}) {
  const { actors, aliases } = useCatalog()
  const [selectedActor, setSelectedActor] = useState<number | ''>(defaultActor)
  const [staged, setStaged] = useState<StagedFile[]>(() => {
    const valid = (initialFiles ?? []).filter((f) => ACCEPTED_TYPES.has(f.type))
    return valid.length ? makeStaged(valid) : []
  })
  const [dragOver, setDragOver] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const stagedRef = useRef<StagedFile[]>([])
  stagedRef.current = staged

  const actorOptions = useMemo(() => {
    const aliasMap = new Map<number, string[]>()
    for (const al of aliases) {
      const list = aliasMap.get(al.target_voice_actor_id) ?? []
      list.push(al.alias_name)
      aliasMap.set(al.target_voice_actor_id, list)
    }
    return actors.map((a) => ({
      value: a.id,
      label: a.name,
      keywords: [a.description, ...(aliasMap.get(a.id) ?? [])]
        .filter(Boolean)
        .join(' '),
      hint: `${a.image_count} 张`,
    }))
  }, [actors, aliases])

  const addFiles = useCallback((incoming: FileList | File[]) => {
    const arr = Array.from(incoming)
    const valid = arr.filter((f) => ACCEPTED_TYPES.has(f.type))
    const skipped = arr.length - valid.length
    if (skipped > 0) {
      notify(`已忽略 ${skipped} 个不支持的文件（仅支持 JPG/PNG/WebP）`, 'info')
    }
    if (!valid.length) return
    setStaged((all) => [...all, ...makeStaged(valid)])
  }, [])

  function removeFile(id: string) {
    setStaged((all) => {
      const target = all.find((x) => x.id === id)
      if (target) URL.revokeObjectURL(target.url)
      return all.filter((x) => x.id !== id)
    })
  }

  useEffect(() => {
    return () => {
      for (const item of stagedRef.current) URL.revokeObjectURL(item.url)
    }
  }, [])

  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) =>
        ACCEPTED_TYPES.has(f.type),
      )
      if (files.length) {
        e.preventDefault()
        addFiles(files)
        notify(`已粘贴 ${files.length} 张图片`, 'info')
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [addFiles])

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setDragOver(false)
    if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files)
  }

  return (
    <Modal wide open={open} title="上传图片" close={onClose}>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (!selectedActor) {
            notify('请先选择声优', 'info')
            return
          }
          if (!staged.length) {
            notify('请先添加图片', 'info')
            return
          }
          onSubmit(
            selectedActor,
            staged.map((s) => s.file),
          )
        }}
      >
        <div className="grid gap-1.5">
          <span className="text-xs opacity-75">目标声优</span>
          <Combobox
            ariaLabel="选择声优"
            value={selectedActor}
            onChange={setSelectedActor}
            options={actorOptions}
            placeholder="搜索声优或别名…"
            emptyText="无匹配声优"
          />
        </div>

        <div
          role="button"
          tabIndex={0}
          className={
            'flex flex-col items-center justify-center gap-2 py-[26px] px-4 border-[1.25px] border-dashed rounded-[10px] text-center cursor-pointer transition-[border-color,background-color,color] duration-150 ' +
            (dragOver
              ? 'border-[var(--holo-red-border)] bg-[var(--holo-red-bg)] text-white'
              : 'border-[var(--pane-border)] bg-white/6 text-[var(--fg-soft)] hover:border-[var(--holo-red-border)] hover:bg-[var(--holo-red-bg)] hover:text-white')
          }
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              inputRef.current?.click()
            }
          }}
          onDragOver={(e) => {
            e.preventDefault()
            setDragOver(true)
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            hidden
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              if (e.target.files?.length) addFiles(e.target.files)
              e.target.value = ''
            }}
          />
          <ImagePlus className="w-7 h-7 opacity-80 mx-auto" />
          <div className="text-sm font-medium mt-2">
            点击选择、拖拽图片到此，或按{' '}
            <kbd className="inline-flex items-center justify-center text-[10px] font-mono leading-none px-1.5 py-[3px] rounded-[5px] border border-[var(--hairline)] bg-white/8 text-[var(--fg-soft)]">
              Ctrl+V
            </kbd>{' '}
            粘贴
          </div>
          <small className="opacity-70 block mt-1">
            支持 JPG / PNG / WebP · 自动压缩为 WebP（不超过 5 MiB）
          </small>
        </div>

        {staged.length > 0 && (
          <div className="grid gap-2">
            <div className="flex items-center justify-between text-xs opacity-80">
              <span>已选 {staged.length} 张图片</span>
              <button
                type="button"
                className="wire-btn text-[11px] py-1 px-2"
                onClick={() => {
                  for (const item of staged) URL.revokeObjectURL(item.url)
                  setStaged([])
                }}
              >
                清空
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 max-h-60 overflow-y-auto no-scrollbar">
              {staged.map((item) => (
                <div
                  key={item.id}
                  className="relative group rounded-lg overflow-hidden border border-white/25 bg-black/30"
                >
                  <img
                    src={item.url}
                    alt={item.file.name}
                    className="w-full h-24 object-cover block"
                  />
                  <button
                    type="button"
                    aria-label={'移除 ' + item.file.name}
                    className="absolute top-1.5 right-1.5 h-5 w-5 rounded-full bg-black/70 text-white p-0 border border-white/30 flex items-center justify-center cursor-pointer hover:bg-rose-500/80 transition-colors"
                    onClick={() => removeFile(item.id)}
                  >
                    <X className="w-3 h-3" />
                  </button>
                  <div className="px-2 py-1 text-[11px] leading-tight">
                    <div className="truncate" title={item.file.name}>
                      {item.file.name}
                    </div>
                    <div className="opacity-65 tabular-nums">
                      {formatSize(item.file.size)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="wire-btn" onClick={onClose}>
            取消
          </button>
          <button
            type="submit"
            className="wire-btn-red"
            disabled={!selectedActor || !staged.length}
          >
            开始上传{staged.length > 0 ? ` (${staged.length} 张)` : ''}
          </button>
        </div>
      </form>
    </Modal>
  )
}
