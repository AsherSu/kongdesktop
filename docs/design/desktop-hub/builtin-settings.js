// Shared controls for the design and the native manager. Each field maps to
// a single host action. Values in the application come from host snapshots.
const builtinSettings=(()=>{
  const names={calendar:'日历',weather:'天气',todayTodo:'今日待办',almanac:'黄历',performance:'性能监控',
    music:'音乐播放器',spectrum:'音频频谱',pomodoro:'番茄钟',moments:'相册',countdown:'倒数日',
    notes:'便签',minimize:'最小化动画',radial:'轮盘菜单'}
  const extra=Object.fromEntries(Object.entries(names).map(([id,name])=>[id,[name,
    ['music','notes','minimize','radial'].includes(id)?1:4,'样式',['默认']]]))
  function cover(id){
    const labels={calendar:'26',weather:'22°',todayTodo:'✓ 待办',almanac:'初八',performance:'CPU 23%',music:'♫',spectrum:'▂▃▆█▃▅▂',pomodoro:'25:00',countdown:'30 天',radial:'◉'}
    const art=['coast','mist','aurora','forest','dunes'][Object.keys(names).indexOf(id)%5]
    return covers(art,'<div class="center"><span class="builtin-label">'+(labels[id]||names[id])+'</span></div>')
  }
  const select=(key,label,options)=>({key,label,options})
  const range=(key,label,min,max,unit='%',value=100)=>({key,label,min,max,unit,value})
  const toggle=(key,label,value=false)=>({key,label,value})
  const action=(key,label)=>({key,label,action:true})
  const style=n=>select('style','显示样式',Object.fromEntries(Array.from({length:n},(_,i)=>[i+1,'样式 '+(i+1)])))
  const glass={'liquid-glass':'液态玻璃','frosted-glass':'磨砂玻璃',acrylic:'亚克力'}
  const material=select('material','背景材质',{...glass,none:'无材质'})
  const solid=select('material','背景材质',{...material.options,solid:'纯色'})
  const color=action('color','选择颜色')
  const fields={
    clock:[select('style','时钟样式',{welfare:'样式一',mond:'样式二',insideDream:'样式三',simple:'样式四',largeDate:'样式五',analogClassic:'经典表盘',digitalCard:'数字卡片',analogMinimal:'简约表盘',analogSquare:'方形表盘',cityCard:'城市时钟'}),material,range('scale','大小',40,300),color,action('position','输入坐标'),action('center','居中'),action('centerHorizontal','水平居中')],
    calendar:[select('theme','日历布局',{spacious:'月历',split:'分栏',todo:'待办',island:'灵动岛',tile:'磁贴',grid:'网格',countdown:'倒计时',remaining:'剩余时间'}),solid,action('panelColor','面板颜色'),action('textColor','文字颜色'),action('highlightColor','高亮颜色')],
    weather:[select('city','城市',{auto:'自动定位',beijing:'北京',shanghai:'上海',guangzhou:'广州',shenzhen:'深圳',hangzhou:'杭州',chengdu:'成都',wuhan:'武汉',nanjing:'南京',zhengzhou:'郑州'}),style(4),material,action('refresh','刷新天气'),action('location-settings','系统位置设置')],
    todayTodo:[solid,color],
    almanac:[material],
    performance:[style(3),material,color],
    music:[select('material','播放器材质',glass)],
    spectrum:[select('style','频谱样式',{pulse:'脉冲',blocks:'方块',waves:'波浪'}),range('size','大小',50,300),range('barWidth','频谱条宽度',2,24,'px',9),range('barGap','频谱条间距',0,12,'px',1),color],
    pomodoro:[range('focus','专注时长',1,120,'分',25),range('shortBreak','短休息',1,60,'分',5),range('longBreak','长休息',1,60,'分',15),range('rounds','长休息间隔',2,8,'轮',4),toggle('autoStart','自动开始下一阶段',true),toggle('sound','提示音',true),style(2),material,color,action('toggle','开始 / 暂停'),action('skip','跳过'),action('restart','重新开始')],
    moments:[style(2),material,range('interval','切换间隔',3,600,'秒',8),toggle('shuffle','随机播放'),action('add','添加照片')],
    countdown:[select('preset','纪念日',{custom:'自定义',newYear:'元旦',springFestival:'春节',labourDay:'劳动节',dragonBoat:'端午节',midAutumn:'中秋节',nationalDay:'国庆节',christmas:'圣诞节'}),action('edit','编辑名称与日期'),select('mode','计时方式',{down:'倒计时',up:'正计时'}),toggle('yearly','每年重复'),style(3),material,color,action('accent','强调色')],
    notes:[action('openWindow','打开便签'),action('createDesktop','新建桌面便签')],
    organizer:[action('rename','重命名收纳区'),range('iconScale','图标大小',50,120),range('iconSpacing','图标间距',0,24,'px',8),toggle('showNames','显示图标名称',true),toggle('collectNew','自动收纳新图标',true),material],
    taskbar:[toggle('transparent','透明任务栏',true),toggle('autoHide','自动隐藏任务栏'),select('hideBehavior','隐藏方式',{'auto-hide':'自动隐藏','fully-hidden':'完全隐藏'})],
    icons:[toggle('autoHide','自动隐藏桌面图标'),range('delay','隐藏延迟',3,60,'秒',5),toggle('restoreOnInput','任意输入时显示图标',true)],
    minimize:[select('engine','动画引擎',{modern:'现代',classic:'经典'}),range('durationMs','动画时长',50,2000,'ms',450),toggle('restore','还原动画',true),toggle('launch','启动动画',true),toggle('multiMonitor','多显示器'),toggle('unhideTaskbar','显示任务栏',true),range('unhideDurationMs','任务栏显示时长',0,5000,'ms',450)],
    radial:[material,action('shortcut','设置快捷键')]
  }
  function line(label,html){return '<div class="dock-line"><span>'+label+'</span>'+html+'</div>'}
  function group(label,rows){return '<section class="dock-group"><h2>'+esc(label)+'</h2><div>'+rows+'</div></section>'}
  function controls(list,values){
    return list.map(({key,label,options,min,max,unit,value,action})=>{
      const actual=values[key]??value
      const attrs='aria-label="'+esc(label)+'" data-builtin="'+key+'"'
      if(action)return window.nativeLocal?line(label,'<button class="mini" '+attrs+'> '+label+'</button>'):''
      if(options){
        const items={...options}
        if(actual!=null&&!Object.hasOwn(items,actual))items[actual]='当前选择'
        return line(label,'<select '+attrs+'>'+Object.entries(items).map(([id,name])=>'<option value="'+esc(id)+'" '+(id===String(actual)?'selected':'')+'>'+esc(name)+'</option>').join('')+'</select>')
      }
      if(min!==undefined){
        const bounds=attrs+' min="'+min+'" max="'+max+'" value="'+actual+'"'
        return line(label,'<div class="dock-range" style="--progress:'+100*(actual-min)/(max-min)+'%"><input type="range" '+bounds+'><input type="number" '+bounds+'><small>'+unit+'</small></div>')
      }
      return line(label,'<button class="power" role="switch" '+attrs+' aria-checked="'+!!actual+'"></button>')
    }).join('')
  }
  function page(id){
    const item=local(id),count=item.n||item.last
    const slots=count>1?line('当前实例',choices(Array.from({length:count},(_,i)=>'实例 '+(i+1)),slot,'slot')):''
    const rows=controls(fields[id],item.items[slot].params||{})
    return group(title(id)+'设置',slots+(rows||line('便签','在桌面便签窗口编辑内容')))
  }
  function set(input,value){
    const key=input.dataset.builtin
    if(window.nativeLocal)return nativeLocal.set(key,value)
    const item=local(pick).items[slot]
    ;(item.params??={})[key]=value
    if(input.tagName==='BUTTON')render()
  }
  document.addEventListener('click',e=>{
    const b=e.target.closest('button[data-builtin]')
    if(b)set(b,b.hasAttribute('aria-checked')?b.getAttribute('aria-checked')!=='true':undefined)
  })
  function update(e){
    const input=e.target
    if(!input.dataset.builtin||input.tagName==='BUTTON')return
    let value=input.value
    if(input.tagName==='INPUT'){
      if(!input.validity.valid||!value){if(e.type==='change')input.value=input.defaultValue;return}
      value=Number(value)
      for(const field of input.parentElement.querySelectorAll('input'))field.value=value
      input.parentElement.style.setProperty('--progress',100*(value-input.min)/(input.max-input.min)+'%')
    }
    if(e.type==='change')set(input,value)
  }
  document.addEventListener('input',update)
  document.addEventListener('change',update)
  return {extra,cover,fields,page,controls,group,line,select,range,toggle,action,material}
})()
