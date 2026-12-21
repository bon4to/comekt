// Run with `npm test`. Node strips the types from paged.ts itself.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { complete, join } from './paged.ts'

test('joins pages in order', () => {
  let l = join(undefined, 0, [1, 2], 5)
  assert.equal(complete(l), false)
  l = join(l, 2, [3, 4], 5)
  l = join(l, 4, [5], 5)
  assert.deepEqual(l, { items: [1, 2, 3, 4, 5], total: 5 })
  assert.equal(complete(l), true)
})

test('a first page starts again; a page out of order is dropped', () => {
  const l = join(join(undefined, 0, [1, 2], 4), 2, [3], 4)
  assert.deepEqual(join(l, 0, [9], 1), { items: [9], total: 1 })
  assert.equal(join(l, 5, [7], 9), l)
  assert.equal(join(undefined, 2, [3], 4), undefined)
})

test('an empty list is complete', () => {
  assert.equal(complete(join(undefined, 0, [], 0)), true)
  assert.equal(complete(undefined), false)
})
