import {h,icon,avatar,handle,ask,button as btn,heading,tabs,pages,options,empty,media,search,kinds,types,markdown} from './view.js';
import {download} from './api.js';
import {studio,saveDraft,updateEditor,releasePreviews} from './studio.js';
import {profile,regionChange,saveProfile,contactForm,contactAction} from './profile.js';

const esc=encodeURIComponent;
const date=iso=>new Date(iso).toLocaleDateString('zh-CN');
const row=(left,right='')=>`<article class="hb-entry"><div>${left}</div><div class="hb-actions">${right}</div></article>`;
const scroll=content=>`<section class="hb-scroll">${content}</section>`;
const backButton=btn('back','返回','back','hb-plain');
const member=p=>`<button class="hb-person hb-plain" data-hub="author:${h(p.userId)}">${avatar(p)}<span>${h(p.nickname)}<small>${handle(p)}</small></span></button>`;
const follow=(person,me)=>person.userId===me.userId?'':btn((person.following?'unfollow:':'follow:')+person.userId,person.following?'已关注':person.followsMe?'回关':'关注');
function card(work){
  return `<button class="hb-tile" data-hub="work:${h(work.workId)}"><img loading="lazy" alt="" src="${media(work.coverUrl)}">
    <b>${h(work.title)}</b><small>${kinds[work.kind]} · ${h(work.author.nickname)} · ${h(work.downloads)} 次下载</small></button>`;
}
function tiles(items){
  return `<div class="hb-grid">${items.map(x=>x.available===false?
    `<div class="hb-unavailable">${h(x.title)} · 已下架</div>`:card(x.card||x)).join('')}</div>`;
}
function list(data,route,draw=tiles,size=6){
  return scroll(data.list.length?draw(data.list):empty(route.q?'没有匹配的结果':'暂无内容'))+pages(data.total,route.page,size);
}
function filters(route){
  return `<div class="hb-line">${tabs('kind',{'':'全部',...kinds},route.kind)}${search('搜索作品或作者',route.q)}</div>`+
    (route.kind&&Object.keys(types[route.kind]).length?tabs('subtype',{'':'全部',...types[route.kind]},route.subtype||'','hb-seg'):'');
}
function inbox(items){
  return items.map(x=>row(`<button class="hb-plain" data-hub="message:${h(x.id)}">${x.isRead?'':'<i class="hb-dot"></i>'}${h(x.title)}</button>`,
    `<small>${date(x.createdAt)}</small>`+btn('deleteMessage:'+x.id,'删除','','hb-plain hb-danger'))).join('');
}
function reviews(work,data,route,me){
  const parent=route.parent;
  const compose=parent&&work.author.userId!==me.userId?'':`<form class="hb-review"><textarea name="body" maxlength="2000" placeholder="${parent?'写回复':'写下你的评价，或晒出你的桌面'}"></textarea>
    <div class="hb-images"></div><div class="hb-line"><label class="hb-file">${icon('picture')}晒桌面 / 添加图片<input type="file" accept="image/png,image/jpeg,image/webp" multiple name="reviewFiles"></label>
    ${btn('review','发布','','hb-primary')}</div></form>`;
  const entries=data.list.map(r=>`<div class="hb-comment">${member(r.author)}<p>${h(r.body)}</p>
    <div class="hb-images">${r.images.map(url=>`<img src="${media(url)}" alt="评价图片">`).join('')}</div>
    <div class="hb-actions"><small>${date(r.createdAt)}</small>${parent?'':btn('replies:'+r.reviewId,'回复 '+r.replyCount,'','hb-plain')}
    ${r.author.userId===me.userId?btn('deleteReview:'+r.reviewId,'删除','','hb-plain hb-danger'):btn('reportReview:'+r.reviewId,'举报','','hb-plain')}</div></div>`).join('');
  return `<section id="hb-reviews"><div class="hb-line"><h2>${parent?'回复':'评价'} ${h(data.total)}</h2>${parent?btn('replies:','所有评价'):''}</div>
    ${compose}${entries}${pages(data.total,route.page,6,'reviewPage')}</section>`;
}
function detail(work,route,me){
  const w=work;
  const art=w.demoUrl?`<video autoplay muted playsinline loop controls poster="${media(w.coverUrl)}" src="${media(w.demoUrl)}"></video>`:'';
  return `<div class="hb-hero"><img alt="" src="${media(w.coverUrl)}">${art}</div>
    <div class="hb-line">${member(w.author)}<div class="hb-actions">${follow(w.author,me)}${btn('report','举报','flag','hb-plain')}</div></div>
    <div class="hb-line"><div class="hb-actions">${btn('like',w.liked?'已赞':'点赞','check')+btn('favorite',w.favorite?'已收藏':'收藏','star')+btn('share','分享码','share')}
    ${w.acquired?`<select aria-label="评分" data-stars>${options({'':'评分',1:'1 星',2:'2 星',3:'3 星',4:'4 星',5:'5 星'},String(w.myStars||''))}</select>`:''}</div>
    ${btn(w.acquired?'download':'acquire',w.acquired?'下载文件':'免费获取','down','hb-primary')}</div>
    <small>${kinds[w.kind]} · ${h(w.downloads)} 次下载 · ${h(w.likeCount)} 人点赞 · ${h(w.avgStars??'暂无评分')}</small>
    <article class="hb-md">${markdown(w.bodyMd,w.images)}</article>
    ${w.manifest.permissions.length?`<p>声明权限　${h(w.manifest.permissions.join('、'))}</p>`:''}
    ${w.dependencies.length?'<h2>模板资源</h2>'+w.dependencies.map((d,i)=>row(h(d.title)+' · '+(d.required?'必需':'可选'),
      d.available?btn('dependency:'+i,d.acquired?'下载':'获取'):'不可用')).join(''):''}`;
}

export function createCommunity({api,notice,go,back,reload,leave,getMe,setMe,getRoute}){
  let challenge,contact={},files=[],urls=[];
  // Only versions whose bytes this WebView verified are eligible for update checks.
  // A download is not evidence that a package has been installed.
  const downloaded=new Map();
  const clearImages=()=>{urls.forEach(url=>URL.revokeObjectURL(url));urls=[];files=[];};
  const clear=()=>{downloaded.clear();challenge=null;contact={};clearImages();releasePreviews();};
  const login=route=>heading(route.section==='explore'?'探索':'个人中心')+
    `<div class="hb-center"><form class="hb-form hb-login"><span class="hb-symbol">${icon(route.section==='explore'?'compass':'user')}</span>
      <h2>登录 Kongdesktop</h2><p>${route.section==='explore'?'发现桌面模板、壁纸、组件和皮肤':'查看已获取的作品、收藏和消息'}</p>
      <input name="mobile" type="tel" autocomplete="tel" placeholder="手机号" maxlength="11" pattern="1[0-9]{10}" required>
      <div class="hb-actions"><input name="code" placeholder="验证码" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required>
      ${btn('sms','获取验证码')}</div>
      <button type="submit" data-hub="login" data-submit class="hb-primary">登录</button>
      <small>首次验证成功将自动创建账号</small></form></div>`;
  async function render(r){
    const me=getMe(), {section,q,kind,subtype,page}=r;
    releasePreviews();clearImages();
    const query={pageNo:page,pageSize:6,q,kind,subtype};
    if(section==='explore'||section==='author'){
      let header;
      if(section==='author'){
        const p=await api.get('/authors/'+esc(r.id));query.authorId=p.userId;
        header=heading(p.nickname,backButton)+row(handle(p)+' · '+h(p.followerCount)+' 位粉丝',follow(p,me)+btn('reportUser:'+p.userId,'举报'));
      }else{
        query.feed=r.feed||'HOT';
        header=heading('探索',btn('resolve','输入分享码','code'))+tabs('feed',{HOT:'热门',FOLLOWING:'关注',LATEST:'最新'},query.feed,'hb-seg');
      }
      return header+filters(r)+list(await api.get('/works',query),r);
    }
    if(section==='account'){
      const p=await api.get('/me');if(getRoute()===r)setMe(p);
      const tab=r.tab||'library';
      const names={library:'已获取',favorites:'收藏',following:'关注',followers:'粉丝',messages:'消息',codes:'分享码'};
      const header=heading('个人中心',(tab==='library'&&downloaded.size?btn('updates','检查下载更新','down'):'')+btn('edit','编辑资料','pen'))+row(`<div class="hb-person">${avatar(p)}<span><b>${h(p.nickname)}</b><small>${handle(p)}</small></span></div>`,h(p.bio))+
        tabs('tab',names,tab);
      const grid=['library','favorites'].includes(tab);
      const codes=tab==='codes';
      const tools=grid?filters(r):codes?'':`<div class="hb-line">${search(tab==='messages'?'搜索消息':'搜索昵称或 @号',q)}
        ${tab==='messages'?btn('readAll','全部已读','check'):''}</div>`;
      const data=await api.get('/me/'+tab,grid?query:{pageNo:page,pageSize:codes?4:6,q:codes?undefined:q});
      if(page>1&&!data.list.length&&getRoute()===r){r.page--;reload();return '';}
      return header+tools+list(data,r,grid?tiles:tab==='messages'?inbox:items=>items.map(x=>codes?
        row(h(x.code),x.revoked?'已撤销':btn('revoke:'+x.code,'撤销')):row(member(x),follow(x,p))).join(''),codes?4:6);
    }
    if(section==='profile')return profile(me);
    if(section==='contact')return contactForm(contact);
    if(section==='message'){
      const m=await api.get('/me/messages/'+esc(r.id));
      return heading('消息详情',backButton)+scroll(`<h2>${h(m.title)}</h2><small>${date(m.createdAt)}</small>
        <p class="hb-body">${h(m.body)}</p><div class="hb-actions">${m.targetType==='WORK'?btn('work:'+m.targetId,'查看作品'):''}
        ${btn('deleteMessage:'+m.id,'删除消息','','hb-danger')}</div>`);
    }
    if(section==='work'){
      const w=r.code?await api.get('/codes/'+esc(r.code)):await api.get('/works/'+esc(r.id),{versionId:r.versionId});
      r.work=w;r.versionId=w.versionId;
      const data=await api.get('/works/'+esc(w.workId)+'/reviews',{pageNo:page,pageSize:6,parentId:r.parent});
      return heading(w.title,backButton)+scroll(detail(w,r,me)+reviews(w,data,r,me));
    }
    if(me.creatorStatus!=='ACTIVE')return empty('此账号没有创作者权限');
    return studio(api,r);
  }
  function change(target){
    const route=getRoute();
    if(target.matches('[data-stars]')){
      const path='/me/ratings/'+esc(route.work.workId);
      (target.value?api.put(path,{stars:Number(target.value)}):api.del(path)).then(reload).catch(error=>notice(error.message));
    }
    if(target.name==='reviewFiles'){
      clearImages();files=Array.from(target.files);
      if(files.length>9){files=[];target.value='';notice('最多选择 9 张图片');}
      urls=files.map(file=>URL.createObjectURL(file));
      target.form.querySelector('.hb-images').innerHTML=urls.map(url=>`<img src="${url}" alt="待发布">`).join('')+(files.length?btn('clearImages','移除图片'):'');
    }
    if(route.section==='editor')updateEditor(target,route);
    if(route.section==='profile')regionChange(target);
  }
  async function action(name,value,target){
    const route=getRoute(),w=route.work,me=getMe(),form=target.closest('form');
    const origin=route.origin||route.section;
    const body=form?Object.fromEntries(new FormData(form)):{};
    const id=esc(value);
    switch(name){
    case 'sms':{
      if(!form.elements.mobile.reportValidity())return;
      const mobile=body.mobile;
      const result=await api.post('/auth/challenges',{mobile});
      challenge={mobile,challengeId:result.challengeId};notice('验证码已发送');
      let time=Number(result.resendAfter);
      if(!Number.isFinite(time)||time<=0)return;
      target.dataset.cooldown='';target.textContent=time+' 秒后重发';
      const timer=setInterval(()=>{if(!target.isConnected||--time<=0){clearInterval(timer);delete target.dataset.cooldown;target.disabled=false;target.textContent='重新发送';}
        else{target.disabled=true;target.textContent=time+' 秒后重发';}},1000);return;
    }
    case 'login':
      if(!form.reportValidity())return;
      if(!challenge||challenge.mobile!==body.mobile)throw Error('请先获取当前手机号的验证码');
      setMe(await api.login({...challenge,code:body.code}));challenge=null;break;
    case 'logout':if(route.section==='editor'&&!await ask('放弃修改并退出登录？'))return;try{await api.logout();}finally{leave();}return;
    case 'edit':if(route.section==='editor'&&!await ask('放弃未保存的修改？'))return;go('profile',{origin:'account'},route.section!=='editor');return;
    case 'saveProfile':setMe(await saveProfile(api,form,me));back();return;
    case 'contact':contact={channel:value,verifyChannel:value==='EMAIL'&&!me.maskedEmail?'PHONE':value,step:'CURRENT'};go('contact',{origin:'account'});return;
    case 'contactCode':case 'contactVerify':
      await contactAction(api,name,body,contact,me,setMe,back,reload,notice);return;
    case 'updates':{
      const versionIds=Array.from(downloaded.values());
      const results=[];
      for(let i=0;i<versionIds.length;i+=100){
        results.push(...await api.post('/version-checks',{versionIds:versionIds.slice(i,i+100)}));
      }
      const available=results.filter(x=>x.available);
      if(!available.length){notice('本次下载的作品均已是最新版本');return;}
      for(const item of available){
        const current=await api.get('/works/'+esc(item.workId),{versionId:item.latestVersionId});
        const extra=item.addedPermissions?.length?'，新增权限为'+item.addedPermissions.join('、'):'';
        if(await ask('「'+current.title+'」有可用更新'+extra+'。打开详情？')){
          go('work',{origin,id:item.workId,versionId:item.latestVersionId});return;
        }
      }
      return;
    }
    case 'author':go('author',{id:value,origin});return;
    case 'work':go('work',{id:value,origin});return;
    case 'resolve':{const code=(await ask('请输入分享码',''))?.trim();if(code)go('work',{code,origin});return;}
    case 'message':go('message',{id:value,origin});return;
    case 'readAll':setMe({...me,...await api.put('/me/messages/read')});break;
    case 'deleteMessage':
      if(!await ask('确定删除这条消息？'))return;
      setMe({...me,...await api.del('/me/messages/'+id)});
      if(route.section==='message'){back();return;}break;
    case 'follow':case 'unfollow':await api[name==='follow'?'put':'del']('/me/following/'+id);break;
    case 'like':case 'favorite':await api[(name==='like'?w.liked:w.favorite)?'del':'put']('/me/'+name+'s/'+esc(w.workId));break;
    case 'share':{
      const share=await api.post('/versions/'+esc(w.versionId)+'/codes');
      await ask('复制分享码',share.code);return;
    }
    case 'revoke':if(await ask('撤销后无法再使用该分享码，确定撤销？'))await api.del('/codes/'+id);break;
    case 'dependency':case 'acquire':case 'download':{
      const item=name==='dependency'?w.dependencies[Number(value)]:w;
      await api.put('/me/library/'+esc(item.workId),{versionId:item.versionId,
        includeRequired:!item.acquired&&!!item.dependencies?.some(x=>x.required)&&(await ask('同时获取必需的模板资源？选择取消将仅获取模板。'))===true,
        shareCode:item===w?route.code:undefined});
      if(item.acquired){
        await download(api,item);
        if(getMe()?.userId===me.userId)downloaded.set(item.workId,item.versionId);
        notice(item.kind==='TEMPLATE'?'模板文件已校验，可保存到本机':'文件已校验，可在本地选择文件安装');return;
      }
      notice('已添加到已获取');break;
    }
    case 'clearImages':clearImages();form.elements.reviewFiles.value='';form.querySelector('.hb-images').replaceChildren();return;
    case 'review':{
      if(!body.body.trim()&&!files.length)throw Error('请输入评价或选择图片');
      const imageIds=[];
      for(const file of files)imageIds.push(await api.upload(file,'REVIEW'));
      await api.post('/works/'+esc(w.workId)+'/reviews',{versionId:w.versionId,body:body.body.trim(),imageIds,parentId:route.parent});
      clearImages();route.page=1;route.scrollReviews=true;break;
    }
    case 'deleteReview':if(await ask('确定删除这条评价？'))await api.del('/reviews/'+id);route.scrollReviews=true;break;
    case 'reviewPage':case 'replies':
      if(name==='replies')route.parent=value||undefined;
      route.page=name==='reviewPage'?Number(value):1;route.scrollReviews=true;break;
    case 'report':case 'reportReview':case 'reportUser':{
      const detail=(await ask('请说明举报原因',''))?.trim();if(!detail)return;
      await api.post('/reports',{targetType:name==='reportReview'?'REVIEW':name==='reportUser'?'USER':'VERSION',
        targetId:value||w.versionId,reason:'OTHER',detail});notice('举报已提交');return;
    }
    case 'new':go('editor',{origin:'studio'});return;
    case 'draft':go('editor',{id:value,origin:'studio'});return;
    case 'revise':{
      const draft=await api.post('/studio/works/'+esc(target.dataset.work)+'/versions',{basedOnId:value});
      go('editor',{id:draft.versionId,origin:'studio'});return;
    }
    case 'discard':if(await ask('确定删除草稿？'))await api.del('/studio/versions/'+id);break;
    case 'versions':go('versions',{origin:'studio',id:value});return;
    case 'preview':updateEditor(target,route);return;
    case 'save':case 'publish':await saveDraft(api,route,form,name==='publish',notice);back();return;
    default:return;
    }
    if(route===getRoute())reload();
  }
  async function displayed(route){
    if(route.section!=='message')return;
    try{
      const result=await api.put('/me/messages/'+esc(route.id)+'/read');
      if(getMe())setMe({...getMe(),...result});
    }catch(error){notice(error.message);}
  }
  return {render,action,change,clear,login,displayed};
}
