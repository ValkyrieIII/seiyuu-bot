import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { QueryClient, QueryCache, useQuery } from '@tanstack/react-query'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  Info,
  Search,
  X,
} from 'lucide-react'
import { api } from './api'
import type { Role } from './api/types'

export const roleLabels: Record<Role, string> = {
  admin: '管理员',
  trusted: '协作者',
  contributor: '投稿者',
}

export type ToastTone = 'success' | 'error' | 'info'
type ToastItem = {
  id: number
  message: string
  tone: ToastTone
  closing?: boolean
}
let toastSeq = 0

export function usePresence(
  open: boolean,
  duration = 200,
): { mounted: boolean; closing: boolean } {
  const [mounted, setMounted] = useState(open)
  const [closing, setClosing] = useState(false)
  useEffect(() => {
    if (open) {
      setMounted(true)
      setClosing(false)
      return
    }
    if (!mounted) return
    setClosing(true)
    const timer = window.setTimeout(() => {
      setMounted(false)
      setClosing(false)
    }, duration)
    return () => clearTimeout(timer)
  }, [open, mounted, duration])
  return { mounted, closing }
}

export function notify(message: string, tone: ToastTone = 'info') {
  window.dispatchEvent(
    new CustomEvent<Omit<ToastItem, 'id'>>('toast', {
      detail: { message, tone },
    }),
  )
}

export function Toast() {
  const [items, setItems] = useState<ToastItem[]>([])
  const timersRef = useRef(new Map<number, number>())
  const exitTimersRef = useRef(new Map<number, number>())
  function dismiss(id: number) {
    const timer = timersRef.current.get(id)
    if (timer) {
      clearTimeout(timer)
      timersRef.current.delete(id)
    }
    if (exitTimersRef.current.has(id)) return
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, closing: true } : item)),
    )
    exitTimersRef.current.set(
      id,
      window.setTimeout(() => {
        exitTimersRef.current.delete(id)
        setItems((prev) => prev.filter((item) => item.id !== id))
      }, 200),
    )
  }
  useEffect(() => {
    const timers = timersRef.current
    const exitTimers = exitTimersRef.current
    function show(e: Event) {
      const detail = (
        e as CustomEvent<string | { message: string; tone?: ToastTone }>
      ).detail
      const message = typeof detail === 'string' ? detail : detail.message
      const tone: ToastTone =
        typeof detail === 'string' ? 'info' : (detail.tone ?? 'info')
      const id = ++toastSeq
      setItems((prev) => {
        const next = [...prev, { id, message, tone }]
        if (next.length > 4) {
          for (const removed of next.slice(0, next.length - 4)) {
            const t = timers.get(removed.id)
            if (t) {
              clearTimeout(t)
              timers.delete(removed.id)
            }
            const et = exitTimers.get(removed.id)
            if (et) {
              clearTimeout(et)
              exitTimers.delete(removed.id)
            }
          }
          return next.slice(-4)
        }
        return next
      })
      timers.set(
        id,
        window.setTimeout(() => dismiss(id), 3200),
      )
    }
    window.addEventListener('toast', show)
    return () => {
      window.removeEventListener('toast', show)
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
      for (const timer of exitTimers.values()) clearTimeout(timer)
      exitTimers.clear()
    }
  }, [])
  if (!items.length) return null
  return (
    <div
      className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] flex flex-col items-center gap-2 pointer-events-none w-[min(92vw,420px)]"
      role="status"
      aria-live="polite"
    >
      {items.map((item) => {
        const Icon =
          item.tone === 'success'
            ? CheckCircle2
            : item.tone === 'error'
              ? AlertCircle
              : Info
        const iconColor =
          item.tone === 'success'
            ? 'text-[var(--ok)]'
            : item.tone === 'error'
              ? 'text-white'
              : 'text-[var(--lemon)]'
        return (
          <div
            key={item.id}
            data-state={item.closing ? 'closed' : 'open'}
            className={`toast flex items-center gap-2.5 py-[9px] px-3 rounded-[10px] pointer-events-auto max-w-full ${item.tone === 'error' ? 'holo-red' : 'holo-sheet'}`}
          >
            <Icon className={iconColor} />
            <span className="text-[13px] break-words">{item.message}</span>
            <button
              type="button"
              className="border-0 bg-transparent p-0.5 text-[var(--fg-soft)] ml-auto"
              aria-label="关闭通知"
              onClick={() => dismiss(item.id)}
            >
              <X className="!w-3.5 !h-3.5" />
            </button>
          </div>
        )
      })}
    </div>
  )
}

export const client = new QueryClient({
  queryCache: new QueryCache({
    onError: (e, q) => {
      if (q.queryKey[0] !== 'me') notify(e.message, 'error')
    },
  }),
  defaultOptions: { queries: { retry: false, staleTime: 15000 } },
})

export async function save(
  task: () => Promise<unknown>,
  done?: () => void,
  keys?: string[],
) {
  try {
    await task()
    done?.()
    if (keys) {
      for (const k of keys) void client.invalidateQueries({ queryKey: [k] })
    } else {
      void client.invalidateQueries()
    }
    notify('操作成功', 'success')
  } catch (e) {
    notify((e as Error).message, 'error')
  }
}

export function useCatalog() {
  const actorsQuery = useQuery({ queryKey: ['actors'], queryFn: api.actors })
  const aliasesQuery = useQuery({ queryKey: ['aliases'], queryFn: api.aliases })
  const actors = actorsQuery.data ?? []
  const aliases = aliasesQuery.data ?? []
  const isLoading = actorsQuery.isLoading || aliasesQuery.isLoading
  const isError = actorsQuery.isError || aliasesQuery.isError
  function search(value: string) {
    const term = value.trim().toLowerCase()
    if (!term) return actors
    const matches = new Set(
      aliases
        .filter((a) => a.alias_name.toLowerCase().includes(term))
        .map((a) => a.target_voice_actor_id),
    )
    return actors.filter(
      (a) => matches.has(a.id) || a.name.toLowerCase().includes(term),
    )
  }
  return { actors, aliases, search, isLoading, isError }
}

const modalStack: symbol[] = []

export function Modal({
  title,
  close,
  children,
  wide = false,
  initialFocus = 'first-field',
  tone = 'default',
  open,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
  initialFocus?: 'dialog' | 'first-field'
  tone?: 'default' | 'red'
  open?: boolean
}) {
  const controlled = open !== undefined
  const isOpen = open ?? true
  const { mounted, closing } = usePresence(isOpen, 200)
  const [exiting, setExiting] = useState(false)
  const exitTimer = useRef<number | undefined>(undefined)
  const ref = useRef<HTMLDivElement>(null)
  const closeRef = useRef(close)
  closeRef.current = close
  const requestClose = () => {
    if (controlled) {
      closeRef.current()
      return
    }
    if (exitTimer.current !== undefined) return
    setExiting(true)
    exitTimer.current = window.setTimeout(() => {
      exitTimer.current = undefined
      closeRef.current()
    }, 180)
  }
  const requestCloseRef = useRef(requestClose)
  requestCloseRef.current = requestClose
  useEffect(
    () => () => {
      if (exitTimer.current !== undefined) {
        clearTimeout(exitTimer.current)
        exitTimer.current = undefined
      }
    },
    [],
  )
  useEffect(() => {
    if (!mounted || !isOpen) return
    setExiting(false)
    const token = Symbol('modal')
    modalStack.push(token)
    const prev = document.activeElement as HTMLElement
    const el = ref.current
    if (el) {
      if (initialFocus === 'dialog') el.focus()
      else el.querySelector<HTMLElement>('input:not(:disabled),select')?.focus()
    }
    function key(e: KeyboardEvent) {
      if (modalStack[modalStack.length - 1] !== token) return
      if (e.key === 'Escape') requestCloseRef.current()
      if (e.key === 'Tab' && el) {
        const nodes = el.querySelectorAll<HTMLElement>(
          'input:not(:disabled),button:not(:disabled),select,a',
        )
        const first = nodes[0],
          last = nodes[nodes.length - 1]
        if (!first || !last) return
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
      const idx = modalStack.indexOf(token)
      if (idx >= 0) modalStack.splice(idx, 1)
      document.removeEventListener('keydown', key)
      prev?.focus()
    }
  }, [mounted, isOpen, initialFocus])
  if (!mounted) return null
  const state = closing || exiting ? 'closed' : 'open'
  return (
    <div
      className="overlay fixed inset-0 bg-[var(--backdrop-bg)] backdrop-blur-[10px] grid place-items-center z-30 p-4"
      data-state={state}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-state={state}
        tabIndex={-1}
        ref={ref}
        className={
          (tone === 'red' ? 'holo-red' : 'holo-sheet') +
          ' modal max-h-[90dvh] overflow-auto !p-3.5 md:!p-5 ' +
          (wide ? 'w-[min(94vw,1080px)]' : 'w-[min(92vw,440px)]')
        }
      >
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2>{title}</h2>
          <button type="button" onClick={requestClose} aria-label="关闭">
            <X />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function ConfirmModal({
  title,
  description,
  confirmLabel = '确认',
  cancelLabel = '取消',
  danger = false,
  busy = false,
  open,
  onConfirm,
  onCancel,
}: {
  title: string
  description: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  busy?: boolean
  open?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <Modal
      title={title}
      open={open}
      close={onCancel}
      initialFocus="dialog"
      tone={danger ? 'red' : 'default'}
    >
      <p className="text-[var(--fg-soft)] text-[13px] leading-[1.6] mb-5">
        {description}
      </p>
      <div className="flex justify-end gap-2">
        <button type="button" className="wire-btn" disabled={busy} onClick={onCancel}>
          {cancelLabel}
        </button>
        <button
          type="button"
          disabled={busy}
          className="wire-btn-red"
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  )
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
}: {
  value: T
  onChange: (value: T) => void
  options: { value: T; label: string; count?: number; dotClass?: string }[]
  ariaLabel?: string
}) {
  return (
    <div
      className="inline-flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--pane-border)] bg-black/20 max-w-full overflow-x-auto"
      role="tablist"
      aria-label={ariaLabel}
    >
      {options.map((opt) => {
        const active = opt.value === value
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            className={
              'border rounded-[6px] py-1 px-2.5 text-xs gap-1.5 ' +
              (active
                ? 'bg-[var(--holo-red-bg)] border-[var(--holo-red-border)] text-white font-semibold'
                : 'border-transparent bg-transparent text-[var(--fg-dim)] hover:text-white hover:bg-white/8')
            }
            onClick={() => onChange(opt.value)}
          >
            {opt.dotClass && (
              <span
                className={`w-[7px] h-[7px] rounded-full shrink-0 ${opt.dotClass}`}
              />
            )}
            <span>{opt.label}</span>
            {typeof opt.count === 'number' && opt.count > 0 && (
              <span className="text-[11px] py-px px-1.5 rounded-full bg-[#ffee66]/22 text-[var(--lemon)] font-semibold">
                {opt.count}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

export function Select<T extends string>({
  value,
  onChange,
  options,
  placeholder = '请选择…',
  ariaLabel,
  disabled = false,
  className = '',
}: {
  value: T
  onChange: (value: T) => void
  options: { value: T; label: string; hint?: string }[]
  placeholder?: string
  ariaLabel?: string
  disabled?: boolean
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const { mounted: menuMounted, closing: menuClosing } = usePresence(open, 160)
  const [menuStyle, setMenuStyle] = useState<CSSProperties | undefined>()
  const rootRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const activeOption = options.find((o) => o.value === value)
  useLayoutEffect(() => {
    if (!open || !rootRef.current) return
    const rect = rootRef.current.getBoundingClientRect()
    const width = Math.max(rect.width, 160)
    const maxLeft = Math.max(8, window.innerWidth - width - 8)
    const left = Math.max(8, Math.min(rect.left, maxLeft))
    const spaceBelow = window.innerHeight - rect.bottom
    const flipUp = spaceBelow < 260 && rect.top > spaceBelow
    setMenuStyle(
      flipUp
        ? {
            position: 'fixed',
            left,
            width,
            right: 'auto',
            top: 'auto',
            bottom: window.innerHeight - rect.top + 5,
            zIndex: 60,
          }
        : {
            position: 'fixed',
            left,
            width,
            right: 'auto',
            top: rect.bottom + 5,
            zIndex: 60,
          },
    )
  }, [open])
  useEffect(() => {
    if (!open) return
    function onDown(e: MouseEvent) {
      const target = e.target as Node
      if (!rootRef.current?.contains(target) && !menuRef.current?.contains(target))
        setOpen(false)
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        setOpen(false)
      }
    }
    function onScroll(e: Event) {
      if (menuRef.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    function onResize() {
      setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [open])
  return (
    <div ref={rootRef} className={'relative min-w-0 ' + className}>
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="w-full justify-between gap-2 bg-[var(--input-bg)] border border-[var(--pane-border)] text-[var(--fg)]"
        onClick={() => setOpen((o) => !o)}
      >
        <span className={activeOption ? '' : 'text-[var(--fg-dim)]'}>
          {activeOption?.label ?? placeholder}
        </span>
        <ChevronDown
          className={
            'text-[var(--fg-dim)] !w-3.5 !h-3.5 transition-transform duration-150 ' +
            (open ? 'rotate-180' : '')
          }
        />
      </button>
      {menuMounted &&
        createPortal(
          <div
            ref={menuRef}
            className="dropdown-menu absolute top-[calc(100%+5px)] left-0 right-0 min-w-[160px] max-h-[260px] overflow-y-auto z-[45] p-[5px] rounded-[10px] border border-[var(--pane-border)] bg-[var(--menu-bg)] text-[var(--fg)] backdrop-blur-[14px] backdrop-saturate-[130%]"
            data-state={menuClosing ? 'closed' : 'open'}
            role="listbox"
            aria-label={ariaLabel}
            style={menuStyle}
          >
            {options.map((opt) => {
              const active = opt.value === value
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={
                    'w-full border py-[7px] px-2.5 rounded-[7px] justify-between text-left text-[13px] ' +
                    (active
                      ? 'bg-[var(--holo-red-bg)] border-[var(--holo-red-border)] text-white'
                      : 'border-transparent bg-transparent text-[var(--fg)] hover:bg-[var(--menu-hover)]')
                  }
                  onClick={() => {
                    onChange(opt.value)
                    setOpen(false)
                  }}
                >
                  <span className="flex flex-col items-start min-w-0 overflow-hidden text-ellipsis">
                    <span>{opt.label}</span>
                    {opt.hint && <small>{opt.hint}</small>}
                  </span>
                  {active && (
                    <Check className="!w-3.5 !h-3.5 text-[var(--lemon)]" />
                  )}
                </button>
              )
            })}
          </div>,
          document.body,
        )}
    </div>
  )
}

export function Combobox({
  value,
  onChange,
  options,
  placeholder = '搜索并选择…',
  emptyText = '无匹配项',
  ariaLabel,
}: {
  value: number | ''
  onChange: (value: number) => void
  options: { value: number; label: string; keywords?: string; hint?: string }[]
  placeholder?: string
  emptyText?: string
  ariaLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const { mounted: menuMounted, closing: menuClosing } = usePresence(open, 160)
  const [query, setQuery] = useState('')
  const [highlight, setHighlight] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const selected = options.find((o) => o.value === value)
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase()
    if (!term) return options
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(term) ||
        (o.keywords && o.keywords.toLowerCase().includes(term)),
    )
  }, [options, query])
  useEffect(() => {
    setHighlight(0)
  }, [query, open])
  useEffect(() => {
    if (!open) return
    function onDown(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false)
        setQuery('')
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        setOpen(false)
        setQuery('')
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])
  function choose(opt: { value: number }) {
    onChange(opt.value)
    setOpen(false)
    setQuery('')
  }
  return (
    <div ref={rootRef} className="relative min-w-0">
      <div className="relative flex items-center">
        <Search className="absolute left-2.5 !w-3.5 !h-3.5 text-[var(--fg-dim)] pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          placeholder={selected ? selected.label : placeholder}
          value={open ? query : (selected?.label ?? '')}
          className="w-full !pl-8 !pr-[30px]"
          onFocus={() => {
            setOpen(true)
            setQuery('')
          }}
          onChange={(e) => {
            setQuery(e.target.value)
            if (!open) setOpen(true)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              if (!open) setOpen(true)
              else
                setHighlight((h) =>
                  filtered.length ? (h + 1) % filtered.length : 0,
                )
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              if (!open) setOpen(true)
              else
                setHighlight((h) =>
                  filtered.length
                    ? (h - 1 + filtered.length) % filtered.length
                    : 0,
                )
            } else if (e.key === 'Enter' && open && filtered[highlight]) {
              e.preventDefault()
              choose(filtered[highlight])
            }
          }}
        />
        <ChevronDown
          className={
            'absolute right-2.5 pointer-events-none text-[var(--fg-dim)] !w-3.5 !h-3.5 transition-transform duration-150 ' +
            (open ? 'rotate-180' : '')
          }
        />
      </div>
      {menuMounted && (
        <div
          className="dropdown-menu absolute top-[calc(100%+5px)] left-0 right-0 min-w-[160px] max-h-[260px] overflow-y-auto z-[45] p-[5px] rounded-[10px] border border-[var(--pane-border)] bg-[var(--menu-bg)] text-[var(--fg)] backdrop-blur-[14px] backdrop-saturate-[130%]"
          data-state={menuClosing ? 'closed' : 'open'}
          role="listbox"
          aria-label={ariaLabel}
        >
          {filtered.length ? (
            filtered.map((opt, idx) => {
              const active = opt.value === value
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={
                    'w-full border py-[7px] px-2.5 rounded-[7px] justify-between text-left text-[13px] ' +
                    (active
                      ? 'bg-[var(--holo-red-bg)] border-[var(--holo-red-border)] text-white'
                      : idx === highlight
                        ? 'border-transparent bg-[var(--menu-hover)] text-[var(--fg)]'
                        : 'border-transparent bg-transparent text-[var(--fg)] hover:bg-[var(--menu-hover)]')
                  }
                  onMouseEnter={() => setHighlight(idx)}
                  onClick={() => choose(opt)}
                >
                  <span className="flex flex-col items-start min-w-0 overflow-hidden text-ellipsis">
                    <span>{opt.label}</span>
                    {opt.hint && <small>{opt.hint}</small>}
                  </span>
                  {active && (
                    <Check className="!w-3.5 !h-3.5 text-[var(--lemon)]" />
                  )}
                </button>
              )
            })
          ) : (
            <div className="py-3.5 px-2.5 text-center text-[var(--fg-dim)] text-xs">
              {emptyText}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={
        'switch border-0 !bg-transparent p-0.5 gap-2 ' +
        (checked ? 'checked' : '')
      }
      onClick={() => onChange(!checked)}
    >
      <span className="switch-track relative inline-flex items-center w-[34px] h-[19px] rounded-full border border-[var(--pane-border)] bg-white/10 shrink-0">
        <span className="switch-thumb w-[13px] h-[13px] rounded-full bg-white" />
      </span>
      {label && (
        <span className="text-xs text-[var(--fg-soft)]">{label}</span>
      )}
    </button>
  )
}

export function ProgressBar({
  value,
  max = 100,
  tone = 'accent',
  className = '',
}: {
  value: number
  max?: number
  tone?: 'accent' | 'ok' | 'danger'
  className?: string
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0
  const fillBg =
    tone === 'ok'
      ? 'bg-[var(--ok)]'
      : tone === 'danger'
        ? 'bg-[var(--accent)]'
        : 'bg-white/88'
  return (
    <div
      className={
        'w-full h-1.5 rounded-full border border-white/24 bg-white/8 overflow-hidden ' +
        className
      }
      role="progressbar"
      aria-valuenow={Math.round(value)}
      aria-valuemin={0}
      aria-valuemax={max}
    >
      <div
        className={`h-full rounded-full transition-[width] duration-300 ${fillBg}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  )
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={'skeleton ' + className} aria-hidden="true" />
}

export const field = (form: FormData, key: string) =>
  String(form.get(key) ?? '')
