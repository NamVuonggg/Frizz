/**
 * Frizz's clips (`src/assets/frizz/*.webp`, 160 px lossy animated WebP made with `img2webp -lossy -q 85` from the artist's
 * 512 px GIFs): each starts and ends on the same resting face, so one can follow another unseen. Lengths in milliseconds;
 * `tests/mascot.test.cjs` checks them against the files.
 */
export const CLIPS = { blink: 3600, look: 3400, curious: 2680, happy: 2320 } as const
export type ClipName = keyof typeof CLIPS
export const POOL: readonly ClipName[] = ['blink', 'look', 'curious']

/** The next clip: any other than the last one (`happy` is not in the pool: it is the cheer after a successful test) */
export function nextClip(last?: ClipName, random: () => number = Math.random): ClipName {
  const others = POOL.filter((c) => c !== last)
  return others[Math.min(others.length - 1, Math.floor(random() * others.length))]!
}
