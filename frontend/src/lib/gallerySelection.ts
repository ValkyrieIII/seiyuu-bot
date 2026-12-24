export type SelectionMode = 'replace' | 'add' | 'toggle'

export function combineSelection(base: number[], hits: number[], mode: SelectionMode) {
  if (mode === 'replace') return hits
  const next = new Set(base)
  for (const id of hits) {
    if (mode === 'toggle' && next.has(id)) next.delete(id)
    else next.add(id)
  }
  return [...next]
}

export function rangeSelection(order: number[], anchor: number | undefined, id: number) {
  const start = anchor === undefined ? -1 : order.indexOf(anchor)
  const end = order.indexOf(id)
  if (start < 0 || end < 0) return [id]
  return order.slice(Math.min(start, end), Math.max(start, end) + 1)
}

type Box = { left: number; right: number; top: number; bottom: number }

export function intersects(a: Box, b: Box) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}
