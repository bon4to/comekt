// Run with `npm test`.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hashOf, routeOf } from './route.ts'

test('a page survives the trip through the URL', () => {
  for (const r of [{ view: 'home' }, { view: 'search' }, { view: 'artists' }, { view: 'settings' }, { view: 'search', detail: { kind: 'artist', id: '136975' } }, { view: 'playlists', detail: { kind: 'playlist', id: '18446744073709550000' } }])
    assert.deepEqual(routeOf(hashOf(r)), r)
})

test('a fragment that names no page opens Home', () => {
  for (const h of ['', '#', '#token=abc', '#/nowhere', '#/constructor/artist/1']) assert.deepEqual(routeOf(h), { view: 'home' })
})

test('a detail needs a known kind and a numeric ID', () => {
  assert.deepEqual(routeOf('#/albums/album/12x'), { view: 'albums' })
  assert.deepEqual(routeOf('#/albums/song/12'), { view: 'albums' })
  assert.deepEqual(routeOf('#/search/album/12/extra'), { view: 'search', detail: { kind: 'album', id: '12' } })
})
