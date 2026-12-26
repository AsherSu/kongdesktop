// Share the same caption buttons between the application and its settings dialog.
function createWindowControls(){
  const bridge=window.chrome?.webview
  const bar=document.createElement('div')
  bar.className='app-caption'
  const icons={
    minimize:'M1 6.5H11',maximize:'M1.5 1.5h9v9h-9z',
    restore:'M3.5 3.5v-2h7v7h-2M1.5 3.5h7v7h-7z',close:'M1 1l10 10M11 1L1 11'
  }
  const labels={
    'zh-CN':['最小化','最大化','还原','关闭','重新打开','当前浏览器不支持全屏'],
    'zh-TW':['最小化','最大化','還原','關閉','重新開啟','目前瀏覽器不支援全螢幕'],
    en:['Minimize','Maximize','Restore','Close','Reopen','Fullscreen unavailable'],
    ja:['最小化','最大化','元に戻す','閉じる','再度開く','全画面表示は利用できません'],
    ko:['최소화','최대화','이전 크기로','닫기','다시 열기','전체 화면을 사용할 수 없습니다'],
    fr:['Réduire','Agrandir','Restaurer','Fermer','Rouvrir','Plein écran indisponible'],
    ru:['Свернуть','Развернуть','Восстановить','Закрыть','Открыть снова','Полноэкранный режим недоступен']
  }
  let maximized=false
  const preview=document.createElement('dialog')
  preview.id='window-preview'
  preview.addEventListener('click',e=>{if(e.target.closest('button'))preview.close()})
  document.body.append(preview)
  function draw(){
    const names=labels[bar.lang]||labels['zh-CN']
    bar.innerHTML=['minimize',maximized?'restore':'maximize','close'].map(key=>{
      const label=names[Object.keys(icons).indexOf(key)]
      return `<button data-window="${key==='restore'?'maximize':key}" aria-label="${label}" title="${label}">
        <svg viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor"><path d="${icons[key]}"/></svg></button>`
    }).join('')
  }
  function mount(target,lang='zh-CN'){
    bar.lang=lang
    draw()
    target.append(bar)
  }
  function update(value){
    const focused=bar.contains(document.activeElement)
    maximized=value
    draw()
    if(focused)bar.querySelector('[data-window=maximize]').focus({preventScroll:true})
  }
  async function run(key){
    if(bridge)return bridge.postMessage('v1|window|'+key)
    if(key==='maximize'){
      try{
        if(document.fullscreenElement)await document.exitFullscreen()
        else await document.documentElement.requestFullscreen()
      }catch{
        // Embedded browsers may disable the Fullscreen API.
        bar.querySelector('[data-window=maximize]').title=labels[bar.lang][5]
      }
      return
    }
    const closed=key==='close'
    const label=labels[bar.lang][closed?4:2]
    preview.classList.toggle('closed',closed)
    preview.innerHTML=`<button><i class="mark"></i>${label} Kongdesktop</button>`
    preview.setAttribute('aria-label',label+' Kongdesktop')
    preview.showModal()
  }
  bar.addEventListener('click',e=>{
    const button=e.target.closest('[data-window]')
    if(button)run(button.dataset.window)
  })
  bar.addEventListener('dblclick',e=>{if(e.target===bar)run('maximize')})
  bar.addEventListener('pointerdown',e=>{
    if(bridge&&e.target===bar&&e.button===0)bridge.postMessage('v1|window|drag')
  })
  if(bridge)bridge.addEventListener('message',({data})=>{
    if(data?.version===1&&data.type==='window'&&typeof data.fullscreen==='boolean')update(data.fullscreen)
  })
  else document.addEventListener('fullscreenchange',()=>update(!!document.fullscreenElement))
  mount(document.body)
  return {mount,suspended:()=>preview.open}
}
