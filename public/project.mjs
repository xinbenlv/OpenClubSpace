const picker = document.getElementById('language')
const preview = location.pathname.endsWith('.html')
const chinese = document.documentElement.lang.startsWith('zh')
picker.value = chinese ? 'zh' : 'en'
picker.addEventListener('change', () => {
  const zh = picker.value === 'zh'
  location.assign(preview ? (zh ? '/project-zh.html' : '/project.html') : (zh ? '/zh/' : '/'))
})
picker.disabled = false
window.addEventListener('pageshow', e => {
  if (e.persisted) picker.value = chinese ? 'zh' : 'en'
})
