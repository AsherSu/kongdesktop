import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createBridge,validHostMessage} from '../bridge.js';
import {desktopDesignTabs,toolbar} from '../pages.js';
import {navigation} from '../design/shell.js';
import {initialState,reduce} from '../state.js';
import {parseAmount} from '../commerce.js';
import {rankedProducts,createTemplateStore,filterProducts,productDetails,validTemplateProduct,validStoreWidgetProduct} from '../template-store.js';
const catalog=JSON.parse(readFileSync(new URL('./desktop-catalog.fixture.json',import.meta.url),'utf8'));

test('the desktop store ships without example templates',()=>{
  assert.deepEqual(JSON.parse(readFileSync(new URL('../assets/store/catalog.json',import.meta.url),'utf8')),[]);
});

test('startup, back and the Local button open wallpapers while templates are hidden',()=>{
  const state=initialState();
  assert.equal(state.view,'wallpaperLibrary');
  assert.equal(reduce(state,{type:'back'}).view,'wallpaperLibrary');
  assert.equal(reduce(state,{type:'navigate',view:'wallpaperLocal'}),state);
  const plugins=reduce(state,{type:'navigate',view:'pluginCenter'});
  assert.equal(reduce(plugins,{type:'navigate',view:'wallpaperLocal'}).view,'wallpaperLibrary');
  assert.equal(reduce(state,{type:'navigate',view:'home'}),state);
  for(const view of ['wallpaperLocal','desktopDesign','wallpaperLibrary','wallpaperOfficial','desktopBeauty','store','publish','pluginCenter']) {
    const nav=navigation(view);
    assert.deepEqual([...nav.matchAll(/data-view="([^"]+)"/g)].map(m=>m[1]),['wallpaperLocal','pluginCenter']);
    assert.match(nav,/本地.*插件中心/);
    assert.doesNotMatch(nav,/发现/);
    assert.equal((nav.match(/aria-current="page"/g)||[]).length,['publish','store','wallpaperOfficial'].includes(view)?0:1);
  }
});

test('local navigation only shows wallpapers and widgets',()=>{
  for(const view of ['wallpaperLibrary','desktopBeauty']){
    const tabs=desktopDesignTabs(view);
    assert.deepEqual([...tabs.matchAll(/data-view="([^"]+)">([^<]+)/g)].map(m=>m.slice(1)),
      [['wallpaperLibrary','桌面壁纸'],['desktopBeauty','桌面组件']]);
    assert.equal(tabs.match(/aria-selected="true"[^>]+data-view="([^"]+)"/)?.[1],view);
    assert.match(navigation(view),/data-view="wallpaperLocal"[^>]+aria-current="page">本地/);
    const current=reduce(initialState(),{type:'navigate',view});
    assert.equal(reduce(current,{type:'navigate',view}),current);
  }
  const design=reduce(initialState(),{type:'navigate',view:'desktopDesign'});
  assert.equal(design.view,'wallpaperLibrary');
  assert.equal(reduce(design,{type:'navigate',view:'desktopDesign'}),design);
});

test('the hidden store opens the wallpaper market while templates are hidden',()=>{
  const store=reduce(initialState(),{type:'navigate',view:'store'});
  assert.equal(store.view,'wallpaperOfficial');
  assert.equal(reduce(store,{type:'back'}).view,'wallpaperLibrary');
  assert.doesNotMatch(navigation('store'),/data-view="store"/);
  assert.match(toolbar('store'),/搜索作品、作者或标签/);
});
test('the wallpaper market only links to wallpapers',()=>{
  const tabs=createTemplateStore().wallpaperTabs();
  assert.deepEqual([...tabs.matchAll(/data-section="([^"]+)"/g)].map(match=>match[1]),['wallpapers']);
  assert.match(tabs,/id="shop-wallpapers"[^>]+aria-selected="true"/);
});
test('store searches all templates by author and title and filters by local ownership',()=>{
  const owned=new Set([catalog[0].id]);
  assert.deepEqual(filterProducts(catalog,'owned','',owned),[catalog[0]]);
  assert.equal(filterProducts(catalog,'all','青禾',owned).length,2);
  assert.equal(filterProducts(catalog,'all',' nORi ',owned).length,2);
  assert.equal(filterProducts(catalog,'all','山湖',owned).length,1);
  assert.equal(filterProducts(catalog,'owned','nori',owned).length,0);
});
test('each product has its own art and details matching its coordinates',()=>{
  assert.equal(new Set(catalog.map(p=>p.id)).size,catalog.length);
  for(const p of catalog){
    assert.equal(validTemplateProduct(p),true);
    assert.ok(readFileSync(new URL(`../assets/store/${p.art}.jpg`,import.meta.url)).length>0);
    const html=productDetails(p);
    for(const part of [p.author,p.intro,`${p.delay} ms`,`assets/store/${p.art}.jpg`])assert.ok(html.includes(part));
    for(const {x,y} of [p.today,p.clock,p.calendar])assert.ok(html.includes(`X ${x} · Y ${y} px`));
    assert.doesNotMatch(html,/undefined|NaN|template-displays|桌面布局与壁纸|data-param|data-save-copy/);
  }
});
test('published templates show a safe cover and a read-only component list until acquired',()=>{
  const product={id:catalog[0].id,source:catalog[1].id,status:'APPROVED',publishedAt:1,price:0,
    name:'山湖',author:'<作者>',intro:'<介绍>',screens:1,wallpapers:1,assets:1,components:['clock','island'],
    coverUrl:'https://cdn.example.test/publications/template/fixture/cover.webp'};
  assert.ok(validTemplateProduct(product));
  const summary=productDetails(product);
  assert.ok(summary.includes(`src="${product.coverUrl}"`));
  assert.match(summary,/&lt;作者&gt;[\s\S]*&lt;介绍&gt;/);
  assert.match(summary,/组件与参数 · 2[\s\S]*时钟[\s\S]*灵动岛[\s\S]*获取后可查看组件参数/);
  const acquired=productDetails(product,{details:{components:[
    {kind:'clock',index:0,enabled:false},{kind:'island',index:0,hoverDelayMs:250}
  ]}});
  assert.match(acquired,/组件与参数 · 1[\s\S]*灵动岛[\s\S]*250 ms/);
  assert.doesNotMatch(acquired,/获取后可查看组件参数|时钟/);
  for(const html of [summary,acquired])assert.doesNotMatch(html,/桌面布局与壁纸|<input|<select|data-param|data-save-copy/);
});
test('acquiring a template accepts a product ID alone',()=>{
  const sent=[],bridge=createBridge({postMessage:m=>sent.push(m)}),id=catalog[1].id;
  assert.equal(bridge.desktopTemplates('acquire',{id,price:0}),false);
  assert.equal(bridge.desktopTemplates('acquire',{id:'invalid'}),false);
  assert.ok(bridge.desktopTemplates('acquire',{id}));
  assert.deepEqual(sent,[{version:1,scope:'desktop-templates',action:'acquire',id}]);
});
test('store catalogs use a fixed native bridge protocol',()=>{
  const sent=[],bridge=createBridge({postMessage:message=>sent.push(message)});
  assert.equal(bridge.storeCatalog('load',{catalog:'templates',requestId:1}),true);
  assert.equal(bridge.storeCatalog('cancel',{catalog:'widgets',requestId:2}),true);
  for(const [action,fields] of [
    ['load',{catalog:'unknown',requestId:3}],
    ['load',{catalog:'templates',requestId:0}],
    ['load',{catalog:'templates',requestId:1.5}],
    ['load',{catalog:'templates',requestId:1,origin:'http://example.test'}],
    ['request',{catalog:'templates',requestId:1}],
  ])assert.equal(bridge.storeCatalog(action,fields),false);
  assert.deepEqual(sent,[
    {version:1,scope:'store-catalog',action:'load',catalog:'templates',requestId:1},
    {version:1,scope:'store-catalog',action:'cancel',catalog:'widgets',requestId:2},
  ]);
  assert.equal(validHostMessage({version:1,type:'store-catalog-state',catalog:'templates',requestId:1,status:'ready',products:[]}),true);
  assert.equal(validHostMessage({version:1,type:'store-catalog-state',catalog:'widgets',requestId:2,status:'error',error:'unavailable'}),true);
  for(const state of [
    {catalog:'unknown',requestId:1,status:'ready',products:[]},
    {catalog:'templates',requestId:0,status:'ready',products:[]},
    {catalog:'templates',requestId:1,status:'error',error:'https://user:secret@example.test'},
    {catalog:'templates',requestId:1,status:'ready',products:new Array(2001)},
  ])assert.equal(validHostMessage({version:1,type:'store-catalog-state',...state}),false);
});

import {validWidget,widgetDetails,widgetPreview} from '../store-widgets.js';
const widgets=JSON.parse(readFileSync(new URL('../assets/store/widgets.json',import.meta.url),'utf8'));
test('widget previews expose exactly the controls declared by their authors',()=>{
  assert.equal(filterProducts(widgets,'all','频谱',new Map()).length,2);
  for(const widget of widgets){
    assert.equal(validStoreWidgetProduct(widget),true);
    assert.ok(validWidget(widget));
    const html=widgetDetails(widget,widget.options);
    for(const key of Object.keys(widget.options))assert.ok(html.includes(`data-option="${key}"`));
    assert.doesNotMatch(html,/undefined|NaN/);
    assert.notEqual(widgetPreview(widget),widgetPreview(widget,{...widget.options,locked:true}));
  }
});
test('widget commands reject unsupported settings and out-of-range values',()=>{
  const sent=[],bridge=createBridge({postMessage:m=>sent.push(m)}),{id,options}=widgets[0];
  for(const invalid of [{size:321},{color:'bad'},{material:'bad'},{opacity:-1},{locked:1},{unknown:true}])
    assert.equal(bridge.desktopTemplates('widget-save',{id,options:{...options,...invalid}}),false);
  assert.ok(bridge.desktopTemplates('widget-save',{id,options}));
  assert.ok(bridge.desktopTemplates('widget-apply',{id}));
  assert.equal(sent.length,2);
});

test('period rankings never substitute missing counts or all-time totals',()=>{
  const data=[{likes:100},{likes:0,metrics:{'7d':{likes:0}}},{likes:64,metrics:{'7d':{likes:5}}},{}];
  assert.deepEqual(rankedProducts(data,'likes','7d').map(r=>r.count),[5,0]);
  assert.deepEqual(rankedProducts(data,'likes','all').map(r=>r.count),[100,64,0]);
  assert.deepEqual(rankedProducts(data,'downloads','24h'),[]);
});
test('withdrawal preview accepts positive decimal amounts up to the cent balance',()=>{
  for(const value of ['0','-1','0.009','0.30','0.29x','1e-2','0.','NaN',''])
    assert.equal(parseAmount(value,29),null);
  assert.equal(parseAmount('0.29',29),29);
  assert.equal(parseAmount('268.5',26850),26850);
});
