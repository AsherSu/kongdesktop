// Island options travel with a layout. Personal lists stay in this browser session.
const islandPage=(()=>{
  const assets='../../../native-rebuild/ui/assets/'
  const widgets=[
    ['music','音乐'],['calendar-weather','日历'],['todos','待办事项'],
    ['clock','时间'],['system','性能'],['countdown','倒数日']
  ]
  const styles={
    clock:[['clock-simple','简约时间'],['clock-progress','时间进度'],['clock-digital','数码时钟'],['clock-date','大字日期'],['clock-flip','翻页时钟'],['clock-pixel','像素时钟']],
    'calendar-weather':[['calendar-weather','默认样式'],['calendar-chinese-almanac','中华万年历']],
    countdown:[['standard','默认样式'],['violet','纯色样式']]
  }
  const defaults=()=>({expanded:['system'],styles:{},shape:1,material:2,size:1,screen:0,hoverDelay:300,speed:1,bounce:1,
    idle:true,pop:true,tint:70,blur:60,brightness:50,acrylic:66,grain:12,thickness:20})
  const item=()=>local('island').items[0]
  const options=()=>item().isle??=defaults()
  const config={clipboard:true,limit:20,stash:true,water:false,stand:false,sleep:false,'off-work':false,
    severe:false,rain:false,temperature:false,codex:true,idea:true,clion:true,docker:true,kongdesktop:true,qq:true,wechat:true,
    interval:60,cups:8,standInterval:60,bed:'23:30',lead:30,leave:'18:00',degrees:5}
  const tasks=[],clips=[],files=[]
  let styleKey='music',filter=0,term='',uid=0
  const iconFor=k=>`<img width="24" height="24" src="${assets}icons/island-expanded/${k}.${k==='countdown'?'svg':'png'}" alt="">`
  function button(s,key,cls='',glyph=''){
    if(s)return btn(s,'isle:'+key,cls,glyph)
    const label={prev:'上个月',next:'下个月',new:'添加任务',copy:'复制内容',dropClip:'删除记录',dropFile:'移除暂存文件'}[key.split(':')[0]]
    return `<button class="${cls}" title="${label}" aria-label="${label}" data-act="isle:${key}">${icon(glyph)}</button>`
  }
  const group=(title,body,tools='')=>`<section class="dock-group isle-group"><header><h2>${title}</h2>${tools}</header><div>${body}</div></section>`
  const line=(label,control,sub='')=>`<div class="dock-line"><span>${label}${sub?`<small>${sub}</small>`:''}</span>${control}</div>`
  const toggle=(key,label,sub='')=>line(label,power(label,'isle:toggle:'+key,config[key]??options()[key]),sub)
  const segment=(key,label,labels)=>{
    return line(label,choices(labels,options()[key],'isle:'+key))
  }
  function slider(key,label,min=0,max=100,step=1){
    const v=options()[key],delay=key==='hoverDelay'
    return line(label,`<div class="dock-range"><input data-isle-range="${key}" type="range" min="${min}" max="${max}" step="${step}" value="${v}" aria-label="${label}" style="--progress:${(v-min)*100/(max-min)}%">
      ${delay?`<output>${v/1000} s</output>`:`<input type="number" data-isle-range="${key}" min="${min}" max="${max}" value="${v}" aria-label="${label}数值">`}</div>`)
  }
  function home(){
    const d=options()
    const available=styles[styleKey]||[[styleKey,'默认样式']]
    const expanded=widgets.map(([key,label])=>{
      const order=d.expanded.indexOf(key)
      return `<button class="isle-widget" data-act="isle:expand:${key}" aria-pressed="${order>=0}">${iconFor(key)}${label}<i>${order>=0?icon('check'):''}</i></button>`
    }).join('')
    const categories=widgets.map(([key,label])=>`<button data-act="isle:category:${key}" title="${label}" aria-label="${label}样式" aria-pressed="${styleKey===key}">${iconFor(key)}</button>`).join('')
    const cards=available.map(([id,label])=>{
      const checked=id===(d.styles[styleKey]||available[0][0])
      const preview=styleKey==='countdown'?`<span class="days-art ${id}">距元旦还有<b>${Math.ceil((new Date(new Date().getFullYear()+1,0,1)-Date.now())/86400000)} 天</b></span>`:`<img src="${assets}island-styles/${id}.png" alt="">`
      return `<button data-act="isle:style:${id}" aria-pressed="${checked}">${preview}<span>${label}${checked?icon('check'):''}</span></button>`
    }).join('')
    return `<div class="isle-home"><div>
      ${row('<h2>展开态组件</h2>'+`<small class="isle-active">${d.expanded.map(iconFor).join('')}${d.expanded.length} / 5</small>`)}
      <div class="isle-widgets">${expanded}</div>
      <h2>组件样式</h2><div class="isle-styles"><div class="isle-categories">${categories}</div>
      <div><h3>${widgets.find(([key])=>key===styleKey)[1]}</h3><div class="isle-cards">${cards}</div></div></div>
    </div><div class="isle-controls">
      ${group('外观',segment('shape','灵动岛形态',['贴顶','胶囊','圆角矩形','方形'])+
        segment('material','材质',['纯黑','液态玻璃','磨砂玻璃','亚克力'])+segment('size','大小',['小','标准','大']))}
      ${group('显示与展开',segment('screen','显示策略',['屏幕 1','全部屏幕'])+line('展开模式',choices(meta.island[3],item().mode,'isle:mode','switch',[1,0])))}
      ${group('动画设置',slider('hoverDelay','悬停延迟',100,1000,100)+segment('speed','展开 / 收缩速度',['非常慢','适中','非常快'])+
        segment('bounce','弹动幅度',['轻微','常规','弹动']))}
    </div></div>`
  }
  function settings(){
    const d=options()
    const material=['纯黑','液态玻璃','磨砂玻璃','亚克力'][d.material]
    const appearance=[null,slider('thickness','玻璃厚度',1,80),slider('tint','取色强度')+slider('blur','模糊')+slider('brightness','亮度'),
      slider('acrylic','不透明度')+slider('blur','模糊')+slider('grain','颗粒感')][d.material]
    return group('显示',line('显示层级','<span>始终在应用上方</span>'))+
      group('行为',toggle('idle','空闲时隐藏','空闲时缩到屏幕顶部，鼠标移到边缘即可唤回。')+toggle('pop','播放弹出','播放或切换媒体、复制内容时显示胶囊。'))+
      (appearance?group(material,appearance,button('恢复默认','glass','plain','undo')):'')
  }
  const notifications={
    water:['喝水',()=>config.interval+' 分钟 · '+config.cups+' 杯 / 天',[['interval','间隔（分钟）',15,240],['cups','每日目标（杯）',1,20]]],
    stand:['久坐',()=>config.standInterval+' 分钟',[['standInterval','间隔（分钟）',15,240]]],
    sleep:['睡眠',()=>config.bed+' · 提前 '+config.lead+' 分钟',[['bed','睡眠时间'],['lead','提前提醒（分钟）',0,120]]],
    'off-work':['下班',()=>config.leave,[['leave','下班时间']]],
    severe:['恶劣天气'],rain:['降雨'],temperature:['降温',()=>config.degrees+' °C',[['degrees','降温幅度（°C）',1,15]]],
    codex:['Codex 任务'],idea:['IntelliJ IDEA'],clion:['CLion'],docker:['Docker'],kongdesktop:['Kongdesktop 更新提醒',()=>'每 6 小时'],qq:['QQ 通知'],wechat:['微信提醒']
  }
  function notices(){
    const rows=keys=>keys.map(key=>{
      const [label,hint,fields]=notifications[key]
      const content=`<img src="${assets}notifications/${key}.png" alt=""><span>${label}</span>${hint?`<small>${hint()}</small>`:''}`
      return `<div class="dock-line">${fields?button(content+icon('go'),'notice:'+key,'notice-label'):`<div class="notice-label">${content}</div>`}${power(label,'isle:toggle:'+key,config[key])}</div>`
    }).join('')
    return `<div class="isle-columns"><div>${group('日常关怀',rows(['water','stand','sleep','off-work']))}${group('天气',rows(['severe','rain','temperature']))}</div>
      ${group('消息通知',rows(['codex','idea','clion','docker','kongdesktop','qq','wechat'])+line('消息状态',`<small>${config.wechat||config.qq?'接收已开启':'接收已关闭'}</small>`))}</div>`
  }
  function noticeForm(key){
    const [label,,fields]=notifications[key]
    modal(label+'提醒',fields.map(([k,name,min,max])=>`<label>${name}<input required id="notice-${k}" ${min==null?'type="time"':`type="number" min="${min}" max="${max}"`} value="${config[k]}"></label>`).join(''),
      btn('取消','close')+button('保存','saveNotice:'+key,'primary'))
  }


  const dateKey=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
  const today=()=>dateKey(new Date())
  function shift(key,n){
    const date=new Date(key+'T12:00:00')
    date.setDate(date.getDate()+n)
    return dateKey(date)
  }
  let selected=today(),month=selected.slice(0,7)+'-01'
  function calendar(){
    const day=new Date(month+'T12:00:00'),start=shift(month,-((day.getDay()+6)%7))
    const dates=Array.from({length:42},(_,i)=>{
      const k=shift(start,i)
      return `<button data-act="isle:date:${k}" title="${k}" aria-pressed="${k===selected}" class="${k.slice(0,7)!==month.slice(0,7)?'adjacent':''} ${tasks.some(t=>t.date===k)?'occupied':''}">${+k.slice(-2)}</button>`
    }).join('')
    const list=tasks.filter(t=>t.date===selected&&matchesText(term,t.text))
    return `<aside class="isle-calendar">${row(button('','prev','plain','back')+`<b>${day.getFullYear()} 年 ${day.getMonth()+1} 月</b>`+button('','next','plain','go'))}
      <div class="cal-days">${[...'一二三四五六日'].map(d=>`<small>${d}</small>`).join('')}${dates}</div>
      ${row(`<b>${selected}</b>`+button('','new:selected','plain','plus'),'sep')}
      ${list.map(t=>button(esc(t.text),'edit:'+t.id,'cal-task plain')).join('')||'<small>这一天还没有安排</small>'}</aside>`
  }
  function board(){
    const now=today(),monday=shift(now,-((new Date().getDay()+6)%7))
    const list=tasks.filter(t=>matchesText(term,t.text)&&[true,t.date===now,t.date>=monday&&t.date<=shift(monday,6),!t.done&&t.date<now][filter])
    return paged('isle-tasks',list,items=>taskColumns(items,now))
  }
  function taskColumns(items,now){
    const columns=['今天','计划中','已完成'].map((label,i)=>{
      const subset=items.filter(t=>(t.done?2:t.date===now?0:1)===i)
      const cards=subset.map(t=>`<article draggable="true" data-task="${t.id}">
        <input type="checkbox" aria-label="完成任务 ${esc(t.text)}" data-task-done="${t.id}" ${t.done?'checked':''}>
        <button class="plain" data-act="isle:edit:${t.id}">${esc(t.text)}<small class="${t.date<now&&!t.done?'error':''}">${t.date}</small></button></article>`).join('')
      return `<section class="task-col" data-column="${i}"><h3>${label}<small>${subset.length}</small></h3>
        ${i!==2?button('添加任务','new:'+i,'mini','plus'):''}${cards||`<small>${i===2?'完成的任务会出现在这里':'可将任务拖到这里'}</small>`}</section>`
    }).join('')
    return `<div class="task-board">${columns}${calendar()}</div>`
  }
  function todos(){
    const done=tasks.filter(t=>t.done).length
    return row(`<small>${tasks.length-done} 项待办 · ${done} 项已完成</small>`+act(search('搜索任务','isle-search',term)+button('新建待办','new:selected','primary','plus')),'tasks-top')+
      choices(['全部','今天','本周','已逾期'],filter,'isle:filter')+'<div id="isle-board">'+board()+'</div>'
  }
  function taskForm(id,date){
    const t=tasks.find(t=>t.id===id)
    modal(t?'编辑待办':'新建待办',`<label>任务名称<input id="task-text" required autofocus maxlength="100" value="${esc(t?.text||'')}" placeholder="要做什么？"></label>
      <label>计划日期<input id="task-date" type="date" required min="1000-01-01" max="9999-12-31" value="${t?.date||date}"></label>`,
      (t?button('删除','delete:'+id,'remove-action','trash'):'')+btn('取消','close')+button('保存','saveTask:'+id,'primary'))
  }
  function tools(){
    const history=paged('isle-clips',clips,items=>items.map(c=>row(
      `${c.url?`<img class="clip-preview" src="${c.url}" alt="">`:''}<span class="clip-label">${esc(c.name)}</span>`+act(button('','copy:'+c.id,'plain','copy')+button('','dropClip:'+c.id,'remove-action','trash')),'clip-row')).join('')||'<small>还没有粘贴内容</small>',4)
    const stash=paged('isle-files',files,items=>items.map(f=>row(`<a download="${esc(f.name)}" href="${f.url}">${esc(f.name)}</a>`+button('','dropFile:'+f.id,'remove-action','trash'),'clip-row')).join('')||'<small>还没有暂存文件</small>',4)
    return `<div class="isle-columns isle-tools">
      ${group('剪切板',toggle('clipboard','启用剪切板历史')+line('历史容量',`<label class="limit"><input id="clip-limit" aria-label="历史容量" type="number" min="1" max="1000" value="${config.limit}"> 条</label>`)+
        (config.clipboard?`<div class="clip-pad" tabindex="0">点击此处，按 Ctrl + V 粘贴文字或图片</div>`:'')+
        line('历史记录',`<small>${clips.length}</small>`)+history)}
      ${group('文件暂存',toggle('stash','启用文件暂存')+line('已暂存文件',`<b>${files.length}</b>`)+
        (config.stash?`<input hidden type="file" multiple id="isle-files">${button('添加文件','files','mini','plus')}`:'')+stash)}
      </div><small class="part-hint">只保留本次打开页面后手动粘贴的内容和选择的文件。</small>`
  }
  function trimClips(){
    for(const c of clips.splice(config.limit))if(c.url)URL.revokeObjectURL(c.url)
  }
  async function copyClip(c){
    try{
      if(c.file){
        const img=await createImageBitmap(c.file)
        const canvas=document.createElement('canvas')
        canvas.width=img.width;canvas.height=img.height
        canvas.getContext('2d').drawImage(img,0,0);img.close()
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
        await navigator.clipboard.write([new ClipboardItem({'image/png':blob})])
      }else await navigator.clipboard.writeText(c.text)
      toast('已复制')
    }catch{toast('浏览器无法写入剪切板')}
  }
  function view(index){return [home,todos,notices,tools,settings][index]()}
  function refresh(){
    if(!partDetail||pick!=='island'||section>4)return
    const root=$('.island-page .part-settings')
    if(!root)return
    const prev=document.activeElement?.dataset?.act
    root.innerHTML=view(section)
    if(prev)root.querySelector(`[data-act="${prev}"]`)?.focus({preventScroll:true})
  }
  function action(key,arg){
    if(!partDetail||pick!=='island')return
    const d=options()
    switch(key){
      case 'reset':
        if(section===0){
          const base=defaults()
          for(const k of ['expanded','styles','shape','material','size','screen','hoverDelay','speed','bounce'])d[k]=base[k]
          item().mode=1;styleKey='music'
        }else{d.pop=d.idle=true;resetGlass(d)}
        break
      case 'glass':resetGlass(d,d.material);break
      case 'expand':
        if(d.expanded.includes(arg))d.expanded=d.expanded.filter(k=>k!==arg)
        else if(d.expanded.length>=5)return toast('最多选择 5 个展开态组件')
        else d.expanded.push(arg)
        break
      case 'category':styleKey=arg;break
      case 'style':d.styles[styleKey]=arg;break
      case 'mode':item().mode=+arg;break
      case 'shape':case 'material':case 'screen':case 'size':case 'speed':case 'bounce':d[key]=+arg;break
      case 'toggle':{
        const target=Object.hasOwn(config,arg)?config:d
        target[arg]=!target[arg];break
      }
      case 'notice':return noticeForm(arg)
      case 'saveNotice':{
        const inputs=notifications[arg][2].map(([k])=>$('#notice-'+k))
        if(!inputs.every(input=>input.reportValidity()))return
        inputs.forEach(input=>config[input.id.slice(7)]=input.type==='number'?+input.value:input.value)
        closeDialog();break
      }
      case 'date':selected=arg;month=arg.slice(0,7)+'-01';break
      case 'prev':case 'next':{
        const date=new Date(month+'T12:00:00')
        date.setMonth(date.getMonth()+(key==='prev'?-1:1));month=dateKey(date);selected=month;break
      }
      case 'filter':filter=+arg;listPages.delete('isle-tasks');break
      case 'new':return taskForm(0,arg==='selected'?selected:shift(today(),+arg))
      case 'edit':return taskForm(+arg)
      case 'delete':{
        const index=tasks.findIndex(t=>t.id===+arg)
        if(index>=0)tasks.splice(index,1)
        closeDialog();break
      }
      case 'saveTask':{
        const text=$('#task-text'),date=$('#task-date')
        text.value=text.value.trim()
        if(!text.reportValidity()||!date.reportValidity())return
        let t=tasks.find(t=>t.id===+arg)
        if(!t){t={id:++uid,done:false};tasks.unshift(t)}
        t.text=text.value;t.date=selected=date.value;month=selected.slice(0,7)+'-01'
        filter=0;term='';listPages.set('isle-tasks',Math.floor(tasks.indexOf(t)/pageSize));closeDialog();break
      }
      case 'files':return $('#isle-files').click()
      case 'dropClip':case 'dropFile':{
        const list=key==='dropClip'?clips:files
        const index=list.findIndex(c=>c.id===+arg)
        if(index<0)return
        const [removed]=list.splice(index,1)
        if(removed.url)URL.revokeObjectURL(removed.url)
        break
      }
      case 'copy':return copyClip(clips.find(c=>c.id===+arg))
    }
    refresh()
  }
  function resetGlass(d,material){
    const base=defaults()
    const fields=[[],['thickness'],['tint','blur','brightness'],['acrylic','blur','grain']]
    for(const k of fields[material]??fields.flat())d[k]=base[k]
  }

  function sync(e){
    const input=e.target,key=input.dataset.isleRange
    if(!key)return
    if(e.type==='input'&&(!input.validity.valid||!input.value))return
    const v=input.value?Math.min(+input.max,Math.max(+input.min,Math.round(+input.value))):options()[key]
    options()[key]=v
    const root=input.parentNode
    for(const el of root.querySelectorAll('input')){
      if(input!==el||e.type==='change')el.value=v
      el.style.setProperty('--progress',100*(v-el.min)/(el.max-el.min)+'%')
    }
    if(key==='hoverDelay')root.querySelector('output').textContent=v/1000+' s'
  }
  document.addEventListener('input',e=>{
    if(e.target.id==='isle-search'){term=e.target.value;listPages.delete('isle-tasks');$('#isle-board').innerHTML=board()}
    sync(e)
  })
  document.addEventListener('change',e=>{
    const el=e.target
    sync(e)
    if(el.dataset.taskDone){tasks.find(t=>t.id===+el.dataset.taskDone).done=el.checked;refresh()}
    if(el.id==='clip-limit'){
      config.limit=Math.max(1,Math.min(1000,Math.round(+el.value)||config.limit))
      trimClips();refresh()
    }
    if(el.id==='isle-files'){
      for(const file of el.files)files.unshift({id:++uid,url:URL.createObjectURL(file),name:file.name})
      listPages.delete('isle-files');refresh()
    }
  })
  document.addEventListener('paste',e=>{
    if(!e.target.closest?.('.clip-pad')||!e.clipboardData)return
    const file=[...e.clipboardData.files].find(f=>f.type.startsWith('image/'))
    const text=e.clipboardData.getData('text/plain')
    if(!file&&!text)return
    e.preventDefault()
    clips.unshift({id:++uid,text,file,url:file?URL.createObjectURL(file):null,name:file?'图片 · '+file.name:text})
    trimClips();listPages.delete('isle-clips');refresh()
    $('.clip-pad').focus({preventScroll:true})
  })
  document.addEventListener('dragstart',e=>{
    const id=e.target.closest('[data-task]')?.dataset.task
    if(id)e.dataTransfer.setData('application/x-isle-task',id)
  })
  document.addEventListener('dragover',e=>{if(e.target.closest('[data-column]'))e.preventDefault()})
  document.addEventListener('drop',e=>{
    const column=e.target.closest('[data-column]')
    if(!column)return
    e.preventDefault()
    const task=tasks.find(t=>t.id===+e.dataTransfer.getData('application/x-isle-task'))
    if(!task)return
    const dest=+column.dataset.column
    task.done=dest===2
    if(dest===0)task.date=today()
    if(dest===1&&task.date<=today())task.date=shift(today(),1)
    refresh()
  })
  return {action,view,refresh}
})()
