// Run with `npm test`. Node strips the types from image.ts itself.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { image } from './image.ts'

test('keeps the artwork the phone and iTunes send', () => {
  assert.equal(image('data:image/jpeg;base64,/9j/4AAQ+x='), 'data:image/jpeg;base64,/9j/4AAQ+x=')
  assert.equal(image('data:image/png;base64,iVBORw0K'), 'data:image/png;base64,iVBORw0K')
  assert.equal(image('https://is1-ssl.mzstatic.com/a/100x100bb.jpg'), 'https://is1-ssl.mzstatic.com/a/100x100bb.jpg')
})

test('drops anything else', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html;base64,PHNjcmlwdD4=', 'data:image/svg+xml;base64,PHN2Zz4=', 'http://x/y.jpg', 'https://evil.example/a.jpg', 'https://is1-ssl.mzstatic.com.evil.example/a.jpg', 'data:image/jpeg;base64,abc"onerror=x', 42, undefined]) {
    assert.equal(image(url), '', String(url))
  }
})
