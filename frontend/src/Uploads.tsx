import {
  createContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { api } from './api'
import { client } from './ui'
import { processImage } from './lib/imageProcessor'
export const UploadContext = createContext<
  (actor: number, files: File[]) => void
>(() => {})
type Job = { id: number; name: string; percent: number; error?: string }
export function Uploads({ children }: { children: ReactNode }) {
  const [jobs, set] = useState<Job[]>([])
  const sequence = useRef(0),
    queue = useRef(Promise.resolve()),
    controller = useRef(new AbortController())
  useEffect(() => () => controller.current.abort(), [])
  function enqueue(actor: number, files: File[]) {
    const signal = controller.current.signal
    // 串行解码，避免批量上传时同时分配多张大图的画布。
    for (const file of files) {
      const id = ++sequence.current
      set((all) => [...all, { id, name: file.name, percent: 0 }])
      function update(percent: number, error?: string) {
        set((all) =>
          all.map((j) => (j.id === id ? { ...j, percent, error } : j)),
        )
      }
      queue.current = queue.current.then(async () => {
        if (signal.aborted) return
        try {
          update(10)
          const { blob, hash } = await processImage(file)
          await api.upload(actor, blob, hash, update, signal)
          update(100)
          for (const key of ['images', 'actors', 'overview'])
            void client.invalidateQueries({ queryKey: [key] })
        } catch (e) {
          update(0, (e as Error).message)
        }
      })
    }
  }
  return (
    <UploadContext.Provider value={enqueue}>
      {children}
      {jobs.length > 0 && (
        <div className="queue panel">
          <div className="row">
            <b>上传队列</b>
            <button
              onClick={() =>
                set((all) => all.filter((j) => !j.error && j.percent < 100))
              }
            >
              清除已结束
            </button>
          </div>
          {jobs.map((j) => (
            <div key={j.id} className="mt-3 break-all">
              {j.name} · {j.error || j.percent + '%'}
              <progress className="block w-full" value={j.percent} max={100} />
            </div>
          ))}
        </div>
      )}
    </UploadContext.Provider>
  )
}
