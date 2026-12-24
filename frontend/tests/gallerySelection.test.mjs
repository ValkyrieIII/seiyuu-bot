import { test } from 'node:test'
import assert from 'node:assert/strict'
import { combineSelection, intersects, rangeSelection } from '../src/lib/gallerySelection.ts'

test('按图库展示顺序双向连选，起点丢失时只选目标', () => {
  const order = [56, 48, 29, 10]
  assert.deepEqual(rangeSelection(order, 48, 10), [48, 29, 10])
  assert.deepEqual(rangeSelection(order, 10, 48), [48, 29, 10])
  assert.deepEqual(rangeSelection(order, 22, 29), [29])
})

test('框选替换、追加和反选均以按下鼠标时的选择为准', () => {
  const base = [8, 7]
  assert.deepEqual(combineSelection(base, [7, 5], 'replace'), [7, 5])
  assert.deepEqual(combineSelection(base, [7, 5], 'add'), [8, 7, 5])
  assert.deepEqual(combineSelection(base, [7, 5], 'toggle'), [8, 5])
  assert.deepEqual(combineSelection(base, [], 'toggle'), [8, 7])
  assert.deepEqual(base, [8, 7])
})

test('框选按相交面积判断，支持水平拖动，贴边不选中', () => {
  const tile = { left: 10, top: 20, right: 80, bottom: 70 }
  assert.equal(intersects(tile, { left: 0, right: 11, top: 0, bottom: 21 }), true)
  assert.equal(intersects(tile, { left: 0, right: 10, top: 0, bottom: 21 }), false)
  assert.equal(intersects(tile, { left: 0, right: 100, top: 30, bottom: 30 }), true)
})
