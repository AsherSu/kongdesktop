import {showOrders} from './commerce.js';
import {categories,publicationPreview,storeWidgetsEnabled} from "./publication.js";
import {publicationImage,validPublication} from "./store-publications-protocol.js";
import {widgetPreview,widgetKind,widgetDetails,editWidget,validWidget} from "./store-widgets.js";
import {escapeHTML as h} from './dom.js';
import {t,getLanguage} from './localization.js';
import {toolbar} from './pages.js';
import {createTemplateDetailDialog,detailContent,validDetails} from './template-details.js';
import {animateDialog,closeDialog} from './page-motion.js';

const title=p=>h(t(p.name,p.en||p.name));
const engagementKey='kongdesktop.discovery.engagement.v1';
function readEngagement(){
  try {
    const value=JSON.parse(globalThis.localStorage?.getItem(engagementKey)||'{}');
    return value&&typeof value==='object'?value:{};
  } catch { return {}; }
}
function writeEngagement(value){
  try { globalThis.localStorage?.setItem(engagementKey,JSON.stringify(value)); } catch { /* optional storage */ }
}
function engagementFor(product,engagement){
  const saved=engagement[product.id]||{};
  return {liked:!!saved.liked,saved:!!saved.saved};
}
const metricNames=()=>({likes:t('点赞','Likes'),downloads:t('下载','Downloads'),favorites:t('收藏','Saves')});
const metricValue=(p,key,period)=>period==='all'?p[key]:p.metrics?.[period]?.[key];
export function rankedProducts(items,key,period){
  return items.map(product=>({product,count:metricValue(product,key,period)}))
    .filter(row=>Number.isSafeInteger(row.count)&&row.count>=0).sort((a,b)=>b.count-a.count);
}
const filters=()=>({all:t('全部','All'),owned:t('已获取','Owned'),liked:t('已点赞','Liked'),saved:t('已收藏','Saved')});
const allowedArt=new Set(['aurora','coast','dunes','dusk','mist','silk']);
const validProductId=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/.test(value);
function validTemplate(p) {
  if(p?.source||p?.status)return validPublication(p)&&p.status==='APPROVED'&&!p.kind;
  const point=value=>value&&Number.isSafeInteger(value.x)&&value.x>=0&&value.x<=1920&&
    Number.isSafeInteger(value.y)&&value.y>=0&&value.y<=1080;
  return !!p&&typeof p==='object'&&!Array.isArray(p)&&
    validProductId(p.id)&&['name','en','author','intro','introEn'].every(key=>typeof p[key]==='string'&&p[key].length>0&&p[key].length<=2000)&&
    allowedArt.has(p.art)&&Number.isSafeInteger(p.price)&&p.price>=0&&
    ['frosted-glass','liquid-glass'].includes(p.material)&&
    point(p.clock)&&['digitalCard','analogMinimal','analogClassic'].includes(p.clock.style)&&
    point(p.calendar)&&['grid','tile'].includes(p.calendar.theme)&&point(p.today)&&
    Array.isArray(p.island)&&p.island.length<=8&&
    p.island.every(key=>['calendar-weather','todos','focus','music','system'].includes(key))&&
    Number.isSafeInteger(p.delay)&&p.delay>=0&&p.delay<=2000;
}
function validStoreWidget(p) {
  if(p?.source||p?.status)return validPublication(p)&&p.status==='APPROVED'&&!!p.kind&&p.kind!=='wallpaper';
  return !!p&&typeof p==='object'&&!Array.isArray(p)&&
    validProductId(p.id)&&['name','en','author','intro','introEn'].every(key=>typeof p[key]==='string'&&p[key].length>0&&p[key].length<=2000)&&
    allowedArt.has(p.art)&&Number.isSafeInteger(p.price)&&p.price>=0&&validWidget(p);
}
export {validTemplate as validTemplateProduct,validStoreWidget as validStoreWidgetProduct};
export function filterProducts(products,filter,query,owned,engagement={}) {
  const term=query.trim().toLowerCase();
  return products.filter(p=>{
    const signal=engagementFor(p,engagement);
    const included=filter==='all'||(filter==='owned'&&owned.has(p.id))||
      (filter==='liked'&&signal.liked)||(filter==='saved'&&signal.saved);
    const tags=Array.isArray(p.tags)?p.tags.join(' '):'';
    return included&&[p.name,p.en||'',t(p.name),p.author,p.kind?widgetKind(p):'',tags].some(text=>String(text).toLowerCase().includes(term));
  });
}

// A miniature of the reference desktop. Keep preview labels independent of the user's real tasks.
function preview(p,details) {
  if(p.source)return publicationPreview(p,details);
  const tile=(pos,width,body)=>`<g transform="translate(${Number(pos.x)} ${Number(pos.y)})">
    <rect width="${width}" height="190" rx="34" fill="#101526" fill-opacity="${p.material==='liquid-glass' ? 0.28 : 0.52}" stroke="#ffffff60" stroke-width="3"/>${body}</g>`;
  const dial=p.clock.style==='digitalCard'?'<text x="95" y="114" font-size="58">10:24</text>':
    '<circle cx="95" cy="95" r="71" fill="none" stroke="white" stroke-width="6"/><path d="M60 68L95 95L128 54" fill="none" stroke="white" stroke-width="9" stroke-linecap="round"/>';
  const calendar=p.calendar.theme==='tile'?'<text x="95" y="58" font-size="32">MON</text><text x="95" y="149" font-size="92">16</text>':
    '<text x="95" y="48" font-size="28">MAY</text>'+Array.from({length:28},(_,i)=>`<circle cx="${32+i%7*21}" cy="${74+Math.floor(i/7)*26}" r="${i===15?12:6}" fill="${i===15?'#ff8668':'white'}"/>`).join('');
  const tasks=[64,101,138].map((y,i)=>`<circle cx="43" cy="${y}" r="10" stroke="white" stroke-width="4" fill="none"/><rect x="73" y="${y-6}" width="${[206,280,148][i]}" height="12" rx="6"/>`).join('');
  return `<span class="store-preview" aria-hidden="true"><img src="assets/store/${h(p.art)}.jpg" alt="" draggable="false">
    <svg viewBox="0 0 1920 1080" fill="white" text-anchor="middle" font-weight="600"><rect x="830" y="16" width="260" height="48" rx="24" fill="#080809"/>
      ${tile(p.clock,190,dial)}${tile(p.calendar,190,calendar)}${tile(p.today,400,tasks)}</svg></span>`;
}
const paths={
  like:'M12 21 3.6 12.8C-1 7.7 5.2 1 10 5.1L12 7l2-1.9C18.8 1 25 7.7 20.4 12.8Z',
  save:'M6 3h12a1 1 0 0 1 1 1v17l-7-4.8L5 21V4a1 1 0 0 1 1-1Z'
};
function interaction(p,key,pressed){
  const label=key==='like'?t('点赞','Like'):t('收藏','Save');
  return `<button type="button" data-store-action="engage" data-engage="${key}" data-product="${h(p.id)}"
    title="${label}" aria-label="${label} · ${title(p)}" aria-pressed="${pressed}">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[key]}"/></svg></button>`;
}
const cover=(p,options,details)=>p.kind&&!p.coverUrl?widgetPreview(p,options):preview(p,details);
function card(p,owned,options,details,pending,engagement,rank){
  const signal=engagementFor(p,engagement);
  const action=p.price>0?'checkout':'acquire';
  const metrics=Object.entries(metricNames()).filter(([key])=>Number.isSafeInteger(p[key])&&p[key]>=0)
    .map(([key,label])=>p[key]+' '+label).join(' · ');
  const label=p.price>0?'¥'+p.price:t('获取','Get');
  const description=p.price>0?t('支付演示','Preview checkout')+' · '+label:label;
  return `<div class="store-entry discovery-item${rank?' ranked-item':''}">
    ${rank?`<span class="ranking-number">${rank.position}</span>`:''}
    <button class="store-card" data-store-action="details" data-product="${h(p.id)}" aria-haspopup="dialog">
      ${cover(p,options,details)}
      <span class="store-caption"><span><strong>${title(p)}</strong>
        <small>${h(p.author)} · ${p.kind?widgetKind(p):t('模板','Template')}</small></span></span>
    </button>
    ${rank?`<span class="ranking-score">${rank.count} ${rank.label}</span>`:metrics?`<small class="discovery-metrics">${metrics}</small>`:''}
    <div class="discovery-actions">${interaction(p,'like',signal.liked)}${interaction(p,'save',signal.saved)}
      ${owned?`<span class="owned">${t('已拥有','Owned')}</span>`:p.kind?'':
        `<button class="store-get" data-store-action="${action}" data-template-id="${h(p.id)}" ${pending?'disabled':''}
        aria-label="${description} · ${title(p)}" ${p.price?'aria-haspopup="dialog"':''}>${pending?.id===p.id?t('处理中…','Working…'):label}</button>`}
    </div></div>`;
}
function checkout(p){
  if(p?.price>0)showOrders({price:p.price,name:t(p.name,p.en),author:p.author,preview:cover(p,p.options,p.details)});
}
export function productDetails(p,owned) {
  const details=owned?.details||(validDetails(p.details)?p.details:catalogLayout(p));
  const coverUrl=publicationImage(p.coverUrl)?p.coverUrl:allowedArt.has(p.art)?`assets/store/${p.art}.jpg`:"";
  return detailContent({details,cover:owned?.cover},{
    coverUrl,author:p.author,intro:t(p.intro,p.introEn),componentKinds:p.source?p.components:undefined
  });
}

function catalogLayout(p){
  if(!p.clock||!p.calendar||!p.today)return;
  const tile=(kind,width)=>({kind,index:0,enabled:true,locked:false,width,height:190,material:p.material,...p[kind]});
  return {
    components:[{...tile('clock',190),color:0xffffff,alpha:255,material:p.material==='liquid-glass'?1:2},
      {...tile('calendar',190),textColor:'#ffffff',highlightColor:'#d89572'},tile('today',400),
      {kind:'island',index:0,enabled:true,locked:true,placed:false,width:260,height:48,hoverExpand:true,autoHide:true,hoverDelayMs:p.delay,
        expandedLayout:p.island.join(',')}]
  };
}
export function createTemplateStore(send,openLibrary,openWallpaperMarket=()=>{},sendCatalog=()=>false) {
  const section=file=>({file,filter:'all',query:'',owned:new Map()});
  const templates=section('catalog'),widgets=section('widgets');
  let root,active=templates,dialog,selected,pending,draft,language;
  let engagement=readEngagement();
  let discoveryTab='recommend',rankingMetric='likes',rankingPeriod='all';
  function cancelLoad(tab) {
    const requestId=tab.requestId||0;
    if(tab.loading&&requestId)sendCatalog('cancel',{catalog:tab===widgets?'widgets':'templates',requestId});
    tab.requestId=requestId+1;
    tab.loading=false;
  }
  function load(tab) {
    if(tab.loading)return;
    tab.loading=true;
    tab.failed=false;
    tab.error='';
    const requestId=tab.requestId=(tab.requestId||0)+1;
    refresh();
    const sent=sendCatalog('load',{catalog:tab===widgets?'widgets':'templates',requestId});
    if(!sent&&requestId===tab.requestId) {
      tab.loading=false;
      tab.failed=true;
      tab.error='unavailable';
      if(active===tab)refresh();
    }
  }
  function receiveCatalog(message) {
    const tab=message?.catalog==='templates'?templates:message?.catalog==='widgets'?widgets:null;
    if(!tab||message.requestId!==tab.requestId||!tab.loading)return;
    if(message.status==='ready'&&Array.isArray(message.products)&&message.products.length<=2000&&
        message.products.every(tab===widgets?validStoreWidget:validTemplate)) {
      tab.products=message.products.map(p=>p.source?{...p,en:p.name,introEn:p.intro}:p);
      tab.failed=false;
      tab.error='';
    } else {
      tab.failed=true;
      tab.error=message.error||'invalid-response';
    }
    tab.loading=false;
    if(active===tab)refresh();
  }
  function refresh() {
    if(!root?.isConnected)return;
    const {filter,query,owned,products,failed,loading}=active;
    const grid=root.querySelector('.store-grid');
    const ranking=discoveryTab==='ranking',activity=discoveryTab==='activity';
    const controls=root.querySelector('.discovery-controls');
    for(const el of controls.querySelectorAll('button'))el.setAttribute('aria-pressed',String(el.dataset.discoverTab===discoveryTab));
    const matches=filterProducts(products||[],activity?filter:'all',query,owned,engagement);
    const notice=failed?`<div class="store-refresh-notice${products?'':' discovery-start'}" role="status">${products?
      t('更新失败，仍显示上次获取的结果。','Refresh failed. Showing previous results.'):
      t('无法加载作品，请检查网络连接。','Could not load works. Check your connection.')}<button data-store-action="retry">${t('重试','Retry')}</button></div>`:
      loading&&products?`<div class="store-refresh-notice" role="status">${t('正在更新作品…','Refreshing…')}</div>`:'';
    const names=metricNames();
    const options=ranking?`<div class="ranking-controls" role="group" aria-label="${t('榜单设置','Ranking options')}">
      ${Object.entries(names).map(([key,label])=>`<button data-store-action="ranking-metric" data-ranking="${key}" aria-pressed="${rankingMetric===key}">${t(label+'榜',label)}</button>`).join('')}
      <select data-store-ranking-period aria-label="${t('榜单周期','Ranking period')}">${[['24h',t('24 小时','24 hours')],['7d',t('7 天','7 days')],['30d',t('30 天','30 days')],['all',t('累计','All time')]].map(([key,label])=>`<option value="${key}"${rankingPeriod===key?' selected':''}>${label}</option>`).join('')}</select></div>`:
      activity?`<div class="store-filters">${Object.entries(filters()).map(([key,label])=>`<button data-store-action="filter" data-filter="${key}" aria-pressed="${key===filter}">${label}</button>`).join('')}
        <small>${t('互动保存在本机','Activity saved locally')}</small></div>`:'';
    const render=(p,rank)=>card(p,owned.has(p.id),owned.get(p.id),owned.get(p.id)?.details||p.details,pending,engagement,rank);
    const list=ranking?rankedProducts(matches,rankingMetric,rankingPeriod).map(({product,count},i)=>
      render(product,{position:i+1,count,label:names[rankingMetric]})).join(''):
      matches.filter(p=>!activity||engagement[p.id]?.liked||engagement[p.id]?.saved||owned.has(p.id)).map(p=>render(p)).join('');
    const noCatalog=!products?.length&&!loading&&!failed&&!query&&!activity&&!ranking;
    const message=loading?t('正在加载…','Loading…'):noCatalog?t('暂无桌面模板','No desktop templates yet'):
      query&&!matches.length?t('没有匹配的作品','No matches'):ranking?t('该周期暂无排行数据','No rankings available for this period'):
      activity?t('暂无符合条件的互动记录','No matching activity'):t('没有匹配的作品','No matches');
    const empty=noCatalog?`<div class="discovery-start" role="status"><strong>${message}</strong>
      <button class="kd-primary" data-store-action="wallpapers">${t('浏览桌面壁纸','Browse wallpapers')} →</button></div>`:
      `<div class="store-empty" role="status">${message}${loading?'':`<button data-store-action="reset">${t('查看推荐','See recommendations')}</button>`}</div>`;
    const focused=document.activeElement;
    grid.innerHTML=options+notice+(list||(!failed||products?empty:''));
    if(focused&&!focused.isConnected){
      const {filter,ranking,engage,product}=focused.dataset;
      const selector=filter?`[data-filter="${filter}"]`:ranking?`[data-ranking="${ranking}"]`:engage?
        `[data-engage="${engage}"][data-product="${product}"]`:'[data-store-ranking-period]';
      (grid.querySelector(selector)||controls.querySelector('[aria-pressed=true]')).focus({preventScroll:true});
    }
  }
  function switchSection(tab,{force=false}={}) {
    if(!force&&active===tab)return;
    for(const other of [templates,widgets])if(other!==tab&&other.loading)cancelLoad(other);
    active=tab;
    const search=root.querySelector('.SearchInput');
    search.value=tab.query;
    search.placeholder=tab===widgets?t('搜索作品、组件、作者或标签','Search works, widgets, authors or tags'):t('搜索作品、作者或标签','Search works or authors');
    search.setAttribute('aria-label',search.placeholder);
    root.querySelector('.SearchClear').hidden=!tab.query;
    root.querySelector('.store-content').scrollTop=0;
    root.querySelector('.store-grid').setAttribute('aria-labelledby',`shop-${tab.file}`);
    for(const el of root.querySelectorAll('[role=tab]')) {
      const current=el.dataset.section===tab.file;
      el.setAttribute('aria-selected',String(current));
      el.tabIndex=current?0:-1;
    }
    load(tab);
  }
  function actions(error='') {
    const p=selected,widget=!!p.kind,section=widget?widgets:templates;
    const has=section.owned.has(p.id),busy=!!pending;
    const missingCover=has&&!widget&&p.coverUrl&&p.assetUrl&&!section.owned.get(p.id).cover;
    const changed=widget&&has&&Object.keys(draft).some(k=>draft[k]!==section.owned.get(p.id)[k]);
    const operation=has ? (widget?(changed?'save':'apply'):'library') : p.price>0?'checkout':'acquire';
    const labels={library:t('前往我的桌面','My desktop'),save:t('保存设置','Save settings'),apply:t('应用到桌面','Apply to desktop'),
      checkout:`${t('购买','Buy')} · ¥${p.price}`,acquire:t('获取','Get')};
    const hint=operation==='checkout'?t('支付仅供演示','Checkout preview only'):!has?t('获取后不会自动应用。','Getting this item won’t apply it automatically.'):
      !widget?t('已添加到「我的桌面」，可随时应用。','Saved to My desktop. You can apply it at any time.'):
      changed?t('保存后可随时应用到桌面。','Save to apply these settings later.'):
      t(`已保存。应用会启用并更新主${widgetKind(p)}组件，保留壁纸。`,`Saved. Applying updates your main ${widgetKind(p)} widget and keeps your wallpaper.`);
    const status=widget?'span':'small';
    dialog.querySelector('footer').innerHTML=`<${status} role="status">${h(error||hint)}</${status}>
      ${missingCover?`<button class="kd-button" data-buy="acquire" ${busy?'disabled':''}>${t('补全封面','Restore cover')}</button>`:''}
      <button class="store-primary" data-buy="${operation}" ${busy?'disabled':''}>${busy?t('处理中…','Working…'):labels[operation]}</button>`;
    if(widget){
      dialog.querySelector('fieldset').disabled=busy;
      dialog.querySelector('[data-buy=reset]').disabled=busy;
    }
  }
  function request(command,fields) {
    if(pending||!send(command,fields))return false;
    pending={command,...fields};
    refresh();
    return true;
  }
  function show(product) {
    if(!product)return;
    selected=product;
    const widget=!!product.kind;
    draft=widget?{...(widgets.owned.get(product.id)||product.options)}:null;
    if(!widget){
      dialog=createTemplateDetailDialog(t(product.name,product.en),productDetails(product,templates.owned.get(product.id)));
    }else{
      dialog=document.createElement('dialog');
      dialog.className='store-dialog kd-widget-dialog';
      dialog.setAttribute('aria-labelledby','store-title');
      dialog.innerHTML=`<button data-buy="close" aria-label="${t('关闭','Close')}">×</button><div class="store-detail">${widgetDetails(product,draft)}</div><footer></footer>`;
    }
    actions();
    dialog.oninput=event=>{
      if(!event.target.matches('[data-option]'))return;
      editWidget(dialog,product,draft,event.target);
      actions();
    };
    dialog.onclick=event=>{
      const action=event.target.closest('button')?.dataset.buy;
      if(action==='close')closeDialog(dialog);
      if(action==='checkout')return checkout(product);
      if(action==='library'){dialog.close();openLibrary();}
      if(action==='reset') {
        draft={...product.options};
        dialog.querySelector('.store-detail').innerHTML=widgetDetails(product,draft);
        actions();
        dialog.querySelector('[data-buy=reset]').focus();
      }
      if(['acquire','save','apply'].includes(action)&&!pending) {
        const command=!widget?'acquire':action==='apply'?'widget-apply':'widget-save';
        const fields={id:product.id};
        if(command==='widget-save')fields.options={...draft};
        actions(request(command,fields)?'':t('暂时无法操作，请稍后重试。','Unable to process. Try again.'));
      }
    };
    dialog.onclose=event=>event.target.remove();
    document.body.append(dialog);
    dialog.showModal();
    animateDialog(dialog);
  }
  function undoControl(state) {
    return state?.widgetUndo?`<button class="widget-undo" data-template-action="undo">${t('撤销组件应用','Undo widget')}</button>`:'';
  }
  function sync(message) {
    templates.owned=new Map(message?.items.map(item=>[item.id,item]));
    widgets.owned=new Map(message?.widgets?.map(item=>[item.id,item.options]));
  }
  function tabs(papers=false){
    const sections={template:'catalog',wallpaper:'wallpapers',widget:'widgets'};
    const options=Object.entries(categories()).map(([type,label])=>[sections[type],label]);
    return `<div class="store-tabs${papers?' desktop-design-tabs':''}" role="tablist" aria-label="${t('发现分类','Discover categories')}">${options.map(([key,label])=>`<button role="tab" id="shop-${key}" data-store-action="${key==='wallpapers'?'wallpapers':'section'}" data-section="${key}" aria-selected="${papers?key==='wallpapers':active.file===key}" aria-controls="${papers?'store-wallpapers':'store-products'}">${label}</button>`).join('')}</div>`;
  }
  return {
    wallpaperTabs:()=>tabs(true),
    receiveCatalog,
    mount(content,state) {
      const remainsMounted=!!root?.isConnected;
      const languageChanged=language!==getLanguage();
      language=getLanguage();
      sync(state);
      if(!remainsMounted||languageChanged) {
        if(!remainsMounted){cancelLoad(templates);cancelLoad(widgets);}
        content.innerHTML=`<section class="template-store">${toolbar('store',active.query)}
          <div class="store-content"><header>${tabs()}<span class="store-notice">${undoControl(state)}</span>
          <div class="discovery-controls" role="group" aria-label="${t('发现筛选','Discovery filters')}">
            ${[['recommend',t('推荐','Recommended')],['ranking',t('排行榜','Rankings')],['activity',t('我的互动','My activity')]].map(([key,label])=>`<button type="button" data-store-action="discover-tab" data-discover-tab="${key}">${label}</button>`).join('')}
          </div></header><div class="store-grid" id="store-products" role="tabpanel"></div></div></section>`;
        root=content.querySelector('.template-store');
        if(remainsMounted){
          root.querySelector('.store-grid').setAttribute('aria-labelledby',`shop-${active.file}`);
          refresh();
        }else switchSection(active,{force:true});
      } else {
        root.querySelector('.store-notice').innerHTML=undoControl(state);
        refresh();
      }
    },
    receive(message) {
      sync(message);
      if(root?.isConnected)root.querySelector('.store-notice').innerHTML=undoControl(message);
      if(storeWidgetsEnabled&&message.reopen&&message.widgetUndo)active=widgets;
      const reply=pending;
      pending=null;
      refresh();
      if(dialog?.open){
        const saved=widgets.owned.get(selected.id);
        const ok=selected.kind?saved&&Object.keys(draft).every(k=>saved[k]===draft[k]):templates.owned.has(selected.id);
        if(reply?.command==='acquire'&&reply.id===selected.id&&ok&&!selected.kind){
          dialog.querySelector('.template-detail-body').innerHTML=productDetails(selected,templates.owned.get(selected.id));
        }
        actions(reply?.id===selected.id&&(!ok||reply.command==='widget-apply')?message.notice:'');
      }
    },
    search(value) {
      active.query=value;
      if(root?.isConnected)root.querySelector('.store-content').scrollTop=0;
      refresh();
    },
    searchResults(query){
      return filterProducts(templates.products||[],'all',query,templates.owned).map(p=>
        `<div class="store-entry wallpaper-library-card"><button class="store-card" data-store-action="details" data-product="${h(p.id)}" aria-haspopup="dialog">
          ${preview(p,templates.owned.get(p.id)?.details||p.details)}
          <span class="store-caption"><span><strong>${title(p)}</strong><small>${h(p.author)} · ${t('模板','Template')}</small></span>
            ${templates.owned.has(p.id)?t('已拥有','Owned'):p.price?'¥'+p.price:''}</span>
        </button></div>`);
    },
    click(button) {
      const action=button.dataset.storeAction;
      if(action==='discover-tab'){
        discoveryTab=['recommend','ranking','activity'].includes(button.dataset.discoverTab)?button.dataset.discoverTab:'recommend';
        refresh();
        return;
      }
      if(action==='ranking-metric'){
        rankingMetric=['likes','downloads','favorites'].includes(button.dataset.ranking)?button.dataset.ranking:'likes';
        refresh();
        return;
      }
      if(action==='engage'){
        const id=button.dataset.product,key=button.dataset.engage;
        if(!id||!['like','save'].includes(key))return;
        const record={...engagement[id]};
        record[key==='like'?'liked':'saved']=!record[key==='like'?'liked':'saved'];
        engagement[id]=record;
        writeEngagement(engagement);
        refresh();
        return;
      }
      if(action==='section'){
        const tab=storeWidgetsEnabled&&button.dataset.section==='widgets'?widgets:templates;
        if(!root?.isConnected){active=tab;return;}
        return switchSection(tab);
      }
      if(action==='wallpapers')return button.getAttribute('aria-selected')==='true'?undefined:openWallpaperMarket();
      if(action==='retry')return load(active);
      if(action==='orders')return showOrders();
      if(action==='acquire'||action==='checkout'){
        const id=button.dataset.templateId;
        const product=templates.products?.find(p=>p.id===id);
        if(active!==templates||!product||templates.owned.has(id))return;
        if(product.price>0)return checkout(product);
        request('acquire',{id});
        return;
      }
      if(action==='details')return show(active.products?.find(p=>p.id===button.dataset.product));
      if(action==='reset') {
        discoveryTab='recommend';
        root.querySelector('.SearchInput').value=active.query='';
        root.querySelector('.SearchClear').hidden=true;
      }
      active.filter=button.dataset.filter||'all';
      refresh();
    },
    change(input) {
      if(input?.matches('[data-store-ranking-period]')) {
        rankingPeriod=['24h','7d','30d','all'].includes(input.value)?input.value:'7d';
        refresh();
        return true;
      }
      return false;
    }
  };
}
