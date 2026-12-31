// Apply the saved choice before the first paint. A blocked storage area is optional.
const root = document.documentElement
const system = matchMedia('(prefers-color-scheme: dark)')
const key = 'openclubspace.theme'
let preference
try { preference = localStorage.getItem(key) } catch {}
function applyTheme() {
  const value = ['light','dark'].includes(preference) ? preference : system.matches ? 'dark' : 'light'
  root.dataset.theme = value
  document.querySelector('meta[name=theme-color]').content = value === 'dark' ? '#131721' : '#fffaf5'
}
applyTheme()
system.addEventListener('change', applyTheme)
document.addEventListener('click', event => {
  if (!event.target.closest('#theme')) return
  preference = root.dataset.theme === 'light' ? 'dark' : 'light'
  applyTheme()
  try { localStorage.setItem(key,preference) } catch {}
})
window.addEventListener('storage', event => {
  if (event.key !== key) return
  preference = event.newValue
  applyTheme()
})
