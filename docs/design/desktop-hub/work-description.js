// The editor preview and published page use the same offline Markdown renderer.
const workDescription=(()=>{
  const md=markdownit({html:false,breaks:true})
  const checkLink=md.validateLink
  md.validateLink=url=>/^(?:https?:\/\/|image-\d+$)/i.test(url)&&checkLink(url)
  md.renderer.rules.link_open=(tokens,i,options,env,self)=>{
    const token=tokens[i]
    if(!/^https?:\/\//i.test(token.attrGet('href')))token.attrSet('href','#')
    token.attrSet('target','_blank')
    token.attrSet('rel','noopener noreferrer')
    return self.renderToken(tokens,i,options)
  }
  // Image identifiers refer only to this submission. Never fetch an arbitrary URL.
  md.renderer.rules.image=(tokens,i,options,env)=>{
    const token=tokens[i],key=token.attrGet('src')
    const source=env.images.find(img=>img.key===key)
    if(!source)return '<span class="muted">[图片未上传]</span>'
    env.used?.add(key)
    return `<img loading="lazy" src="${esc(source.url)}" alt="${esc(token.content)}">`
  }
  function render(item,used){
    return md.render(item.desc,{images:item.images||[],used})
  }
  function prune(item){
    if(!item.images?.length)return
    const used=new Set()
    render(item,used)
    item.images=item.images.filter(img=>used.has(img.key))
  }
  const tools=[
    ['heading','标题','H','## ','','小标题'],
    ['bold','加粗','<strong>B</strong>','**','**','粗体文字'],
    ['italic','斜体','<em>I</em>','*','*','斜体文字'],
    ['list','列表','<svg viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1"/></svg>','- ','','列表项'],
    ['quote','引用','<svg viewBox="0 0 24 24"><path d="M4 4v16M9 7h11M9 12h8M9 17h11"/></svg>','> ','','引用内容'],
    ['code','行内代码','<svg viewBox="0 0 24 24"><path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"/></svg>','`','`','代码'],
    ['link','链接','<svg viewBox="0 0 24 24"><path d="m10 14 4-4m-6 1-3 3a4 4 0 0 0 6 6l3-3m2-4 3-3a4 4 0 0 0-6-6l-3 3"/></svg>','[','](https://)','链接文字']
  ]
  function editor(d){
    return `<section class="description-field">
      <div class="spread"><label for="introduction">作品介绍</label>
        <div class="switch"><button data-md="edit" class="active" aria-pressed="true">编辑</button><button data-md="preview" aria-pressed="false">预览</button></div>
      </div>
      <div class="md-box">
        <div class="md-tools" role="group" aria-label="Markdown 格式">
          ${tools.map(([key,title,glyph])=>`<button class="plain" data-md="${key}" title="${title}" aria-label="${title}">${glyph}</button>`).join('')}
          <button class="plain" data-md="upload" aria-label="插入图片" title="插入图片">${icon('picture')}图片</button>
          <input hidden id="intro-images" type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif,image/avif">
        </div>
        <textarea id="introduction" rows="12" placeholder="介绍作品的亮点、使用方法和注意事项…" aria-describedby="md-hint">${esc(d.desc)}</textarea>
        <div hidden class="work-prose" id="md-preview" tabindex="0"></div>
        <small id="md-hint">支持 Markdown，可拖入或粘贴图片</small>
      </div>
    </section>`
  }
  function mount(d,media){
    const root=$('.description-field'),field=$('#introduction'),picker=$('#intro-images')
    const preview=$('#md-preview'),hint=$('#md-hint'),help=hint.textContent
    d.images??=[]
    function showPreview(on){
      if(on&&!field.hidden)preview.style.height=field.offsetHeight+'px'
      field.hidden=on
      root.querySelector('.md-tools').hidden=on
      preview.hidden=!on
      hint.hidden=on
      for(const b of root.querySelectorAll('.switch button')){
        const active=on===(b.dataset.md==='preview')
        b.setAttribute('aria-pressed',active)
        b.classList.toggle('active',active)
      }
      if(on){
        preview.innerHTML=render(d)||'<small>还没有填写作品介绍</small>'
        preview.scrollTop=0
      }
      else field.focus()
    }
    function insert(value,start,end){
      field.focus()
      field.setRangeText(value,start,end,'end')
      field.dispatchEvent(new Event('input',{bubbles:true}))
    }
    async function addImages(files){
      if(!files.length||root.hasAttribute('aria-busy'))return
      const prior=field.value,start=field.selectionStart,end=field.selectionEnd
      root.setAttribute('aria-busy','true')
      hint.textContent='正在读取图片…'
      const blocks=[]
      let failed=false,uploadError
      try{
        for(const file of files){
          if(!root.isConnected)break
          if(!picker.accept.split(',').includes(file.type)){failed=true;continue}
          const url=await media.readImage(file,root)
          if(!url){failed=true;continue}
          const key='image-'+(Number(d.images.at(-1)?.key.slice(6)||0)+1)
          const label=file.name.replace(/\.[^.]+$/,'').replace(/[\[\]\\\r\n]/g,' ').trim()||'图片'
          let assetId
          try{assetId=media.upload?await media.upload(file,'INLINE'):undefined}catch(error){failed=true;uploadError??=error;continue}
          d.images.push({key,url,assetId,file:assetId?undefined:file})
          blocks.push(`![${label}](${key})`)
        }
        if(!root.isConnected)return
        if(blocks.length){
          const from=prior===field.value?start:field.selectionStart
          const to=prior===field.value?end:from
          const prefix=from&&!field.value.slice(0,from).endsWith('\n')?'\n':''
          insert(prefix+blocks.join('\n\n')+'\n',from,to)
          if(!preview.hidden)showPreview(true)
        }
        if(failed)hubToast(uploadError?.name==='AbortError'?'已取消介绍图片上传':uploadError?.message||'介绍图片读取失败，请检查文件格式和大小')
      }finally{root.removeAttribute('aria-busy');hint.textContent=help}
    }
    field.oninput=()=>{d.desc=field.value}
    picker.onchange=()=>{addImages([...picker.files]);picker.value=''}
    field.onpaste=e=>{
      if(e.clipboardData.files.length){e.preventDefault();addImages([...e.clipboardData.files])}
    }
    for(const type of ['dragover','drop'])root.addEventListener(type,e=>{
      if(!e.dataTransfer.types.includes('Files'))return
      e.preventDefault()
      if(type==='drop'){if(!preview.hidden)showPreview(false);addImages([...e.dataTransfer.files])}
    })
    root.onclick=e=>{
      const key=e.target.closest('button')?.dataset.md
      if(!key)return
      if(key==='upload')return picker.click()
      if(key==='edit'||key==='preview')return showPreview(key==='preview')
      const [,,,left,right,placeholder]=tools.find(t=>t[0]===key)
      const from=field.selectionStart,to=field.selectionEnd
      const block=['heading','list','quote'].includes(key)
      const prefix=block&&from&&field.value[from-1]!=='\n'?'\n':''
      const text=field.value.slice(from,to)||placeholder
      const content=block?text.split('\n').join('\n'+left):text
      insert(prefix+left+content+right,from,to)
      const pos=from+prefix.length+left.length
      if(key==='link')field.setSelectionRange(pos+content.length+2,pos+content.length+10)
      else field.setSelectionRange(pos,pos+content.length)
    }
    field.onkeydown=e=>{
      if(!e.ctrlKey||e.isComposing)return
      const key={b:'bold',i:'italic'}[e.key.toLowerCase()]
      if(key){e.preventDefault();root.querySelector('[data-md="'+key+'"]').click()}
    }
  }
  return {render,prune,editor,mount}
})()
