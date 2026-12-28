// Only the creator's draft and accepted editions keep session-local media URLs.
function createWorkMedia(submissions){
  const urls=new Set()
  const release=url=>{if(urls.delete(url))URL.revokeObjectURL(url)}
  function collect(editing){
    const keep=new Set()
    for(const item of [...submissions,editing]){
      if(item?.cover)keep.add(item.cover.url)
      if(item?.video)keep.add(item.video.url)
      for(const img of item?.images||[])keep.add(img.url)
    }
    for(const url of urls)if(!keep.has(url))release(url)
  }
  async function readImage(file,root){
    const url=URL.createObjectURL(file)
    try{
      await verify('cover',url)
      if(root.isConnected){urls.add(url);return url}
    }catch{/* The editor reports unreadable images together. */}
    URL.revokeObjectURL(url)
  }
  function artwork(item,play=false){
    const cover=item.cover?.url||''
    const image=cover?`<img class="cover submitted-cover" src="${esc(cover)}" alt="${esc(item.title)}">`:
      `<span class="cover submitted-cover package-icon" aria-label="封面暂时无法加载">${icon('box')}</span>`
    if(!play||!item.video)return image
    return `<video class="cover submitted-video" controls muted autoplay loop playsinline
      ${cover?`poster="${esc(cover)}"`:''} src="${esc(item.video.url)}" aria-label="${esc(item.title)}演示视频"></video>`
  }
  main.addEventListener('error',({target})=>{
    if(!target.matches?.('.submitted-video,.submitted-cover')||target.dataset.coverFallback)return
    target.dataset.coverFallback='true'
    if(target.matches('.submitted-video')){
      const img=new Image()
      img.className='cover submitted-cover'
      img.alt='演示视频暂时无法播放，已显示封面'
      img.src=target.poster
      target.replaceWith(img)
    }else{
      const fallback=document.createElement('span')
      fallback.className='cover submitted-cover package-icon'
      fallback.setAttribute('aria-label','封面暂时无法加载')
      fallback.innerHTML=icon('box')
      target.replaceWith(fallback)
    }
  },true)
  function verify(key,url){
    if(key==='cover'){
      const img=new Image()
      img.src=url
      return img.decode()
    }
    return new Promise((resolve,reject)=>{
      const video=document.createElement('video')
      video.preload='auto'
      video.muted=true
      const finish=ok=>{
        clearTimeout(timer)
        video.onloadeddata=video.onerror=null
        video.removeAttribute('src')
        video.load()
        ok?resolve():reject()
      }
      const timer=setTimeout(()=>finish(false),15000)
      video.onloadeddata=()=>finish(video.videoWidth>0&&video.videoHeight>0)
      video.onerror=()=>finish(false)
      video.src=url
    })
  }
  function mount(d){
    const root=$('#work-media')
    const types={cover:['作品封面','image/jpeg,image/png,image/webp','JPG、PNG、WebP'],video:['演示视频','video/mp4,video/webm','MP4、WebM']}
    const pending=new Set()
    function paint(key){
      const [name,accept,formats]=types[key],file=d[key]
      const node=root.querySelector('[data-upload="'+key+'"]')
      const preview=file?(key==='cover'?artwork(d):`<video src="${file.url}" preload="metadata" muted playsinline></video>`):icon(key==='cover'?'picture':'film')
      node.innerHTML=`<div class="upload-caption">${name}<small>${key==='cover'?'必传':'可选'}</small></div>
        <input type="file" id="upload-${key}" accept="${accept}" aria-label="${name}" hidden>
        <button type="button" class="media-picker" aria-label="${file?'更换':'上传'}${name}" title="${file?esc(file.name):formats}">
        ${preview}${file?'':`<span>上传${name}</span>`}</button>
        <div class="upload-meta"><small>${file?esc(file.name):formats}</small>
        ${file?`<button type="button" aria-label="移除${name}" class="remove-action">${icon('trash')}</button>`:''}</div>`
      const input=node.querySelector('input')
      node.querySelector('.media-picker').onclick=()=>input.click()
      if(file)node.querySelector('.remove-action').onclick=()=>{
        delete d[key];paint(key);collect(d)
      }
      input.onchange=async()=>{
        const picked=input.files[0]
        input.value=''
        if(!picked||pending.has(key))return
        const err=$('#publish-error')
        if(!accept.split(',').includes(picked.type)){err.textContent=name+'支持 '+formats;return}
        pending.add(key)
        root.setAttribute('aria-busy','true')
        node.querySelectorAll('button').forEach(b=>b.disabled=true)
        node.querySelector('.upload-meta small').textContent='正在读取…'
        err.textContent=''
        const url=URL.createObjectURL(picked)
        try{
          await verify(key,url)
          if(!root.isConnected){URL.revokeObjectURL(url);return}
          urls.add(url)
          d[key]={name:picked.name,url}
          collect(d)
        }catch{
          URL.revokeObjectURL(url)
          err.textContent='无法读取'+name+'，请检查文件或更换格式。'
        }finally{
          pending.delete(key)
          if(!pending.size)root.removeAttribute('aria-busy')
          if(root.isConnected)paint(key)
        }
      }
    }
    paint('cover');paint('video')
  }
  return {artwork,mount,collect,readImage}
}
