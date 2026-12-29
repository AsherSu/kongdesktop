// Settings run in a separate view so the underlying desktop and unsaved inputs stay intact.
const appInfo={version:document.querySelector('meta[name=app-version]')?.content||'预览版',author:'AsherSu',authorURL:'https://github.com/AsherSu'}
function createPreferences(){
  Object.assign(paths,{
    folder:'M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v2H7L3 20V6Zm0 14h16l3-9',
    refresh:'M20 4v6h-6M4 20v-6h6M20 10a8 8 0 0 0-15-3M4 14a8 8 0 0 0 15 3',
    gear:'M10 2h4l.7 2.6 1.7.8L19 4l2 3.5-2 2 .2 1.1L22 12v3l-2.8.7-.9 1.6.6 2.5-3.4 2-1.9-2H11l-1.9 2-3.4-2 .6-2.5-.9-1.6L2 15v-3l2.8-1.4.2-1.1-2-2L5 4l2.6 1.4 1.7-.8zM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0',
    adjust:'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M13 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0M7 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
    gauge:'M3 18a10 10 0 1 1 18 0H3zM12 14l5-6M5 13h1m1-5 1 1m4-4v1m6 7h1',
    chat:'M5 3h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 9h8m-8 4h5',
    arrowLeft:'M20 12H4m7-7-7 7 7 7'
  })
  const host=document.createElement('dialog')
  host.id='preferences'
  host.setAttribute('aria-labelledby','pref-heading')
  document.body.append(host)
  const system=matchMedia('(prefers-color-scheme:dark)')
  const state={theme:'auto',language:0,scale:100,autostart:true,updates:true,reduceLoadingMotion:false,
    data:'%LOCALAPPDATA%\\Kongdesktop\\Data',walls:'%USERPROFILE%\\Pictures\\Kongdesktop',
    fullscreen:0,focused:1,battery:1,saver:1,remote:0,resume:false,displays:0,algorithm:2,
    topic:0,description:'',diagnostics:true}
  const query=selector=>host.querySelector(selector)
  let tab=0
  const t=(...labels)=>preferenceText(state.language,...labels)
  const locale=()=>preferenceLocales[state.language]?.[0]||'zh-CN'
  function applyTheme(){
    document.documentElement.dataset.theme=state.theme==='auto'?(system.matches?'dark':'light'):state.theme
  }
  system.addEventListener('change',applyTheme)
  applyTheme()
  const sections=()=>[
    ['adjust',t('通用','General')],['gauge',t('性能设置','Performance','效能設定')],
    ['shield',t('权限管理','Permissions','權限管理')],
    ['chat',t('问题反馈','Feedback','問題回饋')],['info',t('关于','About','關於')]
  ]
  const button=(name,key,cls='')=>`<button type="button" data-pref-action="${key}" class="${cls}">${name}</button>`
  const line=(title,control,help='')=>`<div class="pref-line"><div>${title}${help?`<small>${help}</small>`:''}</div>${control}</div>`
  const select=(title,key,options,help)=>line(title,`<select aria-label="${title}" data-pref="${key}">${options.map((option,i)=>`<option value="${i}" ${state[key]===i?'selected':''}>${option}</option>`).join('')}</select>`,help)
  const toggle=(title,key)=>line(title,`<button class="power" role="switch" aria-label="${title}" aria-checked="${state[key]}" data-toggle="${key}"></button>`)
  function directory(key,title,desc){
    return `<section class="pref-directory"><label for="pref-${key}">${title}</label><div>
      <input id="pref-${key}" readonly title="${esc(state[key])}" value="${esc(state[key])}">${button(t('更改…','Change…'),'edit-'+key)}
      </div><small>${desc}</small></section>`
  }
  function appearance(){
    const labels=[t('浅色','Light','淺色'),t('深色','Dark'),t('跟随系统','System','跟隨系統')]
    const mock=mode=>`<span class="theme-mock ${mode}"><i></i><i></i></span>`
    return `<fieldset class="themes"><legend>${t('外观','Appearance','外觀')}</legend>
      <div>${['light','dark','auto'].map((key,i)=>`<label>
      <input type="radio" name="theme" value="${key}" ${state.theme===key?'checked':''}>
      <span class="theme-frame">${key==='auto'?mock('light')+mock('dark'):mock(key)}${icon('check')}</span>
      <span>${labels[i]}</span></label>`).join('')}</div></fieldset>`
  }
  const webview=window.chrome?.webview
  let lastBackup=0,saving=false,confirming=false
  function settings(){
    const {topic,description,diagnostics,data,walls,...values}=state
    return values
  }
  function applySettings(values){
    if(!values||typeof values!=='object')return
    for(const [key,current] of Object.entries(settings())){
      const value=values[key]
      if(typeof current==='boolean'&&typeof value==='boolean')state[key]=value
      if(key==='theme'&&['auto','light','dark'].includes(value))state.theme=value
      if(typeof current==='number'&&Number.isInteger(value)){
        const max=key==='language'?preferenceLocales.length-1:key==='algorithm'?2:key==='scale'?100:1
        if(value>=(key==='scale'?50:0)&&value<=max)state[key]=value
      }
    }
    applyTheme();hubLocale.set(state.language)
    document.documentElement.dataset.reduceLoadingMotion=String(state.reduceLoadingMotion)
    document.documentElement.style.zoom=state.scale+'%'
  }
  function rememberSettings(){
    try{localStorage.setItem('Kongdesktop.Hub.Preferences',JSON.stringify(settings()))}catch{}
  }
  if(webview){
    try{
      lastBackup=Number(localStorage.getItem('Kongdesktop.Hub.LastBackup'))||0
      applySettings(JSON.parse(localStorage.getItem('Kongdesktop.Hub.Preferences')))
    }catch{}
  }
  function backupSection(){
    const label=lastBackup?t('上次备份','Last backup','上次備份')+' · '+new Date(lastBackup).toLocaleString(locale()):t('暂无备份','No backup yet','暫無備份')
    const restore=button(icon('undo')+t('一键恢复','Restore','一鍵還原'),'restore')
    return `<section class="backup-section">
      <div class="spread"><h2>${t('备份与恢复','Backup and restore','備份與還原')}</h2>
      <small role="status">${label}</small></div>
      <p>${t('将设置、桌面布局、模板、壁纸、组件及本地数据导出为 ZIP。备份或恢复后会重新加载桌面。','Export settings, layouts, templates, wallpapers, widgets and local data to ZIP. The desktop reloads after backup or restore.','將設定、桌面配置、範本、桌布、元件及本機資料匯出為 ZIP。備份或還原後會重新載入桌面。')}</p>
      <div class="actions">
        ${button(icon('save')+t('一键备份','Back up','一鍵備份'),'backup','primary')}
        ${restore}
        ${backup?button(t('撤销上次桌面更改','Undo desktop change','復原上次桌面變更'),'undo','plain'):''}
      </div>
      ${confirming?`<div class="backup-confirm"><b>${t('从 ZIP 恢复？','Restore from ZIP?','從 ZIP 還原？')}</b>
        <p>${t('请选择可信的 ZIP。恢复将替换本地数据，包括组件及其权限，备份后的更改将丢失。','Choose a trusted ZIP only. This replaces local data, including widgets and their permissions. Newer changes will be lost.','請選擇可信的 ZIP。還原將取代本機資料，包括元件及其權限，備份後的變更將遺失。')}</p>
        ${act(button(t('取消','Cancel'),'cancelRestore')+button(t('确认恢复','Confirm restore','確認還原'),'confirmRestore','primary'))}</div>`:''}
    </section>`
  }
  function refreshBackup(){
    const section=query('.backup-section')
    if(!section)return
    section.outerHTML=backupSection()
    if(saving)query('.backup-section').querySelectorAll('button').forEach(b=>b.disabled=true)
  }
  function requestBackup(action){
    if(saving||action==='restore'&&!confirming)return
    if(!webview||!window.nativeLocal)return message(t('请在桌面客户端中备份或恢复。','Open the desktop client to back up or restore.','請在桌面用戶端中備份或還原。'))
    saving=action;confirming=false;refreshBackup()
    try{webview.postMessage({version:1,scope:'desktop-backup',action,settings:settings()})}
    catch{backupResult({status:'failed'})}
  }
  function backupResult(result){
    const restore=result.restore??(saving==='restore')
    saving=false
    if(result.status==='cancel'){refreshBackup();return}
    if(result.settings){
      applySettings(result.settings)
      rememberSettings()
    }
    if(result.status==='done'&&!restore){
      lastBackup=Date.now()
      try{localStorage.setItem('Kongdesktop.Hub.LastBackup',String(lastBackup))}catch{}
    }
    if(!host.open)openPreferences()
    else draw()
    if(result.status==='done')message(restore?
      t('已恢复桌面和应用设置。','Desktop and settings restored.','已還原桌面與應用程式設定。'):
      t('备份已保存到本机。','Backup saved locally.','備份已儲存至本機。'))
    else message(restore?t('无法恢复此备份。','Cannot restore this backup.','無法還原此備份。'):t('备份失败，请重试。','Backup failed. Try again.','備份失敗，請重試。'))
  }
  webview?.addEventListener('message',({data})=>{
    if(data?.version===1&&data.type==='desktop-backup-state')backupResult(data)
  })
  function general(){
    const scale=t('界面缩放','Interface scale','介面縮放')
    return appearance()+
      select(t('语言','Language','語言'),'language',preferenceLocales.map(([,label])=>label))+
      toggle(t('开机时自动启动 Kongdesktop','Launch Kongdesktop at sign-in','開機時自動啟動 Kongdesktop'),'autostart')+
      toggle(t('更新提醒','Update reminders'),'updates')+
      toggle(t('减少加载动效','Reduce loading motion','減少載入動效'),'reduceLoadingMotion')+
      line(scale,`<div class="pref-scale"><div><input id="pref-range" type="range" min="50" max="100" aria-label="${scale}" value="${state.scale}"><small>50% <span>100%</span></small></div>
      <label><input id="pref-number" type="number" min="50" max="100" aria-label="${scale} %" value="${state.scale}">%</label></div>`)+
      backupSection()+
      directory('data',t('用户数据目录','User data folder','使用者資料目錄'),t('重启后迁移设置和待办等数据。','Settings and tasks move after restart.','重新啟動後移轉設定與待辦資料。'))+
      directory('walls',t('壁纸下载目录','Wallpaper downloads','桌布下載目錄'),t('重启后用于新下载的壁纸，已有壁纸保留在原目录。','Applies to new downloads after restart. Existing files stay in place.','重新啟動後用於新下載的桌布，保留原有檔案。'))
  }
  function performance(){
    const options=[t('暂停壁纸','Pause wallpaper','暫停桌布'),t('继续播放','Keep playing','繼續播放')]
    return `<p class="pref-caption">${t('动态壁纸播放策略','Live wallpaper playback','動態桌布播放策略')}</p>`+
      [['fullscreen',t('其他应用全屏时','Fullscreen apps','其他應用程式全螢幕時')],['focused',t('其他应用获得焦点时','Other apps in focus','其他應用程式取得焦點時')],
      ['battery',t('使用电池供电时','On battery power','使用電池時')],['saver',t('Windows 节能模式开启时','Energy saver','Windows 節能模式開啟時')],
      ['remote',t('使用远程桌面时','Remote desktop','使用遠端桌面時')]].map(([key,label])=>select(label,key,options)).join('')+
      toggle(t('从锁屏返回后恢复壁纸','Resume after unlocking','解除鎖定後恢復桌布'),'resume')+
      select(t('暂停范围','Pause scope','暫停範圍'),'displays',[t('每个屏幕分别判断','Per display','各螢幕獨立判斷'),t('暂停所有屏幕','All displays','暫停所有螢幕')])+
      select(t('暂停算法','Pause algorithm','暫停演算法'),'algorithm',[t('前台应用','Foreground app','前景程式'),t('所有应用','All apps','所有程式'),t('Grid 网格','Grid','Grid 網格')])
  }
  const topics=()=>[t('组件','Widgets','元件'),t('壁纸','Wallpaper','桌布'),t('性能','Performance','效能'),t('社区','Community','社群'),t('其他','Other')]
  const {version}=appInfo
  const logPath=()=>state.data.replace(/[\\/]+$/,'')+'\\Diagnostics'
  let checks=[]
  const checkStatus=status=>status==='ok'?t('正常','OK'):status==='problem'?t('异常','Issue','異常'):t('未知','Unknown')
  const checkTitle=()=>t('启动自检','Startup checks','啟動自檢')
  const suggestion=fix=>t('建议：','Suggestion: ','建議：')+fix
  async function runChecks(){
    const list=query('.check-results')
    const controls=host.querySelectorAll('[data-pref-action=export],[data-pref-action=copy],[data-pref-action=recheck]')
    checks=[]
    list.textContent=t('正在检查…','Checking…','正在檢查…')
    controls.forEach(b=>b.disabled=true)
    const result=await window.nativeLocal?.selfCheck()
    if(!list.isConnected)return
    controls.forEach(b=>b.disabled=false)
    if(!result?.length){
      list.textContent=t('未能获取自检结果，请在客户端重试。','Checks unavailable. Retry in the desktop app.','無法取得自檢結果，請在用戶端重試。')
      return
    }
    checks=result
    list.innerHTML=checks.map(({status,title,detail,fix})=>`<div class="check-row" data-check-status="${status}"><span>${checkStatus(status)}</span><b>${esc(title)}</b><p>${esc(detail)}${fix?`<br>${esc(suggestion(fix))}`:''}</p></div>`).join('')
  }
  function feedback(){
    return `<section class="support-intro">
      <h2>${t('问题反馈','Report a problem','問題回饋')}</h2>
      <p>${t('遇到组件不显示、材质失效、任务栏异常、壁纸卡顿或程序崩溃时，可以生成诊断报告，帮助定位问题。','Generate a report to troubleshoot missing widgets, visual effects, taskbar issues, slow wallpapers or crashes.','遇到元件不顯示、材質失效、工作列異常、桌布卡頓或程式當機時，可以產生診斷報告，協助找出問題。')}</p>
      <div class="support-note">${t('报告仅保存在本机，由你决定是否分享。诊断信息包括界面设置、组件实例数和本次自检结果，可能包含本机文件路径。','Reports stay on this device until you share them. Diagnostics include display settings, component counts and current checks, which may contain local file paths.','報告僅儲存在本機，由你決定是否分享。診斷資訊包括介面設定、元件實例數和本次自檢結果，可能包含本機檔案路徑。')}</div>
    </section>
    <div class="actions support-tools">
      ${button(icon('down')+t('生成诊断报告','Generate report','產生診斷報告'),'export','primary')}
      ${button(icon('copy')+t('复制诊断信息','Copy diagnostics','複製診斷資訊'),'copy')}
      ${button(icon('folder')+t('打开日志文件夹','Open logs folder','開啟記錄資料夾'),'logs')}
    </div>
    <p class="support-status" role="status"></p>
    <div class="support-path" hidden><small>${t('浏览器无法直接打开资源管理器。复制路径后粘贴到资源管理器地址栏。','Paste the path into File Explorer to open the folder.','請複製路徑並貼到檔案總管的網址列。')}</small>
      ${row(`<input aria-label="${t('日志目录','Logs directory','記錄目錄')}" readonly value="${esc(logPath())}">`+button(t('复制路径','Copy path','複製路徑'),'path'))}
    </div>
    <details class="support-more"><summary>${t('补充问题描述与报告选项','Description and report options','補充問題描述與報告選項')}</summary>
      ${select(t('问题类型','Category','問題類型'),'topic',topics())}
      <label class="pref-description">${t('问题描述','Description','問題描述')}<textarea rows="4" maxlength="2000" id="pref-feedback" placeholder="${t('请描述操作步骤、预期效果和实际情况','Describe the steps, expected result and actual behavior.','請描述操作步驟、預期效果與實際情況')}">${esc(state.description)}</textarea></label>
      ${toggle(t('附带诊断信息','Include diagnostics','附加診斷資訊'),'diagnostics')}
    </details>
    <section class="self-check">
      <div class="check-heading"><h2>${checkTitle()}</h2>${button(t('重新检查','Check again','重新檢查'),'recheck','plain')}</div>
      <div class="check-results" role="status"></div>
    </section>
    <p class="support-help">${t('解决方式请查看','For solutions, see','解決方式請查看')} <a href="https://www.lumedesktop.com/bugs.html" target="_blank" rel="noopener">${t('官方 Bug 解决文档','Official troubleshooting guide','官方 Bug 解決文件')}</a></p>`
  }
  function reportText(){
    const report=['Kongdesktop '+version,new Date().toLocaleString(host.lang)]
    if(state.description.trim())report.push(topics()[state.topic],state.description.trim())
    if(state.diagnostics){
      report.push('UI: '+state.theme+' · '+state.scale+'%')
      for(const [name,count] of window.nativeLocal?.componentCounts()??[])report.push(name+' × '+count)
      report.push(checkTitle())
      if(!checks.length)report.push(query('.check-results').textContent)
      for(const {status,title,detail,fix} of checks){
        report.push(`[${checkStatus(status)}] ${title} · ${detail}`)
        if(fix)report.push(suggestion(fix))
      }
    }
    return report.join('\n')
  }
  function about(){
    return `<div class="pref-about"><i class="mark"></i><div><h2>Kongdesktop</h2><small>Windows 10 / 11 · x64</small></div></div>`+
      line(t('客户端版本','Client version','用戶端版本')+'　v'+version,button(icon('refresh')+t('检查更新','Check for updates','檢查更新'),'update','primary'))+
      '<div class="update-status" role="status"></div>'+
      line(t('作者','Author'),`<a href="${appInfo.authorURL}" target="_blank" rel="noopener">${appInfo.author}</a>`)+
      line(t('客户端许可','Client license','用戶端授權'),'<a href="../../../LICENSE" target="_blank" rel="noopener">PolyForm Noncommercial 1.0.0</a>')+
      line(t('第三方声明','Third-party notices','第三方聲明'),`<a href="../../../THIRD-PARTY.md" target="_blank" rel="noopener">${t('查看声明','View notices','檢視聲明')}</a>`)+
      line(t('项目说明','Documentation','專案說明'),'<a href="../../../README.md" target="_blank" rel="noopener">README.md</a>')
  }
  const permissions=createPermissionPage(host,t,message)
  function draw(){
    const pages=sections()
    host.lang=locale()
    host.innerHTML=`<aside>${button(icon('arrowLeft')+t('返回应用','Back to app','返回應用程式'),'back','pref-back')}
      <h2>${t('设置','Settings','設定')}</h2>
      <nav aria-label="${t('设置分类','Settings sections','設定分類')}">${pages.map(([glyph,label],i)=>`<button data-page-index="${i}" ${tab===i?'aria-current="page"':''}>${icon(glyph)}${label}</button>`).join('')}</nav>
      </aside><div class="pref-pane"><div class="pref-inner">
      <h1 id="pref-heading">${pages[tab][1]}</h1>
      ${[general,performance,permissions,feedback,about][tab]()}
      </div></div><div role="status" class="pref-status"></div>`
    windowControls.mount(host,host.lang)
    if(pages[tab][0]==='chat')runChecks()
  }
  host.addEventListener('close',()=>{if(!host.open)windowControls.mount(document.body,locale())})
  let timer
  function message(text){
    const el=query('.pref-status')
    el.textContent=text;clearTimeout(timer)
    timer=setTimeout(()=>el.textContent='',2800)
  }
  function scale(value){
    state.scale=Math.max(50,Math.min(100,Math.round(value)||state.scale))
    query('#pref-number').value=query('#pref-range').value=state.scale
    document.documentElement.style.zoom=state.scale+'%'
  }
  host.addEventListener('input',e=>{
    if(e.target.id==='pref-range')query('#pref-number').value=e.target.value
    if(e.target.id==='pref-feedback')state.description=e.target.value
  })
  host.addEventListener('change',e=>{
    const el=e.target
    if(el.name==='theme'){state.theme=el.value;applyTheme()}
    if(el.id==='pref-number'||el.id==='pref-range')scale(+el.value)
    if(el.dataset.pref){
      state[el.dataset.pref]=+el.value
      if(el.dataset.pref==='language'){draw();hubLocale.set(state.language);query('[data-pref=language]').focus()}
    }
    if(webview)rememberSettings()
  })
  function folder(button,key){
    const parent=button.parentElement,field=parent.querySelector('input')
    if(button.dataset.prefAction.startsWith('edit-')){
      field.readOnly=false;field.focus();field.select()
      button.textContent=t('确定','Done','確定');button.dataset.prefAction='save-'+key
      button.insertAdjacentHTML('afterend',`<button data-pref-action="cancel-${key}">${t('取消','Cancel')}</button>`)
      return
    }
    if(button.dataset.prefAction.startsWith('save-')){
      const path=field.value.trim()
      if(!/^(?:[a-z]:|%[a-z_]+%)\\[^:*?"<>|]+$/i.test(path))return message(t('请输入 Windows 文件夹路径','Enter a Windows folder path','請輸入 Windows 資料夾路徑'))
      state[key]=path
      message(t('已记录模拟路径，未移动文件。','Preview path changed. No files moved.','已記錄模擬路徑，未移動檔案。'))
    }
    field.value=field.title=state[key];field.readOnly=true
    parent.querySelector('[data-pref-action^="cancel-"]').remove()
    const save=parent.querySelector('button')
    save.dataset.prefAction='edit-'+key;save.textContent=t('更改…','Change…')
  }
  host.addEventListener('click',async e=>{
    const b=e.target.closest('button')
    if(!b)return
    const {prefAction:key,toggle:flag,pageIndex}=b.dataset
    if(pageIndex!==undefined){
      if(tab===+pageIndex)return
      tab=+pageIndex;confirming=false;draw();if(saving)refreshBackup()
      const active=query('aside [aria-current]')
      active.focus({preventScroll:true})
      active.scrollIntoView({block:'nearest',inline:'nearest'})
      enterView(query('.pref-inner'))
      return
    }
    if(flag){
      state[flag]=!state[flag];b.setAttribute('aria-checked',state[flag])
      if(flag==='reduceLoadingMotion')document.documentElement.dataset.reduceLoadingMotion=String(state[flag])
      if(webview)rememberSettings()
      return
    }
    if(key==='back')return host.close()
    if(key==='backup')return requestBackup('export')
    if(key==='restore'||key==='cancelRestore'){
      confirming=key==='restore'
      refreshBackup()
      if(confirming)query('.backup-confirm').scrollIntoView({block:'nearest'})
      query(confirming?'[data-pref-action=cancelRestore]':'[data-pref-action=restore]').focus({preventScroll:true})
      return
    }
    if(key==='confirmRestore')return requestBackup('restore')
    if(key==='undo'){host.close();return handle('restore')}
    if(!key)return
    if(key.includes('-'))return folder(b,key.split('-')[1])
    if(key==='update'){
      const result=query('.update-status')
      if(hub.checkUpdate)return hub.checkUpdate(b,result)
      b.disabled=true
      result.textContent=t('正在检查更新（演示）…','Checking for updates (demo)…','正在檢查更新（示範）…')
      setTimeout(()=>{
        b.disabled=false
        result.textContent=t('离线原型无法自动检查更新。','Automatic checks are unavailable offline.','離線原型無法自動檢查更新。')
        result.insertAdjacentHTML('beforeend',` <a href="https://github.com/AsherSu/kongdesktop/releases" target="_blank" rel="noopener">${t('查看官方发布记录','View releases','檢視官方發行記錄')}</a>`)
      },700)
      return
    }
    const status=query('.support-status')
    if(key==='recheck')return runChecks()
    if(key==='logs'){
      if(window.nativeLocal?.openLogs())return
      query('.support-path').hidden=false
      query('.support-path input').select()
      return
    }
    if(key==='copy'||key==='path'){
      try{
        await navigator.clipboard.writeText(key==='path'?logPath():reportText())
        status.textContent=key==='path'?t('日志路径已复制。','Path copied.','記錄路徑已複製。'):t('诊断信息已复制，可粘贴到反馈消息中。','Diagnostics copied. Paste them into your feedback.','診斷資訊已複製，可貼到回饋訊息中。')
      }catch{
        status.textContent=t('剪贴板不可用，请手动复制路径或生成报告。','Clipboard unavailable. Copy the path manually or generate a report.','剪貼簿無法使用，請手動複製路徑或產生報告。')
      }
    }
    if(key==='export'){
      const a=document.createElement('a')
      a.href=URL.createObjectURL(new Blob([reportText()],{type:'text/plain;charset=utf-8'}))
      a.download='Kongdesktop-diagnostics.txt';a.click()
      status.textContent=t('已生成诊断报告，请在浏览器下载列表中查看。','Report generated. See browser downloads.','診斷報告已產生，請查看瀏覽器下載清單。')
      setTimeout(()=>URL.revokeObjectURL(a.href),1000)
    }
  })
  function openPreferences(){
    if(host.open)return
    tab=0;confirming=false;draw();host.showModal();enterView(query('.pref-inner'))
  }
  return openPreferences
}
