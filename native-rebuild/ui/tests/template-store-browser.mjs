import {createBrowserHarness, createDiscoverFixturePage, viewports} from './component-settings-browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const harness=await createBrowserHarness('build-artifacts/store-check');
try {
 const empty=await createDiscoverFixturePage(harness,viewports[0]);
 await empty.page.evaluate(()=>window.componentFixture.setCatalog('templates',[{error:'unavailable'},{products:[]}]));
 await empty.page.click('[data-view=store]');
 await empty.page.waitForSelector('.store-refresh-notice button[data-store-action=retry]');
 assert.equal(await empty.page.locator('.store-card').count(),0);
 assert.match(await empty.page.locator('.store-refresh-notice').innerText(),/无法加载作品/);
 await empty.page.click('.store-refresh-notice button[data-store-action=retry]');
 await empty.page.waitForSelector('.discovery-start[role=status]');
 assert.equal(await empty.page.evaluate(()=>window.componentFixture.catalogCalls.templates),2,'Retry sends another request through the native bridge');
 assert.match(await empty.page.locator('.discovery-start').innerText(),/暂无桌面模板/);
 const staleTemplates=JSON.parse(await readFile(new URL('./desktop-catalog.fixture.json',import.meta.url),'utf8'));
 await empty.page.evaluate(templates=>{
   window.componentFixture.setCatalog('templates',[{products:templates,delay:500,ignoreCancel:true},{products:[]}]);
 },staleTemplates);
 for(let visit=0;visit<2;visit++){
   await empty.page.click('#shop-wallpapers');
   await empty.page.click('#shop-catalog');
 }
 await empty.page.clock.runFor(600);
 assert.equal(await empty.page.locator('.store-card').count(),0,'A late response cannot replace a newer empty catalog');
 assert.match(await empty.page.locator('.discovery-start').innerText(),/暂无桌面模板/);
 await empty.context.close();
 const repair=await createDiscoverFixturePage(harness,viewports.at(-1));
 const root='https://kongdesktop-wallpaper.local/publications/template/fixture/';
 const product={id:staleTemplates[0].id,source:staleTemplates[1].id,status:'APPROVED',publishedAt:1,price:0,
   name:'旧版模板',author:'青禾',intro:'示例',screens:1,wallpapers:0,assets:0,components:[],
   coverUrl:root+'cover.webp',assetUrl:root+'template.zip',assetBytes:123,assetHash:'a'.repeat(28)};
 const bytes=await readFile(new URL('../assets/black-texture.webp',import.meta.url));
 await repair.page.route(product.coverUrl,route=>route.fulfill({contentType:'image/webp',body:bytes}));
 await repair.page.evaluate(p=>componentFixture.setCatalog('templates',[{products:[p]}]),product);
 await repair.page.click('[data-view=store]');
 const update=cover=>repair.page.evaluate(item=>componentFixture.receive({type:'desktop-templates',version:1,
   items:[item],undo:false,notice:'',reopen:false}),{name:product.name,id:product.id,count:0,todos:false,...cover});
 await update({});
 await repair.page.click('.store-card');
 await repair.page.getByRole('button',{name:'补全封面'}).click();
 assert.equal(await repair.page.evaluate(()=>componentFixture.commands.findLast(c=>c.action==='acquire').id),product.id);
 const cover='data:image/webp;base64,'+bytes.toString('base64');
 await update({cover});
 assert.equal(await repair.page.locator('[data-buy=acquire]').count(),0);
 await repair.page.click('[data-buy=library]');
 assert.equal(await repair.page.locator('.template-card .template-cover img').getAttribute('src'),cover);
 await repair.context.close();
 for(const viewport of viewports){
  const {page,context,report}=await createDiscoverFixturePage(harness,viewport);
  // The acquisition path in this loop exercises free templates only.
  const templates=staleTemplates.map(p=>({...p,price:0}));
  const refreshedTemplates=structuredClone(templates);
  refreshedTemplates[0].name='更新暮色山湖';
  await page.evaluate(({templates,refreshedTemplates})=>{
    window.componentFixture.setCatalog('templates',[{products:templates},{products:refreshedTemplates}]);
  },{templates,refreshedTemplates});
  assert.deepEqual(await page.locator('.module-tab').allTextContents(),['本地','发现','插件中心']);
  assert.equal(await page.locator('.module-tab[aria-current=page]').textContent(),'本地');
  await page.screenshot({path:`build-artifacts/store-check/navigation-${viewport.width}.png`});
  const tabPosition=async selector=>{
    await page.evaluate(()=>document.querySelectorAll('[data-page-motion]').forEach(el=>el.getAnimations().forEach(a=>a.finish())));
    const {x,y}=await page.locator(selector).first().boundingBox();
    return {x,y};
  };
  await page.click('.kd-navigation [data-view=store]');
  await page.waitForSelector('.store-card');
  const storeTabs=await tabPosition('.store-tabs button');
  assert.ok(storeTabs.x>0&&storeTabs.y>0);
  assert.deepEqual(await page.locator('.store-tabs [role=tab]').allTextContents(),['桌面模板','桌面壁纸']);
  await page.click('#shop-wallpapers');
  assert.equal(await page.locator('.store-tabs [aria-selected=true]').getAttribute('data-section'),'wallpapers');
  assert.equal(await page.locator('.module-tab.active').getAttribute('data-view'),'store');
  await page.click('#shop-catalog');
  await page.waitForFunction(()=>document.querySelector('.store-card')?.innerText.includes('更新暮色山湖'));
  assert.equal(await page.evaluate(()=>window.componentFixture.catalogCalls.templates),2,'Returning to templates requests a fresh manifest');
  assert.match(await page.locator('.store-card').first().innerText(),/更新暮色山湖/);
  await page.evaluate(()=>window.componentFixture.receive({type:'desktop-templates',version:1,items:[],undo:false,notice:'',reopen:false}));
  assert.equal(await page.locator('.store-card').count(),6);
  await page.click('[data-discover-tab=activity]');
  assert.deepEqual(await page.locator('.store-filters button').allTextContents(),['全部','已获取','已点赞','已收藏']);
  await page.click('[data-discover-tab=recommend]');
  assert.doesNotMatch(await page.locator('.store-content').innerText(),/免费|付费|购买|扣款|¥/);
  assert.deepEqual(await page.locator('.store-get').allTextContents(),Array(6).fill('获取'));
  if(viewport.width===680)await page.evaluate(()=>document.documentElement.dataset.uiTheme='light-blue');
  await page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.effect?.target?.hasAttribute('data-kongdesktop-motion-indicator')).map(a=>a.finish())));
  await page.evaluate(()=>Promise.all([...document.querySelectorAll('.store-card img')].map(i=>i.decode())));
  await page.screenshot({path:`build-artifacts/store-check/grid-${viewport.width}.png`});
  await page.locator('.store-card').nth(1).click();
  const detail=page.locator('.template-dialog.template-detail[open]');
  const checkReadOnly=async()=>{
    assert.match(await detail.innerText(),/仅查看/);
    assert.equal(await detail.locator('input,select,textarea,[contenteditable],[data-param],[data-save-copy],[data-template-action=apply],[data-draggable],.template-displays').count(),0);
    assert.equal(await page.locator('.kd-studio').count(),0);
  };
  await checkReadOnly();
  assert.equal(await detail.locator('h2').innerText(),templates[1].name);
  assert.equal(await detail.locator('.template-parameters details').count(),4);
  await page.screenshot({path:`build-artifacts/store-check/preview-${viewport.width}.png`});
  await page.keyboard.press('Escape');
  await page.click('#shop-wallpapers');
  await page.evaluate(()=>window.componentFixture.receive({type:'desktop-templates',version:1,items:[],
    undo:true,widgetUndo:true,notice:'',reopen:true}));
  await page.waitForSelector('#shop-catalog[aria-selected=true]');
  assert.equal(await page.locator('#shop-widgets,.store-card .widget-preview').count(),0);
  assert.equal(await page.evaluate(()=>window.componentFixture.catalogCalls.widgets),0);
  assert.equal(await page.locator('.widget-undo').count(),1,'Previous widget changes can still be undone');
  await page.fill('.SearchInput','Nori');
  assert.equal(await page.locator('.store-card').count(),2);
  await page.click('.SearchClear');
  await page.locator('.store-card').nth(1).click();
  await detail.locator('.template-parameters summary').last().click();
  assert.match(await detail.innerText(),/200 ms/);
  assert.equal(await page.locator('[data-buy=acquire]').textContent(),'获取');
  assert.doesNotMatch(await detail.locator('footer').innerText(),/免费|付费|购买|交易|扣款|¥/);
  await page.screenshot({path:`build-artifacts/store-check/detail-${viewport.width}.png`});
  await page.click('[data-buy=acquire]');
  const cmds=await page.evaluate(()=>window.componentFixture.commands.filter(c=>c.action==='acquire'));
  assert.equal(cmds.length,1);
  await page.evaluate(id=>window.componentFixture.receive({type:'desktop-templates',version:1,items:[{name:'极光漫游',id,count:0,todos:false}],undo:false,notice:'',reopen:false}),cmds[0].id);
  await checkReadOnly();
  await page.click('[data-buy=library]');
  await page.click('[data-template-action=details]');
  await page.waitForSelector('[data-template-action=apply]');
  await page.keyboard.press('Escape');
  await page.click('.kd-navigation [data-view=store]');await page.click('[data-discover-tab=activity]');await page.click('[data-filter=owned]');
  assert.equal(await page.locator('.store-card').count(),1);
  assert.equal(await page.locator('.store-get').count(),0);
  assert.match(await page.locator('.discovery-actions .owned').innerText(),/已拥有/);
  await page.click('.store-card');
  await checkReadOnly();
  await detail.locator('header button').click();
  await detail.waitFor({state:'detached'});
  await page.click('[data-discover-tab=recommend]');
  await page.locator('.store-get').first().click();
  assert.equal(await page.locator('dialog[open]').count(),0);
  assert.equal(await page.locator('.store-get:disabled').count(),5);
  const direct=await page.evaluate(()=>window.componentFixture.commands.filter(c=>c.action==='acquire'));
  assert.deepEqual(direct.map(c=>c.id),[templates[1].id,templates[0].id]);
  await page.evaluate(id=>window.componentFixture.receive({type:'desktop-templates',version:1,items:[{name:'极光漫游',id,count:0,todos:false}],undo:false,notice:'下载失败',reopen:false}),cmds[0].id);
  assert.equal(await page.locator('.store-get:enabled').count(),5);
  await page.evaluate(refreshedTemplates=>
    window.componentFixture.setCatalog('templates',[{error:'unavailable'},{products:refreshedTemplates}]),refreshedTemplates);
  await page.click('#shop-wallpapers');
  await page.click('#shop-catalog');
  await page.waitForSelector('.store-refresh-notice button[data-store-action=retry]');
  assert.equal(await page.locator('.store-card').count(),6,'A failed refresh keeps the previous product cards');
  assert.match(await page.locator('.store-refresh-notice').innerText(),/仍显示上次获取的结果/);
  await page.click('.store-refresh-notice button[data-store-action=retry]');
  await page.waitForFunction(()=>window.componentFixture.catalogCalls.templates===2);
  await page.waitForSelector('.store-refresh-notice', {state:'detached'});
  assert.equal(await page.locator('.store-card').count(),6,'Retry replaces cached cards after the service recovers');
  const callsBeforeStateUpdate=await page.evaluate(()=>({...window.componentFixture.catalogCalls}));
  await page.evaluate(()=>window.componentFixture.receive({...window.componentFixture.received.find(m=>m.type==='app-settings-state'),revision:2,language:'en'}));
  await page.waitForSelector('[data-view=store]:text("Discover")');
  assert.deepEqual(await page.evaluate(()=>window.componentFixture.catalogCalls),callsBeforeStateUpdate,
    'Unrelated native state updates do not reload the active store tab');
  await page.screenshot({path:`build-artifacts/store-check/english-${viewport.width}.png`});
  assert.deepEqual(report.errors,[]);
  assert.deepEqual(report.consoleErrors,[]);
  assert.deepEqual(report.remoteRequests,[]);
  console.log(viewport,'passed');
  await context.close();
 }
} finally {await harness.close()}

