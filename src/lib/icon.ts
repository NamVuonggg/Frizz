/**
 * The toolbar icon: Frizz's own picture, with a green dot in its lower right corner while Frizz is watching (`watchStatus`),
 * without it otherwise. Drawn in the service worker (OffscreenCanvas) from the packaged icons, so there is one set of pictures.
 */

export const ICON_SIZES = [16, 32] as const
/** The dot's own green: Pomorio's accent, lighter than the page's so it still reads on a dark toolbar */
export const DOT_COLOR = '#22c55e'

/** Where the dot goes on an icon `size` px wide: centre and radius, kept inside the picture */
export function dotGeometry(size: number): { x: number; y: number; r: number } {
  const r = Math.max(2.5, size * 0.22)
  return { x: size - r - 1.5, y: size - r - 1.5, r } // 1.5: the dot, and the 1 px edge round it, stay inside
}

/** The packaged icon, with or without the dot, as the pixels `chrome.action.setIcon` takes */
export async function renderIcon(size: number, dot: boolean): Promise<ImageData> {
  const blob = await (await fetch(chrome.runtime.getURL(`icons/${size}.png`))).blob()
  const bitmap = await createImageBitmap(blob)
  const canvas = new OffscreenCanvas(size, size)
  const g = canvas.getContext('2d')!
  g.drawImage(bitmap, 0, 0, size, size)
  if (dot) {
    const { x, y, r } = dotGeometry(size)
    g.beginPath()
    g.arc(x, y, r + 1, 0, Math.PI * 2) // a thin ring in the toolbar's own colours would need its theme; a dark edge reads on both
    g.fillStyle = 'rgba(0,0,0,0.45)'
    g.fill()
    g.beginPath()
    g.arc(x, y, r, 0, Math.PI * 2)
    g.fillStyle = DOT_COLOR
    g.fill()
  }
  return g.getImageData(0, 0, size, size)
}

export async function setToolbarIcon(dot: boolean): Promise<void> {
  const imageData: Record<number, ImageData> = {}
  for (const size of ICON_SIZES) imageData[size] = await renderIcon(size, dot)
  await chrome.action.setIcon({ imageData })
}
