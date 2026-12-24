import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { combineSelection, intersects, rangeSelection, type SelectionMode } from './lib/gallerySelection'

type Drag = {
  pointer: number
  x: number
  y: number
  base: number[]
  mode: SelectionMode
  grid: HTMLDivElement
  clientX: number
  clientY: number
  frame?: number
  active: boolean
}

export function useGallerySelection(order: number[], enabled: boolean, resetKey: URLSearchParams) {
  const [selected, select] = useState<number[]>([])
  const anchor = useRef<number | undefined>(undefined)
  const drag = useRef<Drag | null>(null)
  const suppressClick = useRef(false)
  const [box, setBox] = useState<DOMRect>()

  function replace(ids: number[]) {
    anchor.current = ids.at(-1)
    select(ids)
  }

  function toggle(id: number, e: MouseEvent) {
    if (e.shiftKey && anchor.current !== undefined) {
      const range = rangeSelection(order, anchor.current, id)
      select(combineSelection(selected, range, e.ctrlKey || e.metaKey ? 'add' : 'replace'))
    } else {
      anchor.current = id
      select(combineSelection(selected, [id], 'toggle'))
    }
  }

  useEffect(() => {
    drag.current = null
    setBox(undefined)
    replace([])
    return () => { drag.current = null }
  }, [resetKey])

  useEffect(() => {
    if (!enabled) return
    function cancel() {
      const state = drag.current
      if (!state) return
      drag.current = null
      setBox(undefined)
      select(state.base)
    }
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || document.querySelector('[role="dialog"]')) return
      if (e.target instanceof HTMLElement &&
          (e.target.isContentEditable || e.target.closest('input, textarea, select, [aria-expanded="true"]'))) return
      if (e.key === 'Escape') {
        if (drag.current) cancel()
        else if (selected.length) replace([])
      } else if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'a' && !drag.current) {
        e.preventDefault()
        replace(order)
      }
    }
    window.addEventListener('keydown', key)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('blur', cancel)
    }
  }, [enabled, order, selected.length])

  function start(e: PointerEvent<HTMLDivElement>) {
    suppressClick.current = false
    if (!enabled || e.pointerType !== 'mouse' || e.button !== 0 || e.altKey) return
    // Capture on the original button so a stationary click still opens the photo.
    const target = (e.target as Element).closest('button') ?? e.currentTarget
    target.setPointerCapture(e.pointerId)
    const grid = e.currentTarget.getBoundingClientRect()
    drag.current = {
      pointer: e.pointerId,
      grid: e.currentTarget,
      clientX: e.clientX,
      clientY: e.clientY,
      x: e.clientX - grid.left,
      y: e.clientY - grid.top,
      base: selected,
      mode: e.ctrlKey || e.metaKey ? 'toggle' : e.shiftKey ? 'add' : 'replace',
      active: false,
    }
  }

  function update(e: PointerEvent<HTMLDivElement>) {
    const state = drag.current
    if (!state || state.pointer !== e.pointerId) return
    if (!state.active && Math.hypot(e.clientX - state.clientX, e.clientY - state.clientY) < 5) return
    state.active = true
    suppressClick.current = true
    state.clientX = e.clientX
    state.clientY = e.clientY
    if (state.frame === undefined) state.frame = requestAnimationFrame(() => paint(state))
  }

  function hitTest(state: Drag) {
    const grid = state.grid.getBoundingClientRect()
    const x = Math.max(0, Math.min(grid.width, state.clientX - grid.left))
    const y = Math.max(0, Math.min(grid.height, state.clientY - grid.top))
    const left = Math.min(state.x, x)
    const top = Math.min(state.y, y)
    const width = Math.abs(x - state.x)
    const height = Math.abs(y - state.y)
    const rect = new DOMRect(grid.left + left, grid.top + top, width, height)
    const hits: number[] = []
    for (const tile of state.grid.querySelectorAll<HTMLElement>('[data-photo-id]')) {
      if (intersects(rect, tile.getBoundingClientRect())) hits.push(Number(tile.dataset.photoId))
    }
    return {
      rect: new DOMRect(left, top, width, height),
      ids: combineSelection(state.base, hits, state.mode),
    }
  }

  function paint(state: Drag) {
    if (drag.current !== state) return
    state.frame = undefined
    const { rect, ids } = hitTest(state)
    setBox(rect)
    select(ids)
    const step = state.clientY < 72 ? -12 : state.clientY > window.innerHeight - 40 ? 12 : 0
    if (!step) return
    const before = window.scrollY
    window.scrollBy(0, step)
    if (before !== window.scrollY) state.frame = requestAnimationFrame(() => paint(state))
  }

  function finish(e: PointerEvent<HTMLDivElement>) {
    const state = drag.current
    if (!state || state.pointer !== e.pointerId) return
    if (state.active) {
      if (e.type === 'pointerup') {
        state.clientX = e.clientX
        state.clientY = e.clientY
        replace(hitTest(state).ids)
      } else select(state.base)
    }
    drag.current = null
    setBox(undefined)
  }

  return {
    selected, replace, toggle, box,
    handlers: {
      onPointerDown: start,
      onPointerMove: update,
      onPointerUp: finish,
      onLostPointerCapture: finish,
      onPointerCancel: finish,
      onClickCapture(e: MouseEvent) {
        if (suppressClick.current && e.detail > 0) {
          e.stopPropagation()
          e.preventDefault()
          suppressClick.current = false
        }
      },
    },
  }
}
