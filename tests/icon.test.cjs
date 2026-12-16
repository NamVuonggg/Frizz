// The toolbar icon's green dot: where it goes (inside the picture, in the lower right, big enough to see at 16 px).
// What it looks like in the real toolbar is checked in options.browser.test.cjs (pixels drawn by the service worker).
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { load } = require('./load.cjs')
const { dotGeometry, ICON_SIZES, DOT_COLOR } = load('src/lib/icon.ts')

test('the dot sits inside the icon, in the lower right, at both toolbar sizes', () => {
  assert.deepEqual([...ICON_SIZES], [16, 32])
  for (const size of ICON_SIZES) {
    const { x, y, r } = dotGeometry(size)
    assert.ok(x - r - 1 >= 0 && x + r + 1 <= size, `${size}: inside, with its edge`)
    assert.ok(y - r - 1 >= 0 && y + r + 1 <= size, `${size}: inside, with its edge`)
    assert.ok(x > size / 2 && y > size / 2, `${size}: lower right`)
    assert.ok(r >= 2.5, `${size}: at least 5 px across`)
  }
})

test('the dot is green', () => {
  assert.match(DOT_COLOR, /^#[0-9a-f]{6}$/)
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(DOT_COLOR.slice(i, i + 2), 16))
  assert.ok(g > r && g > b)
})
