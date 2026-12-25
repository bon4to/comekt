// Run with `npm test`.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { themeOf, themes } from './theme.ts'

test('System follows the OS', () => {
  assert.equal(themeOf('system', false).id, 'light')
  assert.equal(themeOf('system', true).id, 'dark')
})

test('a chosen theme ignores the OS', () => {
  for (const dark of [false, true]) {
    assert.equal(themeOf('light', dark).id, 'light')
    assert.equal(themeOf('dark', dark).id, 'dark')
  }
})

test('a choice no longer listed falls back to System', () => {
  for (const choice of ['', 'sepia']) assert.equal(themeOf(choice, true).id, 'dark')
})

test('every theme has its own id and a base Glisse knows', () => {
  const ids = themes.map((t) => t.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.ok(!ids.includes('system'))
  for (const t of themes) assert.ok(t.base === 'light' || t.base === 'dark')
})
