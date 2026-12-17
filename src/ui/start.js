// The title screen loads without Three or any of the simulation assets.
import { chooseQuality, skipTitle } from './quality.js'
import landscape from '../../notes/review/start.webp'

async function start() {
  const url = new URL(location.href)
  if (!skipTitle(url.searchParams)) {
    const title = document.createElement('section')
    title.id = 'summer'
    title.setAttribute('aria-label', '画質を選んで始める')
    title.style.setProperty('--landscape', 'url("' + landscape + '")')
    title.innerHTML = `<header>
      <h1>水ノ瀬<span>の</span>夏</h1>
      <p>忘れてしまったあの夏を、思い出しに行こう。</p>
    </header>`
    document.body.appendChild(title)
    const quality = await chooseQuality(title)
    url.searchParams.set('quality', quality)
    history.replaceState(history.state, '', url)
    title.classList.add('loading')
    // Time spent looking at the title isn't time spent preparing the scene.
    window.__boot.restart()
  }
  await import('../main.js')
}
start().catch(error=>window.__boot.fail(error.message || 'プログラムを読み込めません'))
