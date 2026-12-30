import {language, setLanguage} from './i18n.mjs'

const picker=document.getElementById('language')
const text=[...document.querySelectorAll('[data-zh]')].map(node=>[node,node.textContent])
function render(){
  const chinese=language==='zh'
  document.documentElement.lang=chinese?'zh-CN':'en'
  document.title='OpenClubSpace · '+(chinese?'开源语音房':'Open-source voice rooms')
  picker.value=language
  picker.setAttribute('aria-label',chinese?'语言':'Language')
  for(const [node,english] of text) node.textContent=chinese?node.dataset.zh:english
}
picker.addEventListener('change',()=>{setLanguage(picker.value);render()})
render()
