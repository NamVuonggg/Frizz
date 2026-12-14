// Frizz's clips: the lengths in src/lib/mascot.ts are what the files really last (the swap between two clips is timed by
// them, so a wrong length shows as a jump), and the next clip never repeats the last one.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const { load } = require('./load.cjs')
const { CLIPS, POOL, nextClip } = load('src/lib/mascot.ts')

const dir = path.resolve(__dirname, '../public/mascot')

/** Total length of an animated WebP in ms: the sum of the ANMF frame durations */
function webpLength(file) {
  const b = fs.readFileSync(file)
  assert.equal(b.toString('ascii', 0, 4), 'RIFF')
  assert.equal(b.toString('ascii', 8, 12), 'WEBP')
  let total = 0
  for (let at = 12; at + 8 <= b.length; ) {
    const size = b.readUInt32LE(at + 4)
    if (b.toString('ascii', at, at + 4) === 'ANMF') total += b.readUIntLE(at + 8 + 12, 3)
    at += 8 + size + (size % 2)
  }
  return total
}

for (const [name, ms] of Object.entries(CLIPS)) {
  test(`${name}.webp lasts ${ms} ms`, () => assert.equal(webpLength(path.join(dir, `${name}.webp`)), ms))
}

test('a still picture exists for reduced motion', () => assert.ok(fs.existsSync(path.join(dir, 'still.webp'))))

test('nextClip never repeats the last clip and stays in the pool', () => {
  for (const last of [undefined, ...Object.keys(CLIPS)]) {
    for (let i = 0; i < 50; i++) {
      const next = nextClip(last, () => i / 50)
      assert.notEqual(next, last)
      assert.ok(POOL.includes(next))
    }
  }
})
