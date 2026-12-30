// The preview tracks grants for installed packages separately from desktop backups.
const packageGrants=new Map()
function registerPackage(item){
  const previous=packageGrants.get(item.key)
  packageGrants.set(item.key,new Set(item.permissions.filter(key=>previous?.has(key))))
  localPackages.set(item.key,item)
}

function permissionLabels(){
  // Permission identifiers follow kong-plugin-sdk/schema/{fields,actions}.json.
  const catalog=new Map([
    ['weather.read',['读取天气数据','Read weather data','讀取天氣資料']],
    ['calendar.read',['读取日期和星期','Read date and weekday','讀取日期和星期']],
    ['system.cpu.read',['读取 CPU 使用率','Read CPU usage','讀取 CPU 使用率']],
    ['system.gpu.read',['读取 GPU 使用率','Read GPU usage','讀取 GPU 使用率']],
    ['system.memory.read',['读取内存用量','Read memory usage','讀取記憶體用量']],
    ['system.network.read',['读取网络上传和下载速度','Read network speeds','讀取網路上傳和下載速度']],
    ['media.read',['读取媒体标题和播放状态','Read media title and playback status','讀取媒體標題和播放狀態']],
    ['media.control',['控制媒体播放与暂停','Play and pause media','控制媒體播放與暫停']],
    ['docker.read',['读取 Docker 容器状态','Read Docker container status','讀取 Docker 容器狀態']],
    ['app.status.read',['读取应用运行状态','Read application status','讀取應用程式執行狀態']],
    ['system.storage.read',['读取磁盘容量和用量','Read disk capacity and usage','讀取磁碟容量與用量']]
  ])
  // Built-in features follow the component switch, not a separate SDK grant.
  const builtins={
    calendar:['显示本地日历','Local calendar'],weather:['定位与天气','Location and weather'],
    todayTodo:['管理本地待办','Local tasks'],almanac:['读取系统日期','System date'],
    performance:['读取系统性能','System performance'],music:['读取媒体信息','Media'],
    spectrum:['捕获播放音频','Playback audio'],pomodoro:['计时与提醒','Timer'],
    moments:['显示所选照片','Selected photos'],countdown:['读取系统日期','System date'],
    notes:['本地便签','Local notes'],minimize:['管理窗口动画','Window animation'],radial:['注册快捷键','Global shortcut'],
    clock:['显示系统时间','Show system time','顯示系統時間'],
    dock:['显示应用快捷方式','Show app shortcuts','顯示應用程式捷徑'],
    island:['显示正在播放的曲目','Show the current track','顯示正在播放的曲目'],
    organizer:['整理桌面图标','Organize desktop icons','整理桌面圖示'],
    taskbar:['调整任务栏外观','Customize the taskbar','調整工作列外觀'],
    icons:['显示或隐藏桌面图标','Show or hide desktop icons','顯示或隱藏桌面圖示']
  }
  return {catalog,builtins}
}
function createPermissionPage(host,t,message){
  const displayName=id=>window.nativeLocal?.name(id)??preferenceWidgetName(id,t)
  const find=selector=>host.querySelector(selector)
  const {catalog,builtins}=permissionLabels()
  const keys=id=>window.nativeLocal?nativeLocal.keys(id):id==='sky'?['weather.read']:[...new Set(localPackages.get(id)?.permissions)]
  const granted=(id,key)=>window.nativeLocal?nativeLocal.granted(id,key):id==='sky'?weather:!!packageGrants.get(id)?.has(key)
  const label=key=>catalog.has(key)?t(...catalog.get(key)):key
  const stateText=on=>on?t('已授权','Allowed','已授權'):t('未授权','Not allowed','未授權')
  let pending=null
  function content(){
    pending=null
    listPages.delete('permissions')
    const filters=[t('全部组件','All components','全部元件'),stateText(true),stateText(false),t('系统组件','Built-in','系統元件'),t('无需权限','No permissions','無需權限')]
    const hint=t('搜索组件或权限','Search components or permissions','搜尋元件或權限')
    return `<p class="pref-caption">${t('权限对同一组件的所有实例生效。系统内置功能随组件启停。','Permissions apply to all instances. Built-in features follow the component switch.','權限對同一元件的所有執行個體生效。系統內建功能隨元件啟停。')}</p>
      <div class="access-tools">
        <select id="access-filter" aria-label="${t('筛选权限','Filter permissions','篩選權限')}">${filters.map((text,i)=>`<option value="${i}">${text}</option>`).join('')}</select>
        ${search(hint,'access-query','')}
      </div>
      <div id="access-results">${results('',0)}</div>`
  }
  function results(term,filter){
    const rows=(window.nativeLocal?.ids()??stockIds()).map(id=>{
      const all=keys(id)
      const builtin=builtins[id]?t(...builtins[id]):''
      const nameMatch=matchesText(term,id,displayName(id),localPackages.get(id)?.id,builtin)
      const shown=all.filter(key=>(nameMatch||matchesText(term,key,label(key)))&&
        (filter!==1||granted(id,key))&&(filter!==2||!granted(id,key)))
      return {id,builtin,all,shown,nameMatch}
    }).filter(row=>{
      if(filter===3&&!isSystemComponent(row.id))return false
      if(filter===4&&(row.builtin||row.all.length))return false
      return row.shown.length||(!row.all.length&&row.nameMatch&&filter!==1&&filter!==2)
    }).sort((a,b)=>Number(!!b.all.length)-Number(!!a.all.length)||Number(!!b.builtin)-Number(!!a.builtin))
    const note=t('此页显示组件声明和本次会话的授权状态，不记录实际访问行为。','This page shows declared permissions and session grants. It does not track live access.','此頁顯示元件宣告和本次工作階段的授權狀態，不記錄實際存取行為。')
    return paged('permissions',rows,items=>{
      const content=items.map(componentRow).join('')||`<div class="blank" role="status">${t('没有符合条件的组件','No matching components','沒有符合條件的元件')}</div>`
      return content+`<p class="pref-foot">${note}</p>`
    },pageSize,t)
  }
  function componentRow({id,builtin,shown}){
    const running=window.nativeLocal?nativeLocal.enabled(id):local(id).n>0
    const state=running?t('已开启','Enabled','已開啟'):t('已关闭','Disabled','已關閉')
    const source=isSystemComponent(id)?t('系统内置','Built-in','系統內建'):window.nativeLocal||localPackages.has(id)?t('本地安装','Local','本機安裝'):t('功能组件','Widget','功能元件')
    const control=builtin?`<div class="access-item"><span>${builtin}</span>
      <button class="plain access-link" data-manage-widget="${id}" aria-label="${t('管理组件','Manage component','管理元件')} ${esc(displayName(id))}">${t('随组件启停','Component settings','隨元件啟停')}${icon('go')}</button></div>`:
      shown.map(key=>permissionRow(id,key)).join('')||`<span class="muted">${t('无需额外权限','No extra permissions','無需額外權限')}</span>`
    return `<article class="access-row" data-component="${id}">
      <div class="access-name"><div aria-hidden="true">${window.nativeLocal?.art(id)??sample(id)}</div>
      <div><b>${esc(displayName(id))}</b><small>${source} · ${state}</small></div></div>
      <div class="access-items">${control}</div></article>`
  }
  function permissionRow(id,key){
    const on=granted(id,key)
    const supported=catalog.has(key)
    const confirming=pending?.id===id&&pending.key===key
    const name=esc(displayName(id)),permission=esc(label(key))
    const control=supported?`<div class="access-switch"><small>${stateText(on)}</small>
      <button class="power" role="switch" aria-label="${name} · ${permission}" aria-checked="${on}" data-permission="${esc(key)}"></button></div>`:
      `<small>${t('暂不支持','Unsupported','暫不支援')}</small>`
    return `<div class="access-item"><div>${permission}${supported?`<small>${esc(key)}</small>`:''}</div>${control}
      ${confirming?`<div class="access-confirm">
        <span>${t('允许「{name}」{permission}？','Allow {name} to {permission}?','允許「{name}」{permission}？').replace(/\{(name|permission)\}/g,(_,key)=>key==='name'?name:host.lang==='en'||host.lang==='fr'?permission.toLowerCase():permission)}</span>
        <div class="actions"><button data-access-answer="cancel">${t('取消','Cancel')}</button>
        <button class="primary" data-access-answer="allow">${t('允许','Allow','允許')}</button></div>
      </div>`:''}</div>`
  }

  function refresh(reset=false){
    if(reset){pending=null;listPages.delete('permissions')}
    find('#access-results').innerHTML=results(find('#access-query').value,Number(find('#access-filter').value))
  }
  function apply(id,key,allow){
    if(!catalog.has(key)||!keys(id).includes(key))return
    if(window.nativeLocal)return nativeLocal.permission(id,key,allow)
    const stop=id==='sky'&&!allow&&local(id).n>0
    if(id==='sky'){
      setWeatherAccess(allow)
    }else{
      const permissions=packageGrants.get(id)
      if(allow)permissions.add(key)
      else permissions.delete(key)
    }
    message(stop?t('已撤销天气权限，晴空天气已关闭。','Weather access revoked. The weather widget has stopped.','已撤銷天氣權限，晴空天氣已關閉。'):
      allow?t('已授权','Permission granted','已授權'):t('已撤销权限','Permission revoked','已撤銷權限'))
  }
  host.addEventListener('input',e=>{if(e.target.id==='access-query')refresh(true)})
  host.addEventListener('change',e=>{if(e.target.id==='access-filter')refresh(true)})
  host.addEventListener('click',event=>{
    const button=event.target.closest('#access-results button')
    if(!button)return
    event.stopPropagation()
    const {act,permission,accessAnswer,manageWidget}=button.dataset
    if(act?.startsWith('turn:permissions:')){
      listPages.set('permissions',Number(act.split(':')[2]))
      pending=null
      refresh()
      find('.pref-pane').scrollTop=0
      find('#access-results [aria-current]')?.focus({preventScroll:true})
      return
    }
    if(manageWidget){
      host.close()
      if(window.nativeLocal)nativeLocal.open(manageWidget,true)
      else openPart(manageWidget,true)
      return
    }
    const id=button.closest('[data-component]').dataset.component
    const key=permission||pending?.key
    if(accessAnswer){
      if(pending?.id!==id)return
      if(accessAnswer==='allow')apply(id,key,true)
      pending=null
    }else if(granted(id,key)){
      pending=null
      apply(id,key,false)
    }else pending={id,key}
    refresh()
    const focus=pending?find('[data-access-answer="cancel"]'):find(`[data-component="${id}"] [data-permission="${key}"]`)
    ;(focus||find('#access-filter')).focus({preventScroll:true})
    if(pending)find('.access-confirm').scrollIntoView({block:'nearest'})
  })
  return content
}
