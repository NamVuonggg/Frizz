/**
 * Copy text for the person to paste themselves, when a site's box would not take an insertion. It runs from the press on
 * "Use this" (a user gesture). The async clipboard API can wait on a permission prompt that never comes (a headless or
 * locked-down browser), so it is given a second; then the old `execCommand('copy')` through a throw-away textarea.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    const done = await Promise.race([
      navigator.clipboard.writeText(text).then(() => true, () => false),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1000)),
    ])
    if (done) return true
  } catch { /* no async clipboard here */ }
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('data-frizz', '')
  area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none'
  const before = document.activeElement as HTMLElement | null
  document.documentElement.append(area)
  area.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch { /* refused */ }
  area.remove()
  before?.focus()
  return ok
}
