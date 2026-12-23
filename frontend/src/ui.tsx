import { useEffect, useRef, useState, type ReactNode } from 'react'
import { QueryClient, QueryCache, useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { api } from './api'
export function notify(message: string) {
  window.dispatchEvent(new CustomEvent('toast', { detail: message }))
}
export function Toast() {
  const [message, set] = useState('')
  useEffect(() => {
    let timer: number
    function show(e: Event) {
      set((e as CustomEvent).detail)
      clearTimeout(timer)
      timer = window.setTimeout(() => set(''), 3300)
    }
    window.addEventListener('toast', show)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('toast', show)
    }
  }, [])
  return message ? (
    <div className="toast panel" role="status">
      {message}
    </div>
  ) : null
}
export const client = new QueryClient({
  queryCache: new QueryCache({
    onError: (e, q) => {
      if (q.queryKey[0] !== 'me') notify(e.message)
    },
  }),
  defaultOptions: { queries: { retry: false, staleTime: 15000 } },
})
export async function save(task: () => Promise<unknown>, done?: () => void) {
  try {
    await task()
    done?.()
    notify('操作成功')
  } catch (e) {
    notify((e as Error).message)
  } finally {
    void client.invalidateQueries()
  }
}
export function useCatalog() {
  const actors =
    useQuery({ queryKey: ['actors'], queryFn: api.actors }).data ?? []
  const aliases =
    useQuery({ queryKey: ['aliases'], queryFn: api.aliases }).data ?? []
  function search(value: string) {
    const term = value.trim().toLowerCase()
    const matches = new Set(
      aliases
        .filter((a) => a.alias_name.toLowerCase().includes(term))
        .map((a) => a.target_voice_actor_id),
    )
    return actors.filter(
      (a) => matches.has(a.id) || a.name.toLowerCase().includes(term),
    )
  }
  return { actors, aliases, search }
}
export function Modal({
  title,
  close,
  children,
  wide = false,
  initialFocus = 'first-field',
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
  initialFocus?: 'dialog' | 'first-field'
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement
    const el = ref.current!
    if (initialFocus === 'dialog') el.focus()
    else el.querySelector<HTMLElement>('input:not(:disabled),select')?.focus()
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') close()
      if (e.key === 'Tab') {
        const nodes = el.querySelectorAll<HTMLElement>(
          'input:not(:disabled),button:not(:disabled),select,a',
        )
        const first = nodes[0],
          last = nodes[nodes.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          last.focus()
          e.preventDefault()
        } else if (!e.shiftKey && document.activeElement === last) {
          first.focus()
          e.preventDefault()
        }
      }
    }
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      prev?.focus()
    }
  }, [])
  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        ref={ref}
        className={'panel modal ' + (wide ? 'wide' : '')}
      >
        <div className="row mb-4">
          <h2>{title}</h2>
          <button onClick={close} aria-label="关闭">
            <X />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
export const field = (form: FormData, key: string) =>
  String(form.get(key) ?? '')
