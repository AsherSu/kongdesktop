function createHubStudio({api,action,countedTabs,kindNames,picture,reload,remote,perform,safeUrl}){
  const tabs=['ALL','DRAFT','PENDING','PUBLISHED','REJECTED','OFFLINE']
  const labels=['我的作品','草稿箱','审核中','已发布','已驳回','已下架']
  const states={DRAFT:'草稿',PENDING:'审核中',APPROVED:'已发布',REJECTED:'已驳回',REVOKED:'已撤销',DISCARDED:'已删除'}
  const subtypes={TEMPLATE:{},WALLPAPER:{STATIC:'静态壁纸',DYNAMIC:'动态壁纸'},WIDGET:{PRODUCTIVITY:'效率工具',PET:'桌宠',OTHER:'其他'},SKIN:{DOCK:'Dock',ISLAND:'灵动岛'}}
  const media=createWorkMedia([])
  let draft,dirty=false,saving=false,counts={},items=[],leaveAction
  async function fetchPage(index,paging,q){
    const [counts,items]=await Promise.all([api.get('/studio/counts'),api.get('/studio/works',{...paging,tab:tabs[index],q})])
    return {counts,items}
  }
  const stateLabel=d=>d.visibility==='OFFLINE'&&d.state==='APPROVED'?'已下架':states[d.state]
  function content(data,index,loading){
    if(data){counts=data.counts;items=data.items.list}
    const nav=countedTabs(labels,tabs.map(k=>counts[k.toLowerCase()]??'–'),index,'studio')
    return row('<h1>创作者中心</h1>'+action('发布作品','new','primary','plus'),'page-title')+
      searchTabs(nav,search('搜索作品名称、类型或来源','studio-query'))+'<div class="studio-list">'+
      (!data?loading:remote('studio',data.items,list=>list.map(d=>{
        const stage=['DRAFT','PENDING','APPROVED','REJECTED'].indexOf(d.state)
        return row(`<div class="preview-small">${picture(d.coverUrl)}</div><div class="grow">
          <div class="submission-title"><h3>${esc(d.title)}</h3><span class="stage stage-${stage}">${stateLabel(d)}</span></div>
          <small>${kindNames[d.kind]} · 第 ${d.versionNo} 版</small>${d.reason?'<p class="error">'+esc(d.reason)+'</p>':''}</div>`+
          act(action('版本记录','versions:'+d.workId,'plain')+action(['继续编辑','审核进度','更新版本','修改投稿'][stage]||'详情','draft:'+d.versionId,'mini')),'hub-row submission')
      }).join('')||'<div class="blank">暂无匹配的作品</div>'))+'</div>'
  }
  async function history(id,n=0){
    const data=await api.get('/studio/works/'+id+'/versions',{pageNo:n+1,pageSize})
    listPages.set('versions',n)
    modal('版本记录',remote('versions',data,list=>list.map(d=>row(`<span>第 ${d.versionNo} 版 · ${esc(d.title)}</span>`+action(stateLabel(d),'draft:'+d.versionId,'mini'))).join('')))
    dlg.dataset.work=id
  }
  function clear(){
    draft=null;dirty=saving=false;leaveAction=null;counts={};items=[];media.collect()
  }
  function start(version={}){
    const asset=id=>version.assets?.find(a=>a.assetId===id)
    const file=(id,name)=>id?{assetId:id,name,url:esc(safeUrl(asset(id)?.previewUrl))}:null
    draft={...version,kind:version.kind||'TEMPLATE',title:version.title||'',desc:version.bodyMd||'',
      cover:file(version.coverId,'当前封面'),video:file(version.demoId,'演示视频'),
      images:(version.images||[]).map(i=>({...i,url:safeUrl(asset(i.assetId)?.previewUrl)}))}
    dirty=false;closeDialog();reload();window.scrollTo(0,0)
  }
  function editor(){
    const d=draft
    const radio=Object.entries(kindNames).map(([k,label])=>`<label><input name="publish-kind" type="radio" value="${k}"
      ${d.kind===k?'checked':''} ${d.versionId?'disabled':''}><span>${icon(({TEMPLATE:'desk',WIDGET:'box',SKIN:'skin',WALLPAPER:'picture'})[k])}${label.replace(/^桌面/,'')}</span></label>`).join('')
    return `<section class="publish-page">${action('返回创作者中心','editorBack','plain publish-back','back')}
      <h1 id="publish-heading">${d.versionId?'编辑作品 · 第 '+d.versionNo+' 版':'发布作品'}</h1>
      <div class="publish-body"><div class="stack"><fieldset class="publish-kind"><legend>作品类型</legend><div>${radio}</div></fieldset>
      <label id="kind-options">作品分类<select id="subtype"></select></label>
      <label>作品文件<input type="file" id="artifact"><small id="artifact-name"></small></label>
      <label>作品名称<input id="submission-name" maxlength="32" value="${esc(d.title)}" placeholder="为作品起个名字"></label>
      <div id="work-media"><div data-upload="cover"></div><div data-upload="video"></div></div>
      <small>保存草稿或提交时会上传所选文件、封面、演示视频及介绍图片。草稿可以稍后补充文件。</small></div>
      ${workDescription.editor(d)}</div>
      <div class="publish-footer"><label class="check"><input type="checkbox" id="rights">我拥有发布权限，已确认内容可以公开</label>
      ${act((d.versionId?action('删除草稿','deleteDraft:'+d.versionId,'remove-action','trash'):'')+action('保存草稿','stash')+action('提交审核','submit','primary'))}</div>
      <div class="error" id="publish-error" role="alert"></div></section>`
  }
  function mount(){
    const root=$('.publish-page')
    if(!root||!draft)return
    const d=draft,sub=$('#subtype'),file=$('#artifact')
    const refresh=()=>{
      const options=Object.entries(subtypes[d.kind])
      $('#kind-options').hidden=!options.length
      sub.replaceChildren(...options.map(([k,title])=>new Option(title,k,false,d.subtype===k)))
      d.subtype=sub.value||undefined
      file.accept=d.kind==='TEMPLATE'?'.kongtemplate,.json':d.kind==='WALLPAPER'?'image/png,image/jpeg,image/webp,video/mp4,video/webm':'.kong'
      $('#artifact-name').textContent=d.file?.name||(d.artifactId?'已关联当前版本文件':file.accept)
    }
    refresh()
    $('.publish-kind').onchange=e=>{d.kind=e.target.value;d.file=null;d.dependencies=[];delete d.artifactId;file.value='';refresh()}
    sub.onchange=()=>{d.subtype=sub.value}
    file.onchange=()=>{d.file=file.files[0];refresh()}
    $('#submission-name').oninput=e=>{d.title=e.target.value}
    root.oninput=()=>{dirty=true;$('#publish-error').textContent=''}
    root.addEventListener('click',e=>{if(e.target.closest('.remove-action'))dirty=true},true)
    media.mount(d);workDescription.mount(d,media)
    $('#introduction').maxLength=20000
    $('#intro-images').accept='image/jpeg,image/png,image/webp'
    root.querySelector('[data-md="link"]')?.remove()
  }
  function leave(done){
    if(saving){toast('正在保存，请稍候');return}
    if(!dirty){clear();done();return}
    leaveAction=done
    modal('离开编辑页','尚有未保存的内容。',btn('取消','close')+action('放弃更改','discard')+action('保存草稿','saveLeave','primary'))
  }
  async function save(submit,after){
    const d=draft,root=$('.publish-page')
    if(!d||saving)return
    if(!d.title.trim())throw Error('请填写作品名称')
    if(root.querySelector('[aria-busy=true]'))throw Error('请等待素材读取完成')
    if(submit&&(!$('#rights').checked||!d.cover||!(d.file||d.artifactId)||!d.desc.trim()))
      throw Error('提交前请补充作品文件、封面和介绍，并确认发布权限')
    saving=true;root.inert=true
    try{
      workDescription.prune(d)
      const upload=async (item,purpose)=>{
        if(!item)return
        if(!item.assetId)item.assetId=await api.upload(await (await fetch(item.url)).blob(),purpose)
        return item.assetId
      }
      if(d.images.length>32||d.desc.length>20000)throw Error('介绍最多包含 2 万字和 32 张图片')
      if(d.file){
        if(d.kind==='TEMPLATE'){
          const {templateDependencies}=await import('../template-layout.js')
          d.dependencies=await templateDependencies(d.file,d.dependencies)
        }
        d.artifactId=await api.upload(d.file,'ARTIFACT')
        d.file=null
      }
      const images=[]
      for(const img of d.images)images.push({key:img.key,assetId:await upload(img,'INLINE')})
      const payload={title:d.title.trim(),subtype:d.subtype,bodyMd:d.desc,artifactId:d.artifactId,images,
        coverId:await upload(d.cover,'COVER'),demoId:await upload(d.video,'DEMO'),
        dependencies:(d.dependencies||[]).map(({versionId,required})=>({versionId,required}))}
      if(draft!==d)return
      const saved=d.versionId?await api.put('/studio/versions/'+d.versionId,{...payload,revision:d.revision}):
        await api.post('/studio/works',{...payload,kind:d.kind})
      if(draft!==d)return
      d.versionId=saved.versionId;d.revision=saved.revision
      if(submit)await api.post('/studio/versions/'+d.versionId+'/submissions',{revision:d.revision,rightsConfirmed:true})
      clear();closeDialog();query='';listPages.delete('studio')
      if(after)setTimeout(after,0);else reload()
      toast(submit?'作品已提交审核':'草稿已保存')
    }finally{saving=false;root.inert=false}
  }
  async function handle(k,id){
    if(!['new','draft','versions','createVersion','deleteDraft','removeDraft','editorBack','discard','stash','submit','saveLeave'].includes(k))return false
    if(page!==3)throw Error('请在创作者中心操作')
    switch(k){
      case 'new':start();break
      case 'versions':await history(id);break
      case 'draft':{
        const d=await api.get('/studio/versions/'+id)
        if(d.state==='DRAFT'){start(d);break}
        const based=['APPROVED','REJECTED'].includes(d.state)
        modal('作品详情',`<h3>${esc(d.title)}</h3><small>第 ${d.versionNo} 版 · ${stateLabel(d)}</small>
          ${d.reason?'<p class="error">'+esc(d.reason)+'</p>':''}<p>${esc(d.bodyMd)}</p>`,
          btn('关闭','close')+(based?action('创建新版本','createVersion:'+id,'primary'):''))
        dlg.dataset.work=d.workId
        break
      }
      case 'createVersion':start(await api.post('/studio/works/'+dlg.dataset.work+'/versions',{basedOnId:id}));break
      case 'deleteDraft':modal('删除草稿','只删除当前草稿，已发布版本保留。',btn('取消','close')+action('确认删除','removeDraft:'+id,'danger'));break
      case 'removeDraft':await api.del('/studio/versions/'+id,{revision:draft.revision});clear();closeDialog();reload();break
      case 'editorBack':leave(reload);break
      case 'discard':{const next=leaveAction;clear();closeDialog();if(next)setTimeout(next,0);break}
      case 'saveLeave':closeDialog();await save(false,leaveAction);break
      default:await save(k==='submit')
    }
    return true
  }
  return {fetchPage,editor,mount,history,clear,editing:()=>!!draft,leave,content,handle}
}
