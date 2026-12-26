import {templateDependencies} from './template-layout.js';
import {h,heading,button as btn,tabs,search,options,pages,empty,markdown,kinds,types} from './view.js';

const statuses={DRAFT:'草稿',PENDING:'审核中',APPROVED:'已通过',REJECTED:'未通过',REVOKED:'已撤销',DISCARDED:'已删除'};
const categories={ALL:'我的作品',DRAFT:'草稿箱',PENDING:'审核中',PUBLISHED:'已发布',REJECTED:'未通过',OFFLINE:'已下架'};
const back=btn('back','返回','back');
const encode=encodeURIComponent;
let previews=[];
export function releasePreviews(){previews.forEach(url=>URL.revokeObjectURL(url));previews=[];}

export async function studio(api,r){
  if(r.section==='editor'){
    const draft=r.id?await api.get('/studio/versions/'+encode(r.id)):{kind:'WIDGET',images:[],dependencies:[]};
    r.draft=draft;r.inline=new Map();
    const upload=(name,label,accept)=>`<label class="hb-upload">${label}${draft[name+'Id']?' · 已上传':''}
      <input type="file" name="${name}" accept="${accept}"></label>`;
    return heading(r.id?'编辑草稿':'发布作品',back)+`<section class="hb-scroll"><form class="hb-form hb-editor">
      <div class="hb-actions"><label>作品类型<select name="kind" ${r.id?'disabled':''}>${options(kinds,draft.kind)}</select></label>
      <label ${draft.kind==='TEMPLATE'?'hidden':''}>分类<select name="subtype">${options(types[draft.kind],draft.subtype)}</select></label></div>
      <label>作品名称<input name="title" maxlength="32" value="${h(draft.title||'')}" required></label>
      ${upload('artifact','作品文件',accept(draft.kind))}
      <div class="hb-actions">${upload('cover','作品封面 · 必填','image/png,image/jpeg,image/webp')}${upload('demo','演示视频 · 选填','video/mp4,video/webm')}</div>
      <div class="hb-line"><b>作品介绍 · Markdown</b><div class="hb-actions">
       <label class="hb-file">插入图片<input type="file" name="inline" accept="image/png,image/jpeg,image/webp"></label>${btn('preview','预览')}</div></div>
      <textarea name="bodyMd" rows="8" maxlength="20000" placeholder="介绍作品特色和使用方法">${h(draft.bodyMd||'')}</textarea>
      <article class="hb-md" hidden></article>
      <label class="hb-check"><input type="checkbox" name="rights">我确认拥有作品及所用素材的发布授权</label>
      <div class="hb-actions">${btn('save','保存草稿')+btn('publish','提交审核','check','hb-primary')}</div>
      </form></section>`;
  }
  const versions=r.section==='versions',tab=r.tab||'ALL';
  const [stats,data]=await Promise.all([versions?null:api.get('/studio/counts'),
    api.get(versions?'/studio/works/'+encode(r.id)+'/versions':'/studio/works',
      {pageNo:r.page,pageSize:6,q:versions?undefined:r.q,tab:versions?undefined:tab})]);
  const headingLine=versions?heading('投稿记录',back):heading('创作者中心',btn('new','发布作品','plus','hb-primary'))+
    tabs('tab',Object.fromEntries(Object.entries(categories).map(([key,title])=>[key,title+' '+stats[key.toLowerCase()]])),tab)+search('搜索作品',r.q);
  return headingLine+`<section class="hb-scroll">${data.list.map(w=>{
    let actions='';
    if(w.state==='DRAFT')actions=btn('draft:'+w.versionId,'编辑')+btn('discard:'+w.versionId,'删除','','hb-danger');
    if(['REJECTED','APPROVED'].includes(w.state))actions=`<button data-work="${h(w.workId)}" data-hub="revise:${h(w.versionId)}">${w.state==='REJECTED'?'修改':'发布更新'}</button>`;
    return `<article class="hb-entry"><span><b>${h(w.title)}</b><small>${kinds[w.kind]} · ${statuses[w.state]}${w.versionNo>1?' · v'+h(w.versionNo):''} ${h(w.reason||'')}</small></span>
      <div class="hb-actions">${actions}${versions?'':btn('versions:'+w.workId,'投稿记录')}</div></article>`;
  }).join('')||empty('暂无作品')}</section>`+pages(data.total,r.page);
}
function accept(kind){return kind==='WALLPAPER'?'image/*,video/*':kind==='TEMPLATE'?'.json':'.kong';}
export function updateEditor(target,r){
  const form=target.closest('form');
  if(!form)return;
  const {kind,subtype,artifact,bodyMd}=form.elements;
  if(target===kind){
    subtype.innerHTML=options(types[kind.value]);subtype.closest('label').hidden=kind.value==='TEMPLATE';
    artifact.accept=accept(kind.value);artifact.value='';
  }
  if(target.name==='inline'&&target.files[0]){
    const key='image-'+crypto.randomUUID().slice(0,8);
    r.inline.set(key,target.files[0]);target.value='';
    bodyMd.setRangeText('![作品图片]('+key+')',bodyMd.selectionStart,bodyMd.selectionEnd,'end');bodyMd.focus();
  }
  if(target.dataset.hub==='preview'){
    const preview=form.querySelector('.hb-md');
    releasePreviews();
    if(preview.hidden){
      const images=r.draft.images.map(x=>({...x,url:r.draft.assets?.find(a=>a.assetId===x.assetId)?.previewUrl}));
      for(const [key,file] of r.inline){
        const url=URL.createObjectURL(file);previews.push(url);images.push({key,url});
      }
      preview.innerHTML=markdown(bodyMd.value,images);
    }
    bodyMd.hidden=!bodyMd.hidden;preview.hidden=!preview.hidden;
    target.textContent=preview.hidden?'预览':'编辑';
  }
}
export async function saveDraft(api,r,form,publish,notice){
  if(form.dataset.busy)return Promise.reject(Error('正在保存，请稍候'));
  if(!form.reportValidity())throw Error('请填写作品名称');
  const d=r.draft,f=form.elements,kind=f.kind.value;
  const data={title:f.title.value.trim(),bodyMd:f.bodyMd.value,subtype:f.subtype.value||undefined,
    images:[],dependencies:d.dependencies.map(({versionId,required})=>({versionId,required}))};
  if(!data.title)throw Error('请填写作品名称');
  if(publish&&(!f.rights.checked||!data.bodyMd.trim()||(!f.cover.files.length&&!d.coverId)||(!f.artifact.files.length&&!d.artifactId)))
    throw Error('请补全作品文件、封面和介绍，并确认发布授权');
  if(kind==='TEMPLATE'&&f.artifact.files[0]){
    data.dependencies=await templateDependencies(f.artifact.files[0],data.dependencies);
    d.dependencies=data.dependencies;
  }
  form.dataset.busy='true';form.inert=true;
  try{
    for(const name of ['cover','artifact','demo']){
      const file=f[name].files[0];
      if(file){
        d[name+'Id']=await api.upload(file,name.toUpperCase());f[name].value='';
        f[name].closest('label').firstChild.textContent=name==='demo'?'演示视频 · 已上传':name==='cover'?'作品封面 · 已上传':'作品文件 · 已上传';
      }
      if(d[name+'Id'])data[name+'Id']=d[name+'Id'];
    }
    for(const ref of d.images)if(data.bodyMd.includes(']('+ref.key+')'))data.images.push(ref);
    for(const [key,file] of r.inline)if(data.bodyMd.includes(']('+key+')')){
      data.images.push({key,assetId:await api.upload(file,'INLINE')});
    }

    const saved=d.versionId?await api.put('/studio/versions/'+encode(d.versionId),{...data,revision:d.revision}):
      await api.post('/studio/works',{...data,kind});
    r.id=saved.versionId;r.draft=saved;r.inline.clear();f.kind.disabled=true;
    if(publish)await api.post('/studio/versions/'+encode(saved.versionId)+'/submissions',{revision:saved.revision,rightsConfirmed:true});
    notice(publish?'已提交审核':'草稿已保存');
  }finally{form.inert=false;delete form.dataset.busy;}
}
