// File-based prototype. Reuse the local inventory and template operations in index.html.
function createCommunity() {
  Object.assign(paths, {
    film:'M3 6h12v12H3zM15 10l6-3v10l-6-3',
    signout:'M10 4H4v16h6M9 12h12m-5-5 5 5-5 5',
    compass:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M16.5 7.5l-3 6-6 3 3-6z',
    pen:'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4M12 21h9',
    book:'M5 4q0-2 2-2h10q2 0 2 2v17l-7-4-7 4z',
    bell:'M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 3 4 0M12 2V1',
    back:'M15 5l-7 7 7 7', people:'M2 20v-2q0-5 7-5t7 5v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4a4 4 0 0 1 0 7m1 3q4 0 4 6',
    picture:'M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M16 8h.1',
    flag:'M5 22V3c6-4 9 5 15 0v11c-6 4-9-5-15 0'
  })
  const settings=createPreferences()
  const notes={}, submissions=[]
  const media=createWorkMedia(submissions)
  const offlineLibrary={acquired,ownedTemplates,ownedWalls,liked}
  function sampleAccount(canPublish,initial){
    const editorProfile=createProfileEditor(initial)
    const messages=[{text:'森屿发布了新作品「雾林清晨」',body:'你关注的森屿发布了一套桌面模板，包含松林晨光壁纸、雾林 Dock 皮肤、夜航灵动岛皮肤和晴空天气。',key:'template-t1',read:false}]
    if(canPublish)messages.push({text:'欢迎加入创作者计划，已开放免费投稿。',body:'你的账号已获得创作者权限。可以在创作者中心发布模板、壁纸、组件和皮肤，提交后可在审核中查看进度。',read:true})
    return {canPublish,editorProfile,profile:editorProfile.profile,messages,
      following:new Set(['森屿','南枝']),savedWorks:new Set(['template-t3','part-time']),
      ratings:{},commentsInProgress:new Map(),attachments:new Map(),loadingImages:new Set(),
      library:{acquired:new Set(acquired),ownedTemplates:new Set(ownedTemplates),ownedWalls:new Set(ownedWalls),liked:new Set()}}
  }
  const accounts=new Map([
    ['member',sampleAccount(false,{name:'许安',handle:'xuan_0312',email:'xuan@example.com',phone:'13800000312',bio:'收集喜欢的壁纸和桌面搭配。'})],
    ['creator',sampleAccount(true)]
  ])
  for(const [id,account] of accounts)account.id=id
  let session=null
  function setAccount(account){
    session=account
    ;({acquired,ownedTemplates,ownedWalls,liked}=account?.library||offlineLibrary)
  }
  const canPublish=()=>!!session?.canPublish
  const studioActions=new Set(['studio','new','draft','approve','reject','stash','submit'])
  main.addEventListener('input',event=>{
    if(event.target.id==='comment'){
      session.commentsInProgress.set(work,event.target.value)
      $('#review-count').textContent=event.target.value.length+'/300'
    }
  })
  let scope=0,category=0,work='',author='',history=[],studioTab=0,sequence=0
  const categories=['全部','桌面模板','桌面组件','桌面壁纸','动态壁纸','静态壁纸','Dock 皮肤','灵动岛皮肤','桌宠','效率工具','皮肤']
  const sections=new Map([[0,[]],[1,[]],[3,[4,5]],[2,[8,9]],[10,[6,7]]])
  const parentOf=id=>sections.has(id)?id:[...sections].find(([,children])=>children.includes(id))?.[0]
  const myTabs=['已获取','收藏','关注','粉丝','消息']
  const fans=new Set(['南枝','北岸','星野'])
  const handles=new Map([
    ['森屿','senyu_1024'],['南枝','nanzhi_0216'],['北岸','beian_0708'],
    ['星野','xingye_0321'],['一颗栗子','lizi_0915'],['晴空工作室','qingkong_studio']
  ])
  const accountFor=by=>by==='我'?session:accounts.get(by)
  const handleFor=by=>'@'+(accountFor(by)?.profile.handle||handles.get(by)||by)
  const authorLabel=id=>id===session?.id?'我':id
  let libraryType=0,libraryQuery='',authorQuery=''
  const unread=()=>session.messages.filter(m=>!m.read).length
  const isMine=key=>entry(key).by==='我'
  const artist=s=>accountFor(s)?.profile.name||s
  const action=(label,key,cls='',glyph='')=>btn(label,'hub:'+key,cls,glyph)
  const empty=(s,link='')=>`<div class="blank">${s}${link}</div>`
  const group=(labels,n,key,css='switch')=>choices(labels,n,'hub:'+key,css)
  const countedTabs=(labels,counts,current,key)=>group(labels.map((label,i)=>
    `${label} <span class="tab-count">${counts[i]}</span>`),current,key,'tabs counted-tabs '+key+'-tabs')
  const setToggle=(set,key)=>{if(!set.delete(key))set.add(key)}
  const notice=(text,key,body)=>session.messages.unshift({text,key,body,read:false})
  function guestPage(){
    const explore=page===1
    const illustration=explore?
      '<div class="guest-scenes"><i></i><i></i><i><b>09:41</b></i></div>':
      `<div class="guest-profile"><i>${icon('user')}</i><span></span><span></span></div>`
    return row('<h1>'+(explore?'探索':'个人中心')+'</h1>','page-title')+
      `<section class="guest-page">
        <div aria-hidden="true">${illustration}</div>
        <h2>未登录</h2>
        <p>${explore?'登录后即可探索桌面模板、壁纸、组件和皮肤。':'登录后即可查看已获取的作品、收藏和消息。'}</p>
        ${action('登录 Kongdesktop','login','primary')}
      </section>`
  }
  function login(){
    const rows=[...accounts].map(([id,account])=>action(
      portrait(id)+`<span><b>${esc(account.profile.name)}</b><small>${esc(handleFor(id))}</small></span>
      <small>${account.canPublish?'创作者':'普通用户'}</small>`+icon('back'),'signin:'+id,'account-entry')).join('')
    modal('登录 Kongdesktop','<p>选择本地示例账号登录</p>'+rows)
    dlg.classList.add('login-dialog')
  }
  function sidebar(){
    const link=(label,glyph,dest,selected,badge)=>`<button data-act="${dest}" ${selected?'aria-current="page"':''}>${icon(glyph)}<span>${label}</span>${badge>0?`<small class="unread-count" title="${badge} 条未读消息" aria-label="${badge} 条未读消息">${badge}</small>`:''}</button>`
    return `<div class="brand"><i class="mark"></i><span>Kongdesktop</span></div>
      <nav aria-label="主导航">
      ${link('本地','desk','page:0',page===0)}
      ${link('探索','compass','page:1',page===1)}
      ${canPublish()?link('创作者中心','pen','page:3',page===3):''}
      ${link('个人中心','user','page:4',page===4,session?unread():undefined)}
      </nav>
      <footer>${btn('兑换分享码','redeem','plain','code')}
        <button class="plain open-settings" data-act="hub:settings" title="设置 (Ctrl+,)" aria-label="设置">${icon('gear')}<span>设置</span></button>
        <div class="identity">${session?
          `<button popovertarget="account-menu" aria-label="${esc(session.profile.name)}，账号菜单">${portrait('我')}<span>${esc(session.profile.name)}</span></button>
          <div id="account-menu" popover aria-label="账号操作">
            <small>${esc(handleFor('我'))}</small>
            ${action('个人中心','my:0','','user')+action('编辑资料','edit','','pen')+action('退出登录','logout','','signout')}
          </div>`:
          `<button data-act="hub:login" aria-label="未登录，点击登录"><i class="guest-avatar">${icon('user')}</i><span>未登录</span></button>`}
          ${btn('','info','plain','info')}</div>
      </footer>`
  }
  $('.top').addEventListener('click',event=>{
    if(event.target.closest('#account-menu button'))$('#account-menu').hidePopover()
  })
  function navigate(p,t=0){
    if(draft)return leaveEditor(()=>navigate(p,t))
    if(p===3&&!canPublish())return session?toast('仅创作者可访问创作者中心'):login()
    work=author=''; history=[]; cloudFilter=libraryType=0;libraryQuery=''
    if(p===1){scope=category=0}
    if(p===3)studioTab=0
    go(p,t)
  }
  function explore(cat=0){
    navigate(1)
    if(cat){category=cat;render()}
  }
  function push(nextWork,nextAuthor=''){
    closeDialog()
    history.push({work,author,authorQuery,y:scrollY,pages:new Map(listPages)})
    listPages.clear()
    authorQuery='';work=nextWork; author=nextAuthor
    render(); window.scrollTo(0,0)
  }
  function back(){
    const prev=history.pop()||{work:'',author:'',y:0}
    listPages.clear()
    prev.pages?.forEach((value,key)=>listPages.set(key,value))
    authorQuery=prev.authorQuery||'';work=prev.work;author=prev.author;render();window.scrollTo(0,prev.y)
  }
  function entry(key){
    if(key.startsWith('edition-')){
      const d=submissions.find(item=>item.state===2&&item.key===key)
      if(d.kind==='wall'){
        const dynamic=(gallery[d.source]||importedWalls.get(d.source)).dynamic
        return {key,type:'wall',id:d.source,art:d.source,cat:dynamic?4:5,title:d.title,by:authorLabel('creator'),desc:d.desc}
      }
      return {...entry('part-'+d.source),key,title:d.title,by:authorLabel('creator'),desc:d.desc}
    }
    const [type,id]=key.split('-'), t=templates[id], g=goods[id], w=gallery[id]
    const common={key,type,id}
    if(type==='template')return {...common,title:t.n,by:t.owner?authorLabel(t.owner):t.a,art:t.art,cat:1,desc:t.description||[walls[t.art],...t.ids.map(name)].join(' · ')}
    if(type==='wall')return {...common,title:walls[id],by:w.author,art:id,cat:w.dynamic?4:5,desc:w.res+' · '+wallMB[id]+' MB'}
    return {...common,title:g[0],by:g[3],art:g[2],cat:isSkin(id)?(g[1]==='Dock'?6:7):id==='bug'?8:9,desc:g[4]}
  }
  function keys(){
    return [['template',templates],['part',goods],['wall',gallery]].flatMap(([kind,items])=>Object.keys(items).map(k=>kind+'-'+k))
      .concat(submissions.filter(d=>d.state===2&&d.kind!=='template').map(d=>d.key))
  }
  function cover(e,detail=false){
    const published=submissions.find(d=>d.state===2&&d.key===e.key)
    if(published?.cover)return media.artwork(published,detail)
    if(e.type==='template')return drawDesktop(templates[e.id])
    if(e.type==='wall')return covers(e.art,'',detail?'target':'')
    return product(e.id)
  }
  function portrait(by){
    const person=accountFor(by)
    if(person?.profile.avatar)return `<img class="portrait" alt="" src="${person.profile.avatar}">`
    const art=person?(person.canPublish?'coast':'forest'):({森屿:'forest',南枝:'dusk',北岸:'coast',星野:'aurora',一颗栗子:'dunes'})[by]||'mist'
    return `<span class="portrait" style="background-image:var(--${art})"></span>`
  }
  const follow=by=>by==='我'?'':action(session.following.has(by)?'已关注':fans.has(by)?'回关':'关注','follow:'+by,session.following.has(by)?'mini quiet':'mini',session.following.has(by)?'check':'plus')
  function creator(by,showHandle=false){
    const name=esc(artist(by))
    const label=showHandle?`<span class="person-label">${name}<small>${esc(handleFor(by))}</small></span>`:name
    return action(portrait(by)+label,'author:'+by,'person')
  }
  function bookmark(key){
    const on=session.savedWorks.has(key)
    return `<button class="bookmark" data-act="hub:save:${key}" title="${on?'取消收藏':'收藏'}" aria-label="${on?'取消收藏':'收藏'}" aria-pressed="${on}">${icon('book')}</button>`
  }
  function cards(list,placeholder='没有匹配的作品',link='',listKey='works'){
    const library=listKey==='library'
    return paged(listKey,list,items=>!items.length?empty(placeholder,link):`<div class="works${library?' library-grid':''}">${items.map(key=>{
      const e=entry(key)
      const status=library&&!downloaded(e)?'<span class="download-needed">未下载</span>':''
      return `<article${library?` data-act="hub:show:${key}"`:''}><button class="artwork" data-act="hub:show:${key}" aria-label="查看${esc(e.title)}">${cover(e)}${status}</button>
        <div class="work-heading">${action(esc(e.title),'show:'+key,'work-title')}${bookmark(key)}</div>
        <div class="work-meta"><small>${esc(artist(e.by))} · ${categories[e.cat]}</small>${stats(e.type,e.id)}</div></article>`
    }).join('')}</div>`)
  }
  function workMatches(key,text){
    const e=entry(key)
    return matchesText(text,e.title,artist(e.by),categories[parentOf(e.cat)],categories[e.cat],e.desc,e.type==='wall'?'':code(e.id))
  }
  function matches(){
    return keys().filter(k=>{
      const e=entry(k)
      if(scope&&!session.following.has(e.by))return false
      const parent=parentOf(e.cat)
      if(category&&category!==e.cat&&category!==parent)return false
      return workMatches(k,query)
    }).sort((a,b)=>downloads(b)-downloads(a))
  }
  function downloads(key){
    const {type,id}=entry(key)
    return statValues(type,id)[0]
  }
  function filters(){
    const parent=parentOf(category), children=sections.get(parent)
    const option=(id,selected,label=categories[id].replace(/^桌面/,''),kind='category')=>`<button aria-pressed="${selected}" data-act="hub:${kind}:${id}">${label}</button>`
    const main=`<nav class="filters" aria-label="作品类型">${[...sections.keys()].map(id=>option(id,id===parent)).join('')}</nav>`
    if(!children.length)return main
    return main+`<nav class="subfilters" aria-label="${categories[parent]}分类">${option(parent,category===parent,'全部','allChildren')+children.map(id=>option(id,id===category)).join('')}</nav>`
  }
  // Space out repeated wallpaper art in the mixed gallery only.
  function galleryOrder(ranked){
    if(category||scope||query.trim())return ranked
    const pool=ranked.slice(), lead=[], art=new Set()
    let previousType
    while(lead.length<6&&pool.length){
      const fresh=key=>!art.has(entry(key).art)
      const next=pool.find(key=>fresh(key)&&entry(key).type!==previousType)||pool.find(fresh)
      if(!next)break
      pool.splice(pool.indexOf(next),1)
      lead.push(next)
      const item=entry(next)
      art.add(item.art)
      previousType=item.type
    }
    return lead.concat(pool)
  }
  function resultsHTML(){
    const list=matches()
    return `<div class="browse-head">${filters()}<div class="feed-scope"><small>${list.length} 件作品</small>${group(['热门','关注'],scope,'scope')}</div></div>`+
      cards(galleryOrder(list),scope?'关注的作者在这里还没有作品':'没有找到匹配的作品',action('浏览全部','reset','mini'))
  }
  function results(){listPages.delete('works');$('#feed').innerHTML=resultsHTML()}
  function discover(){
    return row('<h1>探索</h1>'+search('搜索作品、作者或分享码'),'page-title')+`<div id="feed">${resultsHTML()}</div>`
  }
  function openMatch(){
    const list=matches()
    const key=list.find(k=>entry(k).type!=='wall'&&code(entry(k).id)===query.trim().toUpperCase())||(list.length===1?list[0]:null)
    if(key)push(key)
  }

  function photos(images,index='draft'){
    return images.map((item,i)=>{
      const desktop=typeof item!=='string'
      const label=desktop?'桌面预览':'图片 '+(i+1)
      const preview=desktop?drawDesktop(item):`<img alt="评价图片 ${i+1}" src="${item}">`
      return `<div class="photo-item${desktop?' desktop-photo':''}">
        <button aria-label="查看${label}" data-act="hub:photo:${index}-${i}">${preview}</button>
        ${index==='draft'?`<button aria-label="移除${label}" class="photo-remove" data-act="hub:removePhoto:${i}">${icon('close')}</button>`:''}
      </div>`
    }).join('')
  }
  function attachDesktop(){
    if(session.loadingImages.has(work))return toast('请等待图片加载完成')
    const images=session.attachments.get(work)||[]
    const existing=images.findIndex(item=>typeof item!=='string')
    if(existing<0&&images.length>=9)return toast('每条评价最多可添加 9 张图片')
    images[existing<0?images.length:existing]=capture()
    session.attachments.set(work,images)
    refreshPhotos()
    $('#review-photos .desktop-photo').scrollIntoView({block:'nearest'})
  }
  function refreshPhotos(){
    const target=$('#review-photos')
    if(target)target.innerHTML=photos(session.attachments.get(work)||[])
  }
  async function addPhotos(files){
    const key=work,account=session
    if(!account||!key||session.loadingImages.has(key))return
    const images=session.attachments.get(key)||[]
    session.attachments.set(key,images)
    session.loadingImages.add(key)
    try{
      for(const file of files){
        if(images.length>=9){toast('每条评价最多可添加 9 张图片');break}
        if(!/^image\/(png|jpeg|webp|gif|avif)$/.test(file.type)){toast('请选择 JPG、PNG、WebP、GIF 或 AVIF 图片');continue}
        const src=URL.createObjectURL(file)
        const img=new Image()
        img.src=src
        try{await img.decode()}catch{URL.revokeObjectURL(src);toast('无法读取图片，请重新选择');continue}
        images.push(src)
        if(session===account&&work===key)refreshPhotos()
      }
    }finally{account.loadingImages.delete(key)}
  }
  main.addEventListener('change',e=>{
    if(e.target.id!=='review-files')return
    addPhotos([...e.target.files]);e.target.value=''
  })
  main.addEventListener('paste',e=>{
    if(e.target.id==='comment'&&e.clipboardData.files.length){
      e.preventDefault();addPhotos([...e.clipboardData.files])
    }
  })
  for(const event of ['dragover','drop'])main.addEventListener(event,e=>{
    if(!e.target.closest('.review-editor')||!e.dataTransfer.types.includes('Files'))return
    e.preventDefault()
    if(event==='drop')addPhotos([...e.dataTransfer.files])
  })
  function showPhoto(arg){
    const [index,pos]=arg.split('-')
    const images=index==='draft'?session.attachments.get(work):notes[work][index].images
    const i=Number(pos)
    if(!images?.[i])return
    const step=(delta,label,glyph)=>action(label,'photo:'+index+'-'+((i+delta+images.length)%images.length),'plain',glyph)
    const item=images[i]
    const preview=typeof item==='string'?`<img class="review-full" alt="评价图片 ${i+1}" src="${item}">`:drawDesktop(item)
    modal(`${typeof item==='string'?'图片':'桌面预览'} ${i+1} / ${images.length}`,preview,
      images.length>1?step(-1,'上一张','back')+step(1,'下一张','go'):'',true)
  }
  function reviews(list,by){
    const text=session.commentsInProgress.get(work)||''
    return row(`<h2>评价 <small>${list.length}</small></h2>`+action(session.ratings[work]?session.ratings[work]+' 星':'评分','rate','plain','star'),'subheading')+
      `<section class="review-editor">
        <textarea id="comment" rows="3" placeholder="写下你的使用感受，支持粘贴或拖入图片" aria-label="评价内容" maxlength="300">${esc(text)}</textarea>
        <div id="review-photos" class="review-photos">${photos(session.attachments.get(work)||[])}</div>
        <input id="review-files" type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" multiple hidden>
        ${row(act(action('上传图片','attach','plain','picture')+action('晒桌面','snapshot','plain','desk'))+
          act(`<small id="review-count">${text.length}/300</small>`+action('发布','comment','primary')),'review-tools')}
      </section>`+
      paged('reviews',list,(items,start)=>items.map((c,j)=>{const i=start+j;return `<section class="comment">
        ${row(act(creator(authorLabel(c.author))+(c.rating?`<span class="review-stars" aria-label="${c.rating} 星">${'★'.repeat(c.rating)}</span>`:''))+(by==='我'?action('回复','reply:'+i,'mini'):''))}
        ${c.text?`<p>${esc(c.text)}</p>`:''}
        <div class="review-photos">${photos(c.images,i)}</div>
        ${c.reply?info('作者回复',esc(c.reply)):''}</section>`}).join('')||empty('还没有评价'))
  }
  function detail(){
    const e=entry(work),{type,id,by}=e
    const has=installed.includes(id),wall=type==='wall',template=type==='template'
    const get=template?btn('检查并应用','view:'+id,'primary','desk')+
      (savedTemplateId(id)?tag('已在本地','check'):btn('添加到本地','keepTemplate:'+id,'','plus')):
      wall?(!localWalls.has(id)?btn('下载到本地','download:'+id,'primary','down'):current.art===id?tag('当前壁纸','check'):btn('设为壁纸','wall:'+id,'primary')):
      has?btn('本地管理','manage:'+id,'primary','desk'):btn(acquired.has(id)?'下载到本机':'获取并下载','install:'+id,'primary','down')
    const previewLocal=page===4&&tab===0&&wall&&localWalls.has(id)?btn('预览壁纸','previewWall:'+id):''
    const metaInfo=template?'包含 '+templates[id].ids.length+' 个组件 · 应用前检查依赖并备份桌面':
      wall?wallType(id):`v${release[id]} · ${goods[id][6]} MB · ${id==='sky'?'开启时申请天气权限':'无需额外权限'}`
    const list=notes[work]||[]
    const edition=submissions.find(d=>d.state===2&&d.key===work)
    return row(action('返回','back','plain','back')+act(action('分享','share','plain','share')+action('举报','report','plain','flag')),'page-title')+
      `<div class="detail-layout"><div class="wall-detail">${cover(e,true)}</div>
      <section class="stack"><small>${categories[e.cat]}</small><h1>${esc(e.title)}</h1>
      ${row(creator(by)+follow(by))}
      ${edition?'':`<p>${esc(e.desc)}</p>`}<small>${metaInfo}</small>${act(get+previewLocal)}
      ${row(stats(type,id)+bookmark(work),'sep')}</section></div>`+
      (edition?`<section class="published-description"><h2 class="subheading">作品介绍</h2><div class="work-prose">${workDescription.render(edition)}</div></section>`:'')+
      (template?'<h2 class="subheading">套装内的组件</h2>'+cards(templates[id].ids.map(k=>'part-'+k)):'')+
      reviews(list,by)
  }
  function profileHeader(by,list){
    const me=by==='我'
    const facts=handleFor(by)
    return `<section class="profile"><div>${portrait(by)}<div><div class="profile-heading"><h2>${esc(artist(by))}</h2>${facts?`<small>${esc(facts)}</small>`:''}</div>
      <p>${accountFor(by)?esc(accountFor(by).profile.bio):'桌面创作者 · '+list.length+' 件作品'}</p></div></div>
      ${me?act(action('编辑资料','edit','quiet','pen')+action('退出登录','logout','quiet profile-exit')):follow(by)}</section>`
  }
  function profilePage(by){
    const list=keys().filter(k=>entry(k).by===by)
    return profileHeader(by,list)+row('<h2>公开作品</h2>'+search('搜索公开作品','author-query',authorQuery),'subheading')+
      '<div id="author-results">'+authorResults(list)+'</div>'
  }
  function authorResults(list){
    return cards(list.filter(key=>workMatches(key,authorQuery)),authorQuery.trim()?'没有匹配的作品':'暂无公开作品')
  }
  function libraryKeys(){
    return [...Array.from(acquired,id=>'part-'+id),...Array.from(ownedTemplates,id=>'template-'+id),...Array.from(ownedWalls,id=>'wall-'+id)]
  }
  function downloaded(e){
    return e.type==='wall'?localWalls.has(e.id):e.type==='template'?!!savedTemplateId(e.id):installed.includes(e.id)
  }
  function libraryResults(){
    const q=libraryQuery.trim().toLowerCase()
    const matches=libraryKeys().map(entry).filter(e=>{
      const parent=parentOf(e.cat)
      if(libraryType&&libraryType!==parent)return false
      return [e.title,e.type==='template'?saved[savedTemplateId(e.id)]?.n:'',artist(e.by),categories[parent],categories[e.cat],e.type==='wall'?'':code(e.id)].join(' ').toLowerCase().includes(q)
    })
    const list=matches.filter(e=>!cloudFilter||downloaded(e)===(cloudFilter===2))
    const pending=matches.filter(e=>!downloaded(e)).length
    const options=[...sections.keys()].map(id=>`<button data-act="hub:library:${id}" aria-pressed="${libraryType===id}">${categories[id].replace(/^桌面/,'')}</button>`).join('')
    const filters=choices(['全部资源','未下载','已下载'],cloudFilter,'cloud')
    return `<div class="library-header"><nav class="subfilters" aria-label="资源类型">${options}</nav>
      <div class="library-status"><small>${pending} 项未下载到本机</small>${filters}</div></div>`+
      cards(list.map(e=>e.key),q?'没有匹配的资源':'没有符合筛选条件的资源',action('重置筛选','clearLibrary','mini'),'library')
  }
  main.addEventListener('input',event=>{
    const {id,value}=event.target
    if(id==='library-query'){
      libraryQuery=value
      listPages.delete('library')
      $('#library-results').innerHTML=libraryResults()
    }else if(id==='personal-query'){
      query=value
      listPages.delete(['library','works','people','people','messages'][tab])
      $('.personal-list').innerHTML=personalList()
    }else if(id==='studio-query'){
      query=value
      listPages.delete('studio')
      $('.studio-list').innerHTML=studioResults()
    }else if(id==='author-query'){
      authorQuery=value
      listPages.delete('works')
      $('#author-results').innerHTML=authorResults(keys().filter(key=>entry(key).by===author))
    }
  })
  function personal(){
    const counts=[libraryKeys().length,session.savedWorks.size,session.following.size,fans.size,unread()]
    const tools=tab===0?btn('管理本机组件','local:2','','desk'):tab===4?action('全部已读','read','mini'):''
    const tabs=countedTabs(myTabs,counts,tab,'my')
    const hint=['搜索名称、作者或分享码','搜索收藏的作品或作者','搜索昵称或 @账号','搜索昵称或 @账号','搜索消息内容'][tab]
    const field=tab===0?search(hint,'library-query',libraryQuery,'搜索已获取资源'):search(hint,'personal-query')
    const heading=row('<h1>个人中心</h1>'+tools,'page-title')+profileHeader('我')+searchTabs(tabs,field)
    return heading+`<div class="personal-list">${personalList()}</div>`
  }
  function personalList(){
    if(tab===0)return `<div id="library-results">${libraryResults()}</div>`
    const filtering=query.trim()
    if(tab===1)return cards([...session.savedWorks].filter(k=>workMatches(k,query)),filtering?'没有匹配的收藏':'还没有收藏作品',filtering?'':btn('去探索','page:1','mini'))
    if(tab===2||tab===3){
      const people=[...(tab===2?session.following:fans)].filter(by=>matchesText(query,artist(by),handleFor(by)))
      return paged('people',people,items=>items.map(by=>row(creator(by,true)+follow(by),'hub-row')).join('')||empty(filtering?'没有匹配的用户':tab===2?'还没有关注的作者':'还没有粉丝'))
    }
    const found=session.messages.map((m,index)=>({m,index})).filter(({m})=>matchesText(query,m.text,m.body))
    return paged('messages',found,items=>items.map(({m,index})=>row(
      `<span class="${m.read?'muted':'unread'}">${esc(m.text)}</span>`+
      act(action('查看','message:'+index,'mini')+action('删除','deleteMessage:'+index,'remove-action','trash')),'hub-row message-row')
    ).join('')||empty(filtering?'没有匹配的消息':'暂无消息'))
  }
  // The reviewer responses below are sample records, never real moderation.
  const status=['草稿','审核中','已发布','已驳回']
  const kinds={
    template:{label:'模板',icon:'desk',sources:()=>['desktop',...Object.keys(saved)],
      name:s=>s==='desktop'?'当前桌面':saved[s]?.n,
      hint:'模板会引用壁纸和组件，请检查布局中是否有私人内容。'},
    wall:{label:'壁纸',icon:'picture',sources:()=>[...localWalls],name:s=>walls[s],
      hint:'动态或静态分类由壁纸来源决定，请确认图片或视频的发布授权。'},
    part:{label:'组件',icon:'box',sources:()=>installed.filter(id=>!isSkin(id)),name,
      hint:'只列出已安装的独立组件，请在介绍中说明功能和所需权限。'},
    skin:{label:'皮肤',icon:'skin',sources:()=>installed.filter(isSkin),name,
      hint:'皮肤将自动归入对应的 Dock 或灵动岛分类。'}
  }
  const sourceName=d=>kinds[d.kind].name(d.source)||d.snapshot?.n||'来源已移除'
  function preview(d){
    if(d.cover)return media.artwork(d)
    if(!d.source)return ''
    if(d.kind==='template')return drawDesktop(d.snapshot)
    if(d.kind==='wall')return covers(d.source,wallTag(d.source))
    return product(d.source)
  }
  function initialDraft(){
    return {id:++sequence,kind:'template',source:'desktop',snapshot:recordVersions(capture()),title:'我的桌面搭配',desc:'',state:0,version:1}
  }
  submissions.push({...initialDraft(),title:'山间工作台',desc:'保留常用组件，给桌面留一点空间。',state:2},
    {...initialDraft(),snapshot:{...capture(),art:'dusk'},title:'晚间桌面',state:3,reason:'请补充作品介绍，说明桌面包含哪些组件。'})
  function publish(d){
    const original=d.parent||d.id
    if(d.parent)submissions.splice(submissions.findIndex(s=>s.id===d.parent),1)
    delete d.parent
    d.id=original
    d.state=2
    if(d.kind==='template'){
      const id='studio'+original
      templates[id]={...structuredClone(d.snapshot),n:d.title,description:d.desc,a:'我',owner:'creator',code:'T-HUB-'+original}
      d.key='template-'+id
    }else{
      // The demo points to a real inventory item instead of creating a second install.
      d.key='edition-'+original
    }
  }
  publish(submissions[0])
  function studioGroups(){
    return [submissions,...status.map((_,state)=>submissions.filter(d=>d.state===state))]
  }
  function studio(){
    const groups=studioGroups()
    const tabs=countedTabs(['我的作品','草稿箱',...status.slice(1)],groups.map(g=>g.length),studioTab,'studio')
    return row('<h1>创作者中心</h1>'+action('发布作品','new','primary','plus'),'page-title')+
      searchTabs(tabs,search('搜索作品名称、类型或来源','studio-query'))+
      '<div class="studio-list">'+studioResults(groups[studioTab])+'</div>'
  }
  function studioResults(group=studioGroups()[studioTab]){
    const list=group.filter(d=>matchesText(query,d.title,d.desc,kinds[d.kind].label,sourceName(d),status[d.state],d.reason))
    return paged('studio',list,items=>(items.map(d=>row(`<div class="preview-small">${preview(d)}</div><div class="grow"><div class="submission-title"><h3>${esc(d.title)}</h3><span class="stage stage-${d.state}">${status[d.state]}</span></div><small>${kinds[d.kind].label} · ${esc(sourceName(d))}${d.version>1?' · v'+d.version:''}</small>${d.reason?`<p class="error">${d.reason}</p>`:''}</div>`+
      action(['继续编辑','审核进度','更新版本','修改投稿'][d.state],'draft:'+d.id,'mini'),'hub-row submission')).join('')||empty(query.trim()?'没有匹配的作品':'暂无'+['作品','草稿','审核中的作品','已发布作品','驳回记录'][studioTab]))+
      '<p class="footnote">邀请制体验账号 · 审核和作品记录仅用于本页演示。</p>')
  }
  let draft,editorY=0,dirty=false
  function editor(d){
    editorY=scrollY
    draft=d
    dirty=false
    render()
    window.scrollTo(0,0)
    $('#publish-heading').focus({preventScroll:true})
  }
  function clearEditor(){
    draft=null
    dirty=false
    media.collect()
  }
  function leaveEditor(done){
    if(!dirty){clearEditor();return done()}
    modal('有尚未保存的修改',
      '<p>离开前要将修改保存到草稿箱吗？</p><div class="error" role="alert"></div>',
      '<button autofocus data-act="close">继续编辑</button>'+
      '<button class="remove-action" data-leave="discard">放弃修改</button>'+
      '<button class="primary" data-leave="save">保存草稿</button>')
    dlg.classList.add('publish-leave')
    dlg.querySelector('[data-leave="discard"]').onclick=()=>{
      closeDialog()
      clearEditor()
      done()
    }
    dlg.querySelector('[data-leave="save"]').onclick=()=>saveDraft(false,done)
  }
  function editorPage(d){
    const options=Object.entries(kinds).map(([key,k])=>`<label>
      <input type="radio" name="publish-kind" value="${key}" ${d.kind===key?'checked':''} ${d.parent&&d.kind!==key?'disabled':''}>
      <span>${icon(k.icon)}${k.label}</span></label>`).join('')
    return `<section class="publish-page" aria-labelledby="publish-heading">
      ${action('返回创作者中心','editorBack','plain publish-back','back')}
      <h1 id="publish-heading" tabindex="-1">${d.parent?'更新作品 · v'+d.version:'发布作品'}</h1>
      <div class="publish-body">
        <div class="stack">
          <fieldset class="publish-kind"><legend>作品类型</legend><div>${options}</div></fieldset>
          <label><span id="source-caption"></span><select id="source"></select></label>
          <label>作品名称<input id="submission-name" maxlength="32" placeholder="为作品起个名字" value="${esc(d.title)}"></label>
          <div id="work-media"><div data-upload="cover"></div><div data-upload="video"></div></div>
          <small>建议使用 16∶9 封面。演示视频仅在作品详情中自动播放。</small>
        </div>
        ${workDescription.editor(d)}
      </div>
      <div class="publish-footer">
        <div><label class="check"><input type="checkbox" id="rights">我拥有发布权限，已确认内容可以公开</label>
        <small id="publish-hint"></small></div>
        ${act(action('保存草稿','stash')+action('提交审核','submit','primary'))}
      </div>
      <div class="error" id="publish-error" role="alert"></div>
    </section>`
  }
  function mountEditor(){
    if(!draft)return
    const root=$('.publish-page')
    if(!root){clearEditor();return}
    const d=draft
    media.mount(d)
    workDescription.mount(d,media)
    root.oninput=()=>{dirty=true;$('#publish-error').textContent=''}
    root.addEventListener('click',e=>{if(e.target.closest('#work-media .remove-action'))dirty=true},true)
    const source=$('#source'),titleField=$('#submission-name')
    titleField.oninput=()=>{d.title=titleField.value}
    const suggestedTitle=()=>d.source==='desktop'?'我的桌面搭配':d.source?sourceName(d).slice(0,32):''
    let suggested=suggestedTitle()
    function selectSource(value,initial=false){
      d.source=value
      if(!initial){
        if(d.kind==='template')d.snapshot=value==='desktop'?recordVersions(capture()):structuredClone(saved[value])
        else delete d.snapshot
        const auto=!titleField.value.trim()||titleField.value===suggested
        suggested=suggestedTitle()
        if(auto)titleField.value=d.title=suggested
      }
      const kind=kinds[d.kind], available=kind.sources().includes(value)
      $('#publish-hint').textContent=value?kind.hint:'暂无可发布的'+kind.label+'，请先添加到本地。'
      $('#publish-error').textContent=value&&!available?'来源已移除，请先恢复本地资源或重新选择。':''
      root.querySelectorAll('.publish-footer button').forEach(b=>b.disabled=!available)
      $('#rights').checked=false
    }
    function refreshSources(initial=false){
      const kind=kinds[d.kind],ids=kind.sources()
      $('#source-caption').textContent=kind.label+'来源'
      source.replaceChildren()
      if(initial&&d.source&&!ids.includes(d.source))ids.unshift(d.source)
      for(const id of ids){
        const suffix=d.kind==='skin'?' · '+goods[id][1]:d.kind==='wall'?' · '+wallType(id):''
        source.add(new Option((kind.name(id)||'来源不可用')+suffix,id))
      }
      if(!ids.length)source.add(new Option('暂无本地'+kind.label,''))
      source.disabled=!ids.length
      if(initial)source.value=d.source
      selectSource(source.value,initial)
    }
    $('.publish-kind').onchange=ev=>{d.kind=ev.target.value;refreshSources()}
    source.onchange=()=>selectSource(source.value)
    refreshSources(true)
  }
  function saveDraft(submit,after){
    draft.title=$('#submission-name').value.trim()
    draft.desc=$('#introduction').value
    const error=s=>{
      const node=after?dlg.querySelector('.error'):$('#publish-error')
      node.textContent=s
      node.scrollIntoView({block:'nearest'})
    }
    if($('.publish-page [aria-busy="true"]'))return error('请等待文件读取完成。')
    if(!kinds[draft.kind].sources().includes(draft.source))return error('请选择可用的本地来源。')
    if(!draft.title)return error('请填写作品名称。')
    if(submit){
      if(!draft.cover){$('.media-picker').focus();return error('请上传作品封面。')}
      if(!draft.desc.trim())return error('请填写作品介绍。')
      if(!$('#rights').checked)return error('请先确认发布权限。')
    }
    workDescription.prune(draft)
    draft.state=submit?1:0
    submissions.splice(0,submissions.length,draft,...submissions.filter(x=>x.id!==draft.id))
    if(submit)notice('「'+draft.title+'」已提交，等待人工审核。',null,'作品已通过自动检查。审核结果将通过消息通知你，也可以在创作者中心查看当前进度。')
    if(after)closeDialog()
    clearEditor()
    if(after)after()
    else{query='';listPages.delete('studio');studioTab=submit?2:1;render();window.scrollTo(0,0)}
    toast(submit?'投稿已提交':'已保存到草稿箱')
  }

  function content(){
    if(!session)return guestPage()
    if(page===3&&!canPublish())return personal()
    if(work)return detail()
    if(author)return row(action('返回','back','plain','back'),'page-title')+profilePage(author)
    if(page===1)return discover()
    if(page===3)return draft?editorPage(draft):studio()
    return personal()
  }
  function actionHandler(key,arg){
    if(key==='settings')return settings()
    if(!session){
      if(key!=='signin'||!accounts.has(arg))return login()
      setAccount(accounts.get(arg))
      closeDialog()
      render()
      return
    }
    if(key==='logout'){
      if(draft)return leaveEditor(()=>actionHandler('logout'))
      setAccount(null)
      return navigate(4)
    }
    if(studioActions.has(key)&&!canPublish())return toast('仅创作者可发布和管理作品')
    const n=Number(arg)
    switch(key){
      case 'my':return navigate(4,n)
      case 'reset':return explore()
      case 'show':return push(arg)
      case 'back':return back()
      case 'author':return push('',arg)
      case 'library':libraryType=n;listPages.delete('library');break
      case 'clearLibrary':cloudFilter=libraryType=0;libraryQuery='';listPages.delete('library');break
      case 'allChildren':case 'category':category=n;listPages.delete('works');break
      case 'scope':scope=n;listPages.delete('works');break
      case 'follow':setToggle(session.following,arg);toast(session.following.has(arg)?'已关注 '+artist(arg):'已取消关注');break
      case 'save':setToggle(session.savedWorks,arg);toast(session.savedWorks.has(arg)?'已添加到收藏':'已取消收藏');break
      case 'studio':query='';studioTab=n;listPages.delete('studio');break
      case 'read':session.messages.forEach(m=>m.read=true);break
      case 'message':{
        const m=session.messages[n]
        if(!m)return
        m.read=true
        render()
        const link=m.key?action('查看作品','show:'+m.key):canPublish()?action('创作者中心','myStudio'):''
        return modal('消息详情',`<div class="message-body"><h3>${esc(m.text)}</h3><p>${esc(m.body)}</p></div>`,
          action('删除消息','deleteMessage:'+n,'remove-action','trash')+act(link+btn('完成','close','primary')))
      }
      case 'myStudio':return navigate(3)
      case 'deleteMessage':{
        const m=session.messages[n]
        if(!m)return
        return modal('删除这条消息？',`<p>${esc(m.text)}</p><small>删除后无法恢复。</small>`,
          btn('取消','close')+action('删除','confirmMessage:'+n,'remove-confirm','trash'))
      }
      case 'confirmMessage':
        if(!session.messages[n])return
        session.messages.splice(n,1)
        closeDialog();render();return toast('消息已删除')
      case 'editorBack':return leaveEditor(()=>{render();window.scrollTo(0,editorY)})
      case 'new':return editor(initialDraft())
      case 'draft':{
        const d=structuredClone(submissions.find(x=>x.id===n))
        if(d.state===1)return modal('审核进度',preview(d)+info(esc(d.title),'已提交 → 自动检查通过 → 等待人工审核。')+'<small>以下按钮仅用于模拟平台审核结果。</small>',action('模拟驳回','reject:'+n)+action('模拟通过','approve:'+n,'primary'))
        if(d.state===2){
          const existing=submissions.find(x=>x.parent===n)
          if(existing)return actionHandler('draft',existing.id)
          d.parent=n;d.id=++sequence;d.version++;delete d.key
        }
        d.reason='';return editor(d)
      }
      case 'approve':case 'reject':{
        const d=submissions.find(x=>x.id===n)
        if(!d||d.state!==1)return
        if(key==='approve'){publish(d);media.collect()}
        else{d.state=3;d.reason='请补充使用说明，并确认素材的发布授权。'}
        notice('「'+d.title+'」'+status[d.state],d.state===2?d.key:null,d.state===2?'审核已通过。你的作品已在探索页公开，用户可以查看并获取。':d.reason)
        query='';listPages.delete('studio');studioTab=d.state+1;closeDialog();toast(status[d.state]);break
      }
      case 'stash':case 'submit':return saveDraft(key==='submit')
      case 'edit':return session.editorProfile.open(portrait('我'))
      case 'profile':return session.editorProfile.save()
      case 'rate':return modal('为作品评分',act([1,2,3,4,5].map(i=>action(i+' 星','stars:'+i,session.ratings[work]===i?'primary':'')).join('')))
      case 'stars':session.ratings[work]=n;closeDialog();break
      case 'report':return modal('举报作品','<label>举报原因<select><option>侵犯版权</option><option>存在安全风险</option><option>内容不当</option></select></label><textarea placeholder="补充说明" aria-label="补充说明"></textarea>',action('提交举报','reported','primary'))
      case 'reported':notice('已收到对「'+entry(work).title+'」的举报（演示）',work,'举报内容已在本页记录，未向平台发送。');closeDialog();toast('已记录举报 · 演示');break
      case 'attach':return $('#review-files').click()
      case 'photo':return showPhoto(arg)
      case 'removePhoto':{
        const [src]=session.attachments.get(work).splice(n,1)
        if(typeof src==='string')URL.revokeObjectURL(src)
        return refreshPhotos()
      }
      case 'snapshot':return attachDesktop()
      case 'comment':{
        if(session.loadingImages.has(work))return toast('请等待图片加载完成')
        const text=$('#comment').value.trim()
        const images=session.attachments.get(work)||[]
        if(!text&&!images.length)return $('#comment').focus()
        session.attachments.delete(work)
        session.commentsInProgress.delete(work)
        const list=notes[work]??=[]
        listPages.delete('reviews')
        list.unshift({text,images,rating:session.ratings[work],author:session.id})
        closeDialog();break
      }
      case 'reply':if(!work||!isMine(work))return
        return modal('作者回复','<input id="response" maxlength="300" placeholder="写下回复" aria-label="回复">',action('回复','respond:'+n,'primary'))
      case 'respond':{
        if(!work||!isMine(work))return
        const text=$('#response').value.trim()
        if(!text)return $('#response').focus()
        notes[work][n].reply=text;closeDialog();break
      }
      case 'share':{
        if(work.startsWith('edition-'))return modal('分享作品',info(esc(entry(work).title),'此投稿仅存在于当前演示会话，可在探索页搜索作品名称查看。'),btn('完成','close','primary'))
        if(isMine(work)){
          const e=entry(work)
          return modal('分享作品',info(esc(e.title),'此作品仅存在于当前演示会话。请在本页使用分享码查看。')+
            row(`<kbd>${code(e.id)}</kbd>`+copyBtn(e.id)),btn('完成','close','primary'))
        }
        const url=location.href.split('#')[0]+'#work='+work
        return modal('分享作品',`<input id="permalink" aria-label="作品链接" readonly value="${esc(url)}"><small>本地原型链接仅在具有相同文件路径的设备上有效。</small>`,action('复制链接','clipboard','primary','copy'))
      }
      case 'clipboard':{
        const input=$('#permalink');input.select()
        if(document.execCommand('copy')){closeDialog();toast('链接已复制')}
        return
      }
    }
    render()
  }
  function start(){
    const key=location.hash.slice(6)
    if(location.hash.startsWith('#work=')&&keys().includes(key)){page=1;work=key}
    render()
  }
  const viewState=()=>({detail:session?(draft?'publish':work||author):'guest',scope,category,studioTab})
  return {owner:()=>session?.id,sidebar,content,mountEditor,action:actionHandler,navigate,explore,results,openMatch,start,settings,viewState}
}
