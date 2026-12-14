// Before the first paint (extension pages allow no inline script): the theme chosen in Frizz's settings (src/lib/display.ts
// keeps it in localStorage), or the system's
;(function () {
  var theme = 'system'
  try { theme = JSON.parse(localStorage.getItem('frizz.display') || '{}').theme || 'system' } catch (e) {}
  var dark = theme === 'dark' || (theme !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
})()
