// File-based preview: read declarative metadata and settings. Never load plugin scripts.
const localPackages=new Map()
let pendingPackage=null
function choosePackage(){
  const picker=document.createElement('input')
  picker.type='file'
  picker.accept='.kong'
  picker.onchange=()=>{if(picker.files[0])inspectPackage(picker.files[0])}
  picker.click()
}
function packageInfo(item){
  const permissions=item.permissions.length?item.permissions.map(esc).join('、'):'无需额外权限'
  return `<div class="package-summary"><span class="package-icon">${icon('box')}</span>
    <div><h2>${esc(item.name)}</h2><small>${item.type} · v${item.version}</small></div></div>
    <dl class="app-facts package-facts">
    <div><dt>组件标识</dt><dd>${esc(item.id)}</dd></div>
    <div><dt>安装包</dt><dd>${esc(item.file)} · ${item.size}</dd></div>
    ${item.settings?`<div><dt>组件参数</dt><dd>${item.settings.groups.length} 组 · ${Object.keys(item.values).length} 项</dd></div>`:''}
    <div><dt>申请权限</dt><dd>${permissions}</dd></div></dl>`
}
async function inspectPackage(file){
  pendingPackage=null
  const cancel=btn('取消','close')
  const skinOnly=localTab===3
  const fail=reason=>modal(skinOnly?'无法安装皮肤':'无法安装组件',`<p>${reason}</p><small class="package-file">${esc(file.name)}</small>`,cancel+btn('重新选择','file','primary','folder'))
  if(!/\.kong$/i.test(file.name))return fail('请选择 .kong 格式的组件安装包。')
  if(!file.size||file.size>24*1024*1024)return fail('组件包为空或超过 24 MB，请检查文件。')
  let pack
  try{pack=JSON.parse(await file.text())}catch{return fail('无法读取组件包，请检查文件是否完整。')}
  const m=pack?.manifest
  if(!m||m.apiVersion!==2)return fail('缺少组件清单，或组件 API 版本不受支持。')
  if(skinOnly&&m.kind!=='theme')return fail('请选择 Dock 或灵动岛皮肤包。组件包可在「本地 → 组件」安装。')
  const types={widget:'桌面组件',extension:'桌面扩展',theme:'皮肤'}
  if(typeof m.kind!=='string'||!Object.hasOwn(types,m.kind)||
    typeof m.id!=='string'||!/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/.test(m.id)||m.id.startsWith('kong.')||m.id.length>64||
    typeof m.name!=='string'||!m.name.trim()||m.name.length>48||/[\x00-\x1f]/.test(m.name)||
    typeof m.version!=='string'||!/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(m.version)||
    !Array.isArray(m.permissions)||!m.permissions.every(p=>typeof p==='string'&&/^[a-z0-9_.-]+$/i.test(p))||
    (m.kind==='theme'?(!pack.theme||m.entry!=='theme.json'):(typeof pack.script!=='string'||!pack.script||m.entry!=='widget.tsx'))){
    return fail('组件清单或入口不完整，请重新打包后再试。')
  }
  const target=m.kind==='theme'&&skinTargets.find(id=>m.slot===id+'.theme@1')
  if(m.kind==='theme'){
    const theme=pack.theme
    if(!target||m.permissions.length||![theme.background,theme.accent].every(c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c))||
       !Number.isInteger(theme.opacity)||theme.opacity<0||theme.opacity>100||
       (target==='dock'?!Number.isInteger(theme.radius)||theme.radius<0||theme.radius>50:!['capsule','rounded','square','attached'].includes(theme.shape))){
      return fail('请检查皮肤的适用组件和外观参数。')
    }
  }
  const key='pkg-'+m.id
  const prior=localPackages.get(key)
  if(prior&&(prior.type!==types[m.kind]||prior.target&&prior.target!==target))return fail('该标识已用于其他类型的安装包。')
  if(prior&&!before(prior.version,m.version))return fail('本机已有相同或更高版本，请选择更新的安装包。')
  const size=file.size<1048576?Math.ceil(file.size/1024)+' KB':(file.size/1048576).toFixed(1)+' MB'
  pendingPackage={key,id:m.id,name:m.name.trim(),type:types[m.kind],file:file.name,size,version:m.version,permissions:m.permissions,n:prior?.n||0,last:1}
  if(!target&&Object.hasOwn(pack,'settings')){
    try{Object.assign(pendingPackage,packageSettings.read(pack.settings,prior))}
    catch{pendingPackage=null;return fail('组件参数声明无效，请检查 settings.json 中的字段、范围和默认值。')}
  }
  if(target)Object.assign(pendingPackage,{target,theme:pack.theme})
  modal((prior?'更新':'安装')+(target?'本地皮肤':'本地组件'),packageInfo(pendingPackage)+
    `<small>${prior?'将从 v'+prior.version+' 更新到 v'+m.version+'。':''}仅安装到本机，不会加入账号资源。请确认文件来源和申请权限。</small>`,
    btn('重新选择','file','plain','folder')+cancel+btn(prior?'确认更新':'确认安装','installLocal','primary'))
}
function installPackage(){
  if(!pendingPackage)return
  const item=pendingPackage
  registerPackage(item)
  pendingPackage=null
  openPart(item.key,true)
  toast('已添加到本地'+(item.target?'皮肤':'组件')+' · '+item.name)
}
// Manual backups are separate from the temporary undo point created by applying a template.
const desktopBackup=(()=>{
  let memory=null
  function access(mode,snapshot){
    return new Promise((resolve,reject)=>{
      const open=indexedDB.open('Kongdesktop.Hub.Backup',1)
      open.onupgradeneeded=()=>open.result.createObjectStore('desktop')
      open.onerror=()=>reject(open.error)
      open.onsuccess=()=>{
        const db=open.result
        try{
          const tx=db.transaction('desktop',mode)
          const store=tx.objectStore('desktop')
          const request=snapshot?store.put(snapshot,location.pathname):store.get(location.pathname)
          tx.oncomplete=()=>resolve(request.result)
          tx.onabort=()=>reject(tx.error)
        }catch(error){reject(error)}
        db.close()
      }
    })
  }
  async function read(){
    if(memory?.temporary)return memory
    try{return await access('readonly')||memory}
    catch{return memory}
  }
  async function write(settings){
    const used=new Set([...localWalls,current.art,...Object.values(saved).map(t=>t.art)])
    const media=[...importedWalls].filter(([id])=>used.has(id)).map(([id,item])=>({
      id,name:walls[id],size:wallMB[id],fingerprint:item.fingerprint,dynamic:item.dynamic,data:item.data
    }))
    const snapshot=structuredClone({time:Date.now(),settings,current,saved,installed,versions,media,
      wallIds:[...localWalls],packages:localPackages})
    try{await access('readwrite',snapshot)}
    catch{snapshot.temporary=true}
    memory=snapshot
    return snapshot
  }
  function restore(snapshot){
    const data=structuredClone(snapshot)
    const mapped=new Map()
    for(const item of data.media){
      const found=[...importedWalls].find(([,wall])=>wall.fingerprint===item.fingerprint)
      const id=found?.[0]||'localWall'+importedWalls.size
      mapped.set(item.id,id)
      if(found)continue
      const url=URL.createObjectURL(item.data)
      importedWalls.set(id,{fingerprint:item.fingerprint,dynamic:item.dynamic,data:item.data,url})
      walls[id]=item.name
      wallMB[id]=item.size
      if(!item.dynamic)document.documentElement.style.setProperty('--'+id,`url("${url}")`)
    }
    const art=id=>mapped.get(id)||id
    data.wallIds.forEach(id=>localWalls.add(art(id)))
    for(const t of Object.values(data.saved))t.art=art(t.art)
    Object.assign(saved,data.saved)
    for(const id of data.installed){
      if(!installed.includes(id))installed.push(id)
      const version=data.versions[id]||'1.0.0'
      if(!versions[id]||before(versions[id],version))versions[id]=version
    }
    for(const [id,item] of data.packages){
      const existing=localPackages.get(id)
      if(existing&&before(item.version,existing.version))existing.n=item.n
      else registerPackage(item)
    }
    backup=structuredClone(current)
    current=data.current
    current.local={...createState(current),...current.local}
    current.art=art(current.art)
    // Restoring a layout does not grant permission to read weather data.
    if(!weather&&current.local.sky.n){
      current.local.sky.n=0
      current.ids=current.ids.filter(id=>id!=='sky')
    }
    partDetail=false;pick=stockIds()[0]
    slot=section=stockFilter=0
    listPages.clear()
    return data.settings
  }
  return {read,write,restore}
})()

// A skin changes the appearance of one host. It has no independent running state.
const skinTargets=['dock','island']
let skinFilter=0
const isThemePackage=id=>localPackages.get(id)?.type==='皮肤'
function themeHost(target,id,tiny=false){
  const style=goods[id]?.[8]||'base'
  const markup=target==='dock'?dock(style):island(style,tiny)
  const theme=localPackages.get(id)?.theme
  if(!theme)return markup
  const radius=target==='dock'?theme.radius:({capsule:80,rounded:16,square:3,attached:8})[theme.shape]
  const background=theme.background+Math.round(theme.opacity*255/100).toString(16).padStart(2,'0')
  return markup.replace('<div ',`<div style="background:${background};border:1px solid ${theme.accent};border-radius:${radius}px" `)
}
function skinCover(target,id){
  const art=goods[id]?.[2]||(target==='dock'?'mist':'forest')
  return covers(art,`<div class="center">${themeHost(target,id)}</div>`)
}
function currentSkin(target){
  const key=local(target).theme
  return isThemePackage(key)?key:skinFor(target)||'base'
}
function applyLocalSkin(target,id){
  if(!skinTargets.includes(target))return
  const custom=isThemePackage(id)
  if(custom&&localPackages.get(id).target!==target)return
  if(!custom&&id!=='base'&&(!isSkin(id)||!installed.includes(id)||host(id)!==target))return
  const previous=skinFor(target)
  current.ids=current.ids.filter(key=>key!==previous)
  delete local(target).theme
  if(custom)local(target).theme=id
  else if(id!=='base')current.ids.push(id)
  render()
  toast(local(target).n?cat(target)+(id==='base'?' 已恢复默认皮肤':' 皮肤已应用'):'皮肤已保存，下次开启生效')
}
function skinInventory(items,draw){
  const tabs=choices(['全部皮肤','Dock','灵动岛'],skinFilter,'skinFilter')
  return localInventory(row(tabs,'toolbar'),paged('skins',items,draw))
}
function localSkinPage(){
  const targets=skinFilter?[skinTargets[skinFilter-1]]:skinTargets
  const items=targets.flatMap(target=>{
    const ids=['base',...installed.filter(id=>isSkin(id)&&host(id)===target),
      ...[...localPackages.keys()].filter(id=>isThemePackage(id)&&localPackages.get(id).target===target)]
    return ids.map(id=>{
      const pkg=localPackages.get(id)
      const label=id==='base'?'系统默认':pkg?.name||name(id)
      const source=id==='base'?'系统内置':pkg?'本地安装':goods[id][3]
      return {id,target,label,source}
    })
  }).filter(({label,source,target,id})=>matchesText(query,label,source,cat(target),id,goods[id]?.[5]))
  return skinInventory(items,list=>list.length?
    `<div class="works skin-grid">${list.map(({id,target,label,source})=>{
      const chosen=currentSkin(target)===id
      const desc=esc(cat(target)+' · '+label)
      const apply='dress:'+target+':'+id
      const remove=id==='base'?'':`<button class="remove-action" aria-label="卸载皮肤${esc(label)}" title="卸载皮肤" data-act="uninstall:${id}">${icon('trash')}</button>`
      return `<article><button class="artwork" aria-label="${chosen?'已选择':'应用'}${desc}" aria-pressed="${chosen}" data-act="${apply}" ${chosen?'disabled':''}>${skinCover(target,id)}</button>
        <div class="work-heading"><div><h3>${esc(label)}</h3><small>${cat(target)} · ${esc(source)}</small></div>
        ${act((chosen?`<span class="skin-status">${icon('check')}${local(target).n?'使用中':'已选择'}</span>`:btn('应用',apply,'mini'))+remove)}</div></article>`
    }).join('')}</div>`:'<div class="blank">没有匹配的皮肤</div>')
}

