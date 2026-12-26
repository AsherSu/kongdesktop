// Local component pages. Dock settings live with the instance for templates and backups.
function componentDetail(){
  const id=pick,item=local(id),pkg=localPackages.get(id),isDock=id==='dock'
  const builtin=isSystemComponent(id)&&builtinSettings.fields[id]
  const isIsland=id==='island'
  const tabs=isIsland?['首页','待办','通知','工具','设置','详情']:pkg?.settings?['组件参数','组件信息','运行诊断']:isDock?['外观与布局','动画与启动台','显示与唤出','运行诊断']:[pkg?'组件信息':'组件参数','运行诊断']
  const diagnostic=section===tabs.length-1
  const source=pkg?'本地安装 · v'+pkg.version:goods[id]?'功能组件 · v'+deviceVersion(id):'系统内置'
  const remove=(pkg||canUninstall(id))?btn('卸载','uninstall:'+id,'remove-action','trash'):''
  const reset=isIsland&&[0,4].includes(section)?btn('恢复默认','isle:reset','plain','undo'):
    (pkg?.settings&&section===0||(builtin||isDock)&&!diagnostic)?btn('重置参数','reset','plain','undo'):''
  const status=item.n?(cap(id)>1?item.n+' 个实例运行中':'已开启'):'已关闭'
  let body
  if(diagnostic){
    body=row('当前状态'+tag(item.n?'正常运行':'已关闭'))+
      row('运行实例'+`<b>${item.n} / ${cap(id)}</b>`)+row('来源'+`<b>${esc(source)}</b>`)+
      info('最近检查',item.n?'实例已加载，未发现运行异常。':'未运行，开启后才会生成诊断数据。')+btn('重新检查','check','mini')
    body=`<div class="props component-options">${body}</div>`
  }else if(isIsland)body=islandPage.view(section)
  else if(pkg?.settings&&section===0)body=packageSettings.page(pkg)
  else if(pkg){
    body=`<div class="props component-options">${packageInfo(pkg)}<small>仅安装到本机，不会同步到账号。</small></div>`
  }else body=isDock?dockSettings():builtin?builtinSettings.page(id):widgetParameters()
  return `<section class="inspect component-detail${isIsland?' island-page':''}" aria-label="组件详情">
    ${row(btn('返回组件列表','return','plain','back')+act(reset+remove),'part-back')}
    <div class="part-summary">
      ${sample(id,true)}
      <div><h1 tabindex="-1">${esc(title(id))}</h1><small>${esc(source)}</small></div>
      ${act(`<span class="${item.n?'live':'idle'}">${status}</span>`+power(title(id)+'开关','power:'+id,item.n))}
    </div>
    ${choices(tabs,section,'section','tabs')}
    <div class="part-settings">${body}</div>
    ${isDock&&!diagnostic?`<small class="part-hint">${item.n?'参数自动保存':'Dock 已关闭，修改将在下次开启时生效'}</small>`:''}
  </section>`
}

// Initial values match the pictured desktop. Limits follow native-rebuild/ui/page-ranges.js.
const dockRanges={
  iconScale:[50,120,'%'],iconSpacing:[4,24,'px'],positionOffset:[0,50,'%'],bottomOffset:[0,160,'px'],
  reflectionRatio:[0,100,'%'],reflectionTransparency:[0,100,'%'],cornerRadius:[0,48,'px'],alpha:[30,100,'%'],
  animationDuration:[50,2000,'ms'],launchpadScale:[60,140,'%'],launchpadIconScale:[50,120,'%']
}
function dockOptions(item=local('dock').items[0]){
  if(window.nativeLocal)return nativeLocal.dock()
  return {
    iconScale:[80,100,120][item.mode]||100,iconSpacing:10,edge:'bottom',positionMode:'center',positionOffset:0,bottomOffset:0,
    reflection:false,reflectionRatio:50,reflectionTransparency:50,material:'none',cornerRadius:22,
    animation:true,animationDuration:322,animateRestore:true,animateLaunch:true,animateClose:true,
    launchpadEnabled:true,launchpadScale:114,launchpadIconScale:90,
    screen:'primary',showStartMenu:true,showRunning:true,runningPreview:'icon',systemTray:true,showNotificationArea:true,
    summonEnabled:true,shortcut:'Alt + D',...item.dock,alpha:item.alpha
  }
}
function dockSettings(){
  const d=dockOptions()
  const group=(title,rows)=>`<section class="dock-group"><h2>${title}</h2><div>${rows}</div></section>`
  const line=(label,html,disabled=false)=>`<div class="dock-line${disabled?' inactive':''}"><span>${label}</span>${html}</div>`
  const toggle=(key,label)=>line(label,`<button class="power" data-dock-toggle="${key}" role="switch" aria-label="${label}" aria-checked="${d[key]}"></button>`)
  const slider=(key,label,disabled=false)=>{
    const [min,max,unit]=dockRanges[key]
    const attrs=`data-dock-value="${key}" min="${min}" max="${max}" step="1" value="${d[key]}" ${disabled?'disabled':''}`
    return line(label,`<div class="dock-range">
      <input type="range" style="--progress:${100*(d[key]-min)/(max-min)}%" aria-label="${label}" ${attrs}>
      <input type="number" aria-label="${label}数值" ${attrs}><small>${unit}</small></div>`,disabled)
  }
  const segmented=(key,label,options)=>line(label,
    `<div role="group" class="switch" aria-label="${label}">${Object.entries(options).map(([value,text])=>
      `<button data-dock-choice="${key}" value="${value}" class="${d[key]===value?'active':''}" aria-pressed="${d[key]===value}">${text}</button>`).join('')}</div>`)
  if(section===0){
    const vertical=['left','right'].includes(d.edge)
    const edges={top:'顶部',bottom:'底部',left:'左侧',right:'右侧'}
    const edge=line('Dock 栏位置',`<select aria-label="Dock 栏位置" data-dock-edge>${Object.entries(edges).map(([key,label])=>
      `<option value="${key}" ${key===d.edge?'selected':''}>${label}</option>`).join('')}</select>`)
    return group('尺寸',slider('iconScale','图标大小')+slider('iconSpacing','图标间距'))+
      group('位置',edge+segmented('positionMode',vertical?'垂直位置':'水平位置',
        {center:'居中',left:vertical?'上偏移':'左偏移',right:vertical?'下偏移':'右偏移'})+
        (d.positionMode==='center'?'':slider('positionOffset','偏移量'))+
        slider('bottomOffset',d.edge==='bottom'?'距底部上移':'距屏幕边缘'))+
      group('图标倒影',toggle('reflection','图标倒影')+slider('reflectionRatio','倒影比例',!d.reflection)+
        slider('reflectionTransparency','透明度比例',!d.reflection))+
      group('材质',segmented('material','材质设置',{'liquid-glass':'液态玻璃','frosted-glass':'磨砂玻璃',acrylic:'亚克力材质',none:'无材质'}))+
      group('外形',slider('cornerRadius','圆角')+(window.nativeLocal?'':slider('alpha','不透明度')))
  }
  if(section===1)return group('动画',toggle('animation','启用神灯动画')+
      (d.animation?slider('animationDuration','动画时长')+toggle('animateRestore','还原与最大化动画')+
        toggle('animateLaunch','应用打开动画')+toggle('animateClose','窗口关闭动画'):''))+
    group('启动台',toggle('launchpadEnabled','启用启动台')+
      slider('launchpadScale','启动台大小',!d.launchpadEnabled)+slider('launchpadIconScale','启动台图标大小',!d.launchpadEnabled))
  return group('显示',segmented('screen','显示策略',d.screenOptions||{primary:'屏幕 1',all:'全部屏幕'})+
      toggle('showStartMenu','开始菜单')+toggle('showRunning','运行区')+
      (d.showRunning?segmented('runningPreview','显示方式',{icon:'图标',preview:'预览'}):'')+
      toggle('systemTray','控制中心')+toggle('showNotificationArea','系统托盘'))+
    group('Dock 栏唤出',toggle('summonEnabled','启用唤出')+(d.summonEnabled?
      line('唤出快捷键',`<div class="shortcut-edit">
        <button id="dock-record" aria-label="唤出快捷键" aria-pressed="false">${esc(d.shortcut||'点击设置快捷键')}</button>
        ${d.shortcut?`<button id="dock-clear" aria-label="清除快捷键" title="清除快捷键">${icon('close')}</button>`:''}
      </div>`):''))
}
function setDockValue(key,value){
  if(window.nativeLocal)return nativeLocal.set(key,value,'dock')
  const item=local('dock').items[0]
  if(key==='alpha')item.alpha=value
  else (item.dock??={})[key]=value
}
function refreshDockSettings(focusSelector){
  const root=$('.component-detail .part-settings')
  root.innerHTML=dockSettings()
  root.querySelector(focusSelector)?.focus({preventScroll:true})
}
function syncDockInput(input,commit){
  const key=input.dataset.dockValue
  if(!key||input.disabled)return
  const [min,max]=dockRanges[key]
  let value=input.valueAsNumber
  if(!commit&&(!Number.isInteger(value)||value<min||value>max))return
  value=Number.isFinite(value)?Math.min(max,Math.max(min,Math.round(value))):dockOptions()[key]
  if(!window.nativeLocal||commit)setDockValue(key,value)
  for(const field of input.parentElement.querySelectorAll('input')){
    if(field!==input||commit)field.value=value
    if(field.type==='range')field.style.setProperty('--progress',100*(value-min)/(max-min)+'%')
  }
  if(key==='alpha')$('.part-summary .center').style.opacity=value/100
}
document.addEventListener('input',e=>syncDockInput(e.target,false))
document.addEventListener('change',({target})=>{
  if(target.hasAttribute('data-dock-edge')){
    setDockValue('edge',target.value)
    refreshDockSettings('[data-dock-edge]')
  }else syncDockInput(target,true)
})
document.addEventListener('click',event=>{
  const b=event.target.closest('.component-detail button')
  if(!b)return
  const {dockToggle,dockChoice}=b.dataset
  if(dockToggle){
    setDockValue(dockToggle,!dockOptions()[dockToggle])
    refreshDockSettings(`[data-dock-toggle="${dockToggle}"]`)
  }else if(dockChoice){
    setDockValue(dockChoice,b.value)
    refreshDockSettings(`[data-dock-choice="${dockChoice}"][value="${b.value}"]`)
  }else if(b.id==='dock-record'){
    b.focus()
    b.setAttribute('aria-pressed','true')
    b.textContent='请按下组合键'
  }else if(b.id==='dock-clear'){
    setDockValue('shortcut','')
    refreshDockSettings('#dock-record')
  }
})
function stopRecording(button){
  button.setAttribute('aria-pressed','false')
  button.textContent=dockOptions().shortcut||'点击设置快捷键'
}
document.addEventListener('focusout',({target})=>{
  if(target.id==='dock-record'&&target.getAttribute('aria-pressed')==='true')stopRecording(target)
})
document.addEventListener('keydown',e=>{
  const b=e.target
  if(b.id!=='dock-record'||b.getAttribute('aria-pressed')!=='true'||e.key==='Tab')return
  e.preventDefault()
  e.stopImmediatePropagation()
  if(e.key==='Escape')return stopRecording(b)
  if(e.repeat||['Control','Shift','Alt','Meta'].includes(e.key))return
  const key=e.code.replace(/^(Key|Digit)/,'')
  const modifiers=[e.ctrlKey&&'Ctrl',e.altKey&&'Alt',e.shiftKey&&'Shift',e.metaKey&&'Win'].filter(Boolean)
  if(!/^(?:[A-Z0-9]|F(?:[1-9]|1[0-2]))$/.test(key)||(!modifiers.length&&!/^F\d+$/.test(key))){
    b.textContent='请使用组合键或功能键'
    return
  }
  const value=window.nativeLocal?nativeLocal.dockSummonShortcutFromEvent(e):[...modifiers,key].join(' + ')
  if(value===null){b.textContent='请换一组快捷键';return}
  setDockValue('shortcut',value)
  stopRecording(b)
  refreshDockSettings('#dock-record')
},true)

