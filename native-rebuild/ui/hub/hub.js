import {KONGDESKTOP_LOGO} from '../icons.js';
import {createApi} from './api.js';
import {mountLogin} from './login.js';
import {button,heading,avatar,h,handle,icon,empty,ask} from './view.js';
import {showOptions} from '../plugin-settings.js';
import {localPage,permissions,plugins} from './local.js';
import {createCommunity} from './community.js';
import {generatorPage,generatorCommand} from './generator.js';

export function mountHub(host,{snapshot,settings,templates,remove,uninstall,notice,dropZone}){
  const root=document.createElement('div');
  root.id='desktop-hub';
  root.innerHTML='<aside></aside><section class="hb-page"></section>';
  const rail=root.querySelector('aside'),page=root.querySelector('section');
  const webview=window.chrome?.webview;
  let me=null,instances=[],menu=false,sequence=0,debounce,previous='',composing=false;
  const history=[];
  function showPlugin(){
    const id=route.id;
    const plugin=plugins(snapshot()).find(p=>p.id===id);
    if(!plugin||!webview){paint(empty('组件不可用')+button('back','返回','back'));return;}
    paint(heading(plugin.name,button('back','返回','back'))+
      '<section class="plugin-options hb-options"></section>');
    const panel=page.querySelector('.hb-options');
    panel.close=back;
    const send=payload=>webview.postMessage({version:1,scope:'plugin-options',id,...payload});
    let selected;
    const receive=({data})=>{
      if(data?.type!=='plugin-options'||(data.id&&data.id!==id)||!panel.isConnected)return;
      if(!Array.isArray(data.instances)){notice('组件设置暂不可用');return;}
      selected=data.selected??selected;
      showOptions(panel,data,selected,payload=>{selected=payload.instance??selected;send(payload);});
    };
    webview.addEventListener('message',receive);
    leavePlugin=()=>{
      webview.removeEventListener('message',receive);
      panel.oncancel?.();leavePlugin=null;
    };
    send({action:'get'});
  }
  let leavePlugin;
  const routeFor=(section,params={})=>({section,page:1,q:'',kind:section==='local'?'TEMPLATE':'',filter:'',...params});
  let route=routeFor('local');
  function leave(){
    community.clear();
    me=null;history.length=0;
    go('account',{},false);
  }
  const api=createApi({expired:leave});
  const community=createCommunity({api,notice,go,back,reload,leave,getMe:()=>me,
    setMe:value=>{me=value;nav();},getRoute:()=>route});
  // A visible, signed-in page refreshes only the badge, never the active form.
  let lastUnread=0;
  async function refreshUnread(){
    if(!me||document.hidden||!root.isConnected||Date.now()-lastUnread<30000)return;
    lastUnread=Date.now();
    const owner=me;
    try{
      const result=await api.get('/me/messages/unread-count');
      if(owner===me&&me.unreadCount!==result.unreadCount){me={...me,...result};nav();}
    }catch{/* Keep the last confirmed count until the next successful check. */}
  }
  const timer=setInterval(refreshUnread,60000);
  document.addEventListener('visibilitychange',refreshUnread);
  window.addEventListener('beforeunload',()=>clearInterval(timer),{once:true});
  function nav(){
    const active=route.origin||route.section;
    const item=(section,title,glyph,count)=>`<button data-hub="nav:${section}" ${section===active?'aria-current="page"':''}>${icon(glyph)}${title}${count?`<em>${count>99?'99+':h(count)}</em>`:''}</button>`;
    rail.innerHTML=`<div class="hb-brand">${KONGDESKTOP_LOGO}Kongdesktop</div>
      <nav>${item('local','本地','desk')}${item('explore','探索','compass')}
      ${item('generator','生成组件','code')}
      ${me?.creatorStatus==='ACTIVE'?item('studio','创作者中心','pen'):''}
      ${item('account','个人中心','user',me?.unreadCount)}</nav>
      <div class="hb-bottom">${item('settings','设置','settings')}
      ${menu?`<div class="hb-menu">${button('nav:account','个人中心','user')+button('edit','编辑资料','pen')+button('logout','退出登录','signout')}</div>`:''}
      <button data-hub="${me?'menu':'nav:account'}" aria-expanded="${menu}">${avatar(me)}
      <span>${me?h(me.nickname):'未登录'}${me?`<small>${handle(me)}</small>`:''}</span>${icon('go')}</button></div>`;
  }
  function go(section,params={},push=true){
    page.removeAttribute('aria-busy');
    if(push){
      route.scroll=page.querySelector('.hb-scroll')?.scrollTop||0;
      history.push(route);
    }else history.length=0;
    route=routeFor(section,params);
    reload();
  }
  function back(){
    route=history.pop()||routeFor('local');
    reload();
  }
  function paint(html){
    if(previous===html&&page.childElementCount)return;
    previous=html;
    const field=page.querySelector('[data-hub-search]');
    const focused=field&&field===document.activeElement;
    const caret=focused?field.selectionStart:0;
    page.innerHTML=html;
    const box=page.querySelector('[data-hub-search]');
    if(focused&&box){box.focus();box.setSelectionRange(caret,caret);}
    const scroller=page.querySelector('.hb-scroll');
    if(scroller)scroller.scrollTop=route.scroll||0;
    page.querySelector('video')?.addEventListener('error',e=>{e.target.remove();},{once:true});
  }
  function local(){
    const state=snapshot();
    if(route.section==='permissions')return heading('权限管理',button('back','返回','back'))+
      '<section class="hb-scroll"><p>查看扩展申请的数据权限，点击权限可允许或禁止访问。</p>'+permissions(state)+'</section>';
    if(route.section==='backup'){
      const backups=state.desktopTemplates?.items.filter(x=>x.name.startsWith('自动备份 · '))||[];
      return heading('备份与恢复',button('back','返回','back'))+
        `<section class="hb-scroll"><p>在本机保存当前桌面布局和组件设置，不含待办、账号或剪贴板。恢复会替换当前布局。</p>
        ${button('backup','一键备份','plus','hb-primary')}${backups.length?backups.map(x=>`<article class="hb-entry">${h(x.name)}
        ${button('restore:'+x.id,'恢复','undo')}</article>`).join(''):empty('暂无桌面备份')}</section>`;
    }
    return localPage(route,state,instances);
  }
  function isLocal(){return ['local','permissions','backup'].includes(route.section);}
  function sync(){
    if(root.isConnected&&isLocal()&&!composing){
      route.scroll=page.querySelector('.hb-scroll')?.scrollTop||0;
      paint(local());
    }
  }
  let disposeLogin;
  async function reload(){
    disposeLogin?.();disposeLogin=null;
    clearTimeout(debounce);
    page.removeAttribute("aria-busy");
    leavePlugin?.();
    const id=++sequence;
    menu=false;nav();
    dropZone(route.section==='local'&&route.kind==='WALLPAPER');
    if(route.section==='plugin'){showPlugin();return;}
    if(route.section==='generator'){
      paint(generatorPage());
      try{
        const guide=await api.get('/sdk-guide');
        if(id===sequence)paint(generatorPage(guide));
      }catch{/* The bundled guide keeps the page useful while the service is unavailable. */}
      return;
    }
    if(isLocal()){
      if((route.kind==='TEMPLATE'||route.section==='backup')&&!snapshot().desktopTemplates)templates('list');
      paint(local());return;
    }
    if(!me){
      previous='';paint(community.login(route));
      disposeLogin=mountLogin(page.querySelector('#login-form'),api,user=>{me=user;reload();});
      return;
    }
    page.setAttribute('aria-busy','true');
    if(!page.contains(document.activeElement)||!document.activeElement.matches('[data-hub-search]'))paint(empty('正在加载…'));
    try{
      const html=await community.render(route);
      if(id===sequence){
        previous='';paint(html);nav();
        if(route.scrollReviews){page.querySelector('#hb-reviews')?.scrollIntoView();route.scrollReviews=false;}
        community.displayed(route);
      }
    }catch(error){
      if(id===sequence)paint(heading('加载失败',button('back','返回','back'))+empty(error.message)+button('retry','重试'));
    }finally{if(id===sequence)page.removeAttribute('aria-busy');}
  }
  const refreshInventory=()=>webview?.postMessage({version:1,scope:'plugin-options',action:'inventory'});
  webview?.addEventListener('message',({data})=>{
    if(data?.type==='plugin-inventory'&&Array.isArray(data.instances)){instances=data.instances;sync();}
    if(data?.type==='plugin-options'&&data.ok)refreshInventory();
  });
  const search=e=>{
    if(!e.target.matches('[data-hub-search]')||composing)return;
    route.q=e.target.value;route.page=1;route.scroll=0;
    clearTimeout(debounce);sequence++;
    if(isLocal())reload();else debounce=setTimeout(reload,250);
  };
  root.addEventListener('compositionstart',()=>composing=true);
  root.addEventListener('compositionend',e=>{composing=false;search(e);});
  root.addEventListener('input',search);
  root.addEventListener('change',e=>community.change(e.target));
  document.addEventListener('pointerdown',e=>{if(menu&&!rail.contains(e.target)){menu=false;nav();}});
  root.addEventListener('keydown',e=>{if(e.key==='Escape'&&menu){menu=false;nav();}});
  async function act(target){
    const [action,value]=target.dataset.hub.split(':');
    if(action==='plugin'){go('plugin',{origin:'local',id:value});return;}
    if(action==='menu'){menu=!menu;nav();return;}
    if(route.section==='editor'&&page.querySelector('form[data-busy]')){notice('正在保存，请稍候');return;}
    if(action==='nav'||action==='explore'){
      if(route.section==='editor'&&!await ask('离开后未保存的修改将丢失，确定离开？'))return;
      if(value==='settings'){if(route.section==='editor')back();settings();return;}
      if(action==='explore')go('explore',{kind:value});
      else go(value,{},false);
      return;
    }
    if(action==='back'){
      if(route.section==='editor'&&!await ask('未保存的修改将丢失，确定离开？'))return;
      if(route.origin==='settings'){back();settings();return;}
      back();return;
    }
    if(action==='retry'){reload();return;}
    if(action==='generate'){
      const form=page.querySelector('[data-generator-form]');
      if(!form)return;
      if(!form.reportValidity())return;
      const value=generatorCommand(form);
      const output=page.querySelector('[data-generator-output]');
      if(output)output.textContent=value;
      const step=page.querySelector('[data-generator-step-command]');
      if(step)step.textContent=value;
      try{await navigator.clipboard.writeText(value);notice('初始化命令已复制');}
      catch{notice('命令已生成，请手动复制');}
      return;
    }
    if(['kind','page','filter','feed','tab','subtype'].includes(action)){
      if(action==='kind'){route.filter='';route.subtype='';}
      if(action==='tab'){route.q='';route.kind='';route.subtype='';}
      if(action!=='page')route[action]=value;
      route.page=action==='page'?Number(value):1;route.scroll=0;reload();return;
    }
    if(action==='remove'){if(await ask('确定删除这张本地壁纸？'))remove(value);return;}
    if(action==='uninstall'){
      const plugin=plugins(snapshot()).find(p=>p.index===Number(value));
      if(plugin&&await ask('确定卸载「'+plugin.name+'」？')){
        const current=plugins(snapshot()).find(p=>p.id===plugin.id);
        if(current)uninstall(current.index);
      }
      return;
    }
    if(action==='backup'){templates('save',{name:'自动备份 · '+new Date().toLocaleString('zh-CN'),todos:false});return;}
    if(action==='restore'){if(await ask('确定恢复这份备份并替换当前桌面？'))templates('apply',{id:value});return;}
    await community.action(action,value,target);
  }
  root.addEventListener('click',e=>{
    const target=e.target.closest('[data-hub]');
    if(!target||target.disabled)return;

    e.stopPropagation();
    target.disabled=true;
    act(target).catch(error=>notice(error.message)).finally(()=>{target.disabled=target.hasAttribute("data-cooldown");});
  });
  root.addEventListener('submit',e=>{e.preventDefault();e.target.querySelector('[data-submit]')?.click();});
  return {
    show(){
      if(root.parentNode!==host){
        host.replaceChildren(root);refreshInventory();reload();
      }else sync();
    },
    sync,refreshInventory,signedIn:()=>!!me,
    wallpaper:()=>route.section==='local'&&route.kind==='WALLPAPER',
    open(section,params){go(section,params,params?.origin==='settings');},
  };
}
