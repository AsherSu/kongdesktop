import {modules,widgets} from '../catalog.js';
import {illustration} from '../editor/preview.js';
import {wallpaperLocalThumbnailUrl} from '../wallpapers.js';
import {defaultTemplateCover} from '../cover-image.js';
import {button,heading,h,icon,tabs,search,pages,empty,kinds,types} from './view.js';

const system=[...widgets,...modules].filter(x=>!x.hidden&&x.id!=='widgets');
const fields=['cpu','memory','gpu','network','media','weather','calendar','mediaControl','docker','app'];
const labels=['CPU','内存','GPU','网络速率','媒体信息','天气','日期','播放控制','Docker','应用状态'];
const subtitle={clock:'时钟',dock:'Dock',performance:'性能监控'};
export function plugins(state){
  return (state.performance.plugins?.items||[]).map((item,index)=>({...item,index:index+1}))
    .filter(p=>p.id!=='kong.performance'&&(p.standalone||p.extension));
}
export function inventory(state,instances,kind){
  const skin=kind==='SKIN';
  const fixed=system.filter(x=>!skin||['dock','dynamicIsland'].includes(x.id)).map(x=>{
    const prefs=state[x.id]||{};
    return {...x,name:(subtitle[x.id]||x.title)+(skin?' · 默认皮肤':''),system:true,
      subtype:x.id==='dock'?'DOCK':'ISLAND',enabled:prefs.enabled,count:prefs.instances,preferences:prefs};
  });
  const installed=plugins(state).filter(p=>!!p.slot?.includes('.theme@')===skin).map(p=>{
    const list=instances.filter(i=>i.pluginId===p.id);
    return {...p,subtype:p.slot==='dock.theme@1'?'DOCK':'ISLAND',count:list.length,enabled:list.some(i=>i.enabled)};
  });
  return [...installed,...fixed];
}
export function permissions(state){
  return plugins(state).map(p=>{
    const access=fields.map((field,i)=>{
      if(!p[field])return '';
      const enabled=!(p.denied&(1<<i)),code=i*16+p.index;
      return `<button role="switch" aria-checked="${enabled}" data-action="widget-${enabled?'revoke':'grant'}-${code}">${labels[i]} · ${enabled?'允许':'禁止'}</button>`;
    }).join('');
    return access?`<article class="hb-entry"><strong>${h(p.name)}</strong><div class="hb-actions">${access}</div></article>`:'';
  }).join('')||empty('已安装的扩展没有声明数据权限');
}
function widget(x,state,skin){
  const label=h(x.name), id=h(x.id);
  const action=x.system?`data-open="${id}"`:`data-hub="plugin:${id}"`;
  const art=x.system?illustration(x.id,x.preferences):`<span class="hb-package">${icon(skin?'skin':'box')}</span>`;
  const source=x.system?'系统内置':'本地安装 · '+h(x.version);
  const loading=x.id==='clock'?state.status:state[x.id+'Status'];
  const toggle=x.system?`<button class="hb-toggle" role="switch" aria-label="${label}开关" aria-checked="${!!x.enabled}"
    data-action="${x.id==='clock'?'toggle':id+'-toggle'}" ${['loading','saving'].includes(loading)||x.preferences.pending?'disabled':''}></button>`:
    `<button data-hub="plugin:${id}">管理</button>`;
  return `<div class="hb-stock">
    <button class="hb-pick" ${action}>${art}<span><b>${label}</b><small>${skin?types.SKIN[x.subtype]:x.enabled?'已开启':'已关闭'} · ${source}</small></span></button>
    <span>${skin?'':x.count!==undefined?x.count+' 个实例':'单实例'}</span>
    ${skin?`<button ${action}>设置</button>`:toggle}
    ${x.system?`<button class="hb-plain" ${action} aria-label="查看${label}">${icon('go')}</button>`:button('uninstall:'+x.index,'卸载','','hb-plain hb-danger')}</div>`;
}
function tile(x,template){
  const id=h(x.id),title=h(x.name||x.title);
  const src=template?x.cover||defaultTemplateCover:wallpaperLocalThumbnailUrl(x);
  const action=template?`data-template-action="details" data-template-id="${id}"`:`data-wallpaper-id="${id}" data-wallpaper-source="local"`;
  return `<article><button class="hb-tile" ${action}>${src?`<img src="${h(src)}" alt="">`:`<span class="hb-cover">${icon('picture')}</span>`}<b>${title}</b></button>
  <div class="hb-line"><small>${template?x.count+' 个组件':x.kind==='image'?'静态壁纸':'动态壁纸'}</small>
  ${template?`<button class="hb-plain hb-danger" data-template-action="delete" data-template-id="${id}">删除</button>`:button('remove:'+x.id,'删除','','hb-plain hb-danger')}</div></article>`;
}
export function localPage(route,state,instances){
  const {kind,q}=route, template=kind==='TEMPLATE',wall=kind==='WALLPAPER',skin=kind==='SKIN';
  const filter=route.filter||(kind==='WIDGET'?'functional':'');
  const list=template?state.desktopTemplates?.items||[]:wall?state.wallpaper.library:inventory(state,instances,kind);
  const matched=list.filter(x=>[x.name,x.title,x.id,x.description,x.version,x.system?'系统内置':'',wall?(x.kind==='image'?'静态':'动态'):'',skin?types.SKIN[x.subtype]:'']
    .join(' ').toLowerCase().includes(q.trim().toLowerCase()));
  const rows=matched.filter(x=>!filter||filter==='all'||(skin?filter===x.subtype:wall?filter===(x.kind==='image'?'STATIC':'DYNAMIC'):
    filter==='functional'?!x.system:filter==='system'?x.system:filter==='on'?x.enabled:!x.enabled));
  const scope=filter==='system'||filter==='functional'?rows:matched;
  const choices=wall||skin?{all:'全部',...types[kind]}:{functional:'功能组件',system:'系统组件',on:'已开启',off:'已关闭'};
  route.page=Math.min(route.page,Math.ceil(rows.length/6)||1);
  const visible=rows.slice((route.page-1)*6,route.page*6);
  const actions=template?`<button data-template-action="save">${icon('plus')}保存为模板</button>`:
    wall?`<button data-wallpaper-action="import">${icon('plus')}添加壁纸</button>`:
    `<button data-action="performance-install">${icon('plus')}安装本地${kinds[kind]}</button>`;
  const tools=template?(state.desktopTemplates?.undo?'<button data-template-action="undo">撤销上次应用</button>':''):
    `<div class="hb-line">${tabs('filter',choices,filter||'all','hb-seg')}${!skin&&!wall?`<small>已开启 ${scope.filter(x=>x.enabled).length} / ${scope.length}</small>`:''}</div>`;
  const retry=wall&&state.wallpaper.libraryLoadStatus==='failed'?'<button data-wallpaper-action="reloadLocal">读取失败，重试</button>':'';
  return heading('本地',retry+actions+button('explore:'+kind,'探索'+(template?'桌面':kinds[kind]),'bag','hb-primary'))+
    `<div class="hb-line">${tabs('kind',kinds,kind)}${search('搜索本地'+kinds[kind],q)}</div>`+tools+
    `<section class="hb-scroll">${!visible.length?empty(q||filter?'没有匹配的内容':'暂无本地'+kinds[kind]):
      template||wall?`<div class="hb-grid">${visible.map(x=>tile(x,template)).join('')}</div>`:
      `<div class="hb-stock hb-head"><span>${kinds[kind]}名称</span><span>${skin?'':'实例数'}</span><span>${skin?'操作':'开关'}</span><span></span></div>`+
      visible.map(x=>widget(x,state,skin)).join('')}</section>`+pages(rows.length,route.page);
}
