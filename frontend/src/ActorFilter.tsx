import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Search, X } from 'lucide-react'
import type { useCatalog } from './ui'

type Props = {
  catalog: ReturnType<typeof useCatalog>
  ids: number[]
  onChange: (ids: number[]) => void
  legacyTerm?: string
}

export function ActorFilter({ catalog, ids, onChange, legacyTerm }: Props) {
  const [open, setOpen] = useState(false)
  const [term, setTerm] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const { actors, search, isLoading, isError } = catalog
  const options = search(term)
  const remove = (id: number) => onChange(ids.filter((value) => value !== id))

  useEffect(() => {
    if (!open) return
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  return (
    <div
      ref={root}
      className="md:relative w-full min-w-0 md:flex-1 md:max-w-xs"
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
          setOpen(false)
      }}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          setOpen(false)
          trigger.current?.focus()
        }
      }}
    >
      <div className="relative">
        <button
          ref={trigger}
          type="button"
          aria-label="筛选声优"
          aria-expanded={open}
          className="w-full h-9 text-[var(--fg-dim)]"
          onClick={() => {
            setTerm('')
            setOpen(!open)
          }}
        >
          <Search className={ids.length ? "size-3.5 max-md:invisible" : "size-3.5"} />
          {!ids.length && <span className="truncate">{legacyTerm || '搜索或选择声优'}</span>}
          <ChevronDown className={'ml-auto size-4 transition-transform ' + (open ? 'rotate-180' : '')} />
        </button>
        {ids.length > 0 && (
          <div className="absolute inset-y-0 left-2 md:left-8 right-8 flex items-center gap-1 pointer-events-none">
            {ids.slice(0, 2).map((id) => {
              const name = actors.find((a) => a.id === id)?.name ?? String(id)
              return (
                <span
                  key={id}
                  className="flex min-w-0 items-center rounded-full pl-2 text-xs bg-[var(--nav-active-bg)] border border-[var(--nav-active-border)] text-white"
                >
                  <span className="truncate">{name}</span>
                  <button
                    type="button"
                    aria-label={'移除' + name}
                    className="pointer-events-auto shrink-0 size-6 justify-center rounded-full p-0 border-0 bg-transparent text-white"
                    onClick={() => remove(id)}
                  >
                    <X className="size-3" />
                  </button>
                </span>
              )
            })}
            {ids.length > 2 && <span className="shrink-0 text-xs pl-1">+{ids.length - 2}</span>}
          </div>
        )}
      </div>
      {open && (
        <div className="absolute inset-x-0 z-10 top-9 md:top-full mt-2 rounded-xl border border-[var(--pane-border)] bg-[var(--menu-bg)] backdrop-blur-xl shadow-xl p-2">
          <input
            autoFocus
            aria-label="搜索声优或别名"
            placeholder="搜索声优或别名"
            className="w-full mb-1.5"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
          <div role="group" aria-label="声优列表" className="max-h-[min(18rem,40dvh)] overflow-y-auto overscroll-contain">
            {options.map((a) => {
              const checked = ids.includes(a.id)
              return (
                <button
                  key={a.id}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  className="w-full h-9 bg-transparent border-0 gap-2.5 hover:bg-[var(--menu-hover)] aria-checked:bg-[var(--panel-tint)]"
                  onClick={() => checked ? remove(a.id) : onChange([...ids, a.id])}
                >
                  <span className={'size-4 shrink-0 rounded border grid place-items-center ' +
                    (checked ? 'bg-[var(--accent)] border-transparent text-white' : 'border-[var(--fg-dim)]')}>
                    {checked && <Check className="size-3" strokeWidth={3} />}
                  </span>
                  <span className="truncate">{a.name}</span>
                  <span className="ml-auto text-xs tabular-nums text-[var(--fg-soft)]" title="已生效图片">{a.image_count}</span>
                </button>
              )
            })}
            {!options.length && (
              <p className="text-center py-5 text-[var(--fg-soft)]">
                {isLoading ? '加载中…' : isError ? '声优加载失败' : '没有匹配的声优'}
              </p>
            )}
          </div>
          <div className="mt-1 pt-2 px-1 flex-wrap gap-1 border-t border-[var(--hairline)] flex items-center justify-between text-xs">
            <span aria-live="polite">已选 {ids.length} 位</span>
            <span className="text-[var(--fg-dim)]">仅计已生效图片</span>
            <button
              type="button"
              className="border-0 bg-transparent text-[var(--link)]"
              disabled={!ids.length && !legacyTerm}
              onClick={() => onChange([])}
            >
              清空选择
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
