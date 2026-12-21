import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {validHostMessage} from '../bridge.js';
import {createBrowserHarness,createDiscoverFixturePage} from './component-settings-browser.mjs';

const widgets=JSON.parse(await readFile(new URL('../assets/store/widgets.json',import.meta.url),'utf8'));
const artwork=art=>readFile(new URL(`../assets/store/${art}.jpg`,import.meta.url));
const id=n=>`a426b0f3-6368-43b7-9c2a-${String(n).padStart(12,'0')}`;
const template={id:id(1),name:'暮色山湖',todos:false,count:0,details:{
  screens:[{id:'1',primary:true,x:0,y:0,w:1920,h:1080,dpi:96}],
  wallpapers:[{id:'dusk',title:'山湖',display:'1',fit:'cover',volume:0,paused:false,source:'local',kind:'image',
    width:2560,height:1440,thumbnail:(await artwork('dusk')).toString('base64')}],
  components:[{kind:'clock',index:0,enabled:true,locked:false,x:84,y:110,width:238,height:238,material:2,color:0xffffff,alpha:255,style:'digitalCard'},
    {kind:'calendar',index:0,enabled:true,locked:false,x:350,y:110,width:238,height:238,material:2,theme:'tile'},
    {kind:'weather',index:0,enabled:true,locked:false,x:84,y:376,width:504,height:208,material:2},
    {kind:'island',index:0,enabled:true,placed:false,width:260,height:48,hoverDelayMs:300,expandedLayout:'calendar-weather,todos'}]}};
const paper={id:'custom-2715-1',title:'青山入雾',thumbnail:'',kind:'image',width:2560,height:1440,bytes:3123456,
  url:'https://kongdesktop-wallpaper.local/mist.jpg',missing:false,official:false};
const desktop={version:1,type:'desktop-templates',items:[template,{id:id(2),name:'私人待办',todos:true,count:3}],
  activeId:template.id,notice:'',undo:false,reopen:false,published:[]};
const records=[{...widgets[0],id:id(10),source:widgets[0].id,name:'浮光数字时钟',author:'北辰'},
  {id:id(11),kind:'wallpaper',source:paper.id,name:paper.title,author:'林间',intro:'薄雾穿过山谷，远山层层叠叠。',price:6,
    mediaKind:'image',width:paper.width,height:paper.height,bytes:paper.bytes},
  {id:id(12),source:template.id,name:template.name,author:'青禾',intro:'将时钟、日历与天气放在左侧，把湖面留给日落。',
    price:0,screens:1,wallpapers:1,assets:1,components:['clock','calendar','weather','island']}];
delete records[0].en;delete records[0].introEn;
for(const [i,p] of records.entries())Object.assign(p,{status:['APPROVED','PENDING','REJECTED'][i],publishedAt:1782000000000+i});
const harness=await createBrowserHarness('build-artifacts/publisher');
try {
  const {page,context,report,output}=await createDiscoverFixturePage(harness,{width:1296,height:864});
  await page.route('https://kongdesktop-wallpaper.local/**',async route=>route.fulfill({contentType:'image/jpeg',body:await artwork('mist')}));
  const receive=async message=>{
    assert.ok(validHostMessage(message));
    await page.evaluate(m=>componentFixture.receive(m),message);
  };
  const wall=await page.evaluate(()=>componentFixture.received.findLast(m=>m.type==='wallpaper-state'));
  const choose=async value=>{
    await page.click('.publish-source [data-settings-choice-trigger]');
    await page.click(`[data-settings-choice-option="${value}"]`);
  };
  const shot=async (name,save=true)=>{
    await page.evaluate(()=>document.getAnimations().forEach(animation=>animation.finish()));
    const css=await page.evaluate(()=>{
      const root=document.querySelector('.publish-content'),preview=root.querySelector('.store-preview');
      const rect=preview?.getBoundingClientRect();
      const indicator=root.querySelector('.store-tabs [data-kongdesktop-motion-indicator]');
      const trigger=root.querySelector('.publish-source [role=combobox]');
      const surface=root.querySelector('[name=title]');
      return {width:innerWidth,client:root.clientWidth,scroll:root.scrollWidth,ratio:rect?.width/rect?.height,
        themed:!surface||[trigger,indicator].every(el=>el&&getComputedStyle(el).backgroundColor===getComputedStyle(surface).backgroundColor),
        submit:root.querySelector('[type=submit]')?.getBoundingClientRect().bottom,viewport:innerHeight};
    });
    report.layouts.push({name,...css});
    assert.ok(css.scroll<=css.client+1,`${name} must fit the window`);
    assert.ok(css.themed,`${name} active tab and source follow the current theme`);
    if(css.width>=1294&&css.submit)assert.ok(css.submit<=css.viewport,`${name} publish button should fit the default window`);
    if(css.ratio)assert.ok(Math.abs(css.ratio-16/9)<.01,`${name} cover aspect ratio`);
    if(save)await page.screenshot({path:`${output}/${name}.png`,animations:'disabled'});
  };
  const history='[data-pub=history]',back='[data-pub=return]',source='[name=source]';
  const title='input[name=title]',intro='textarea[name=intro]',submit='.publish-content [type=submit]';
  const tab=key=>`[role=tab][data-type=${key}]`;
  const selected=key=>page.locator(`${tab(key)}[aria-selected=true]`).count();
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await receive(desktop);
  const openStudio=async()=>{
    await page.click('.kongdesktop-titlebar__login');
    await page.click('[data-account-menu-action=creator]');
  };
  await page.evaluate(()=>componentFixture.signIn());
  await openStudio();
  await page.evaluate(()=>componentFixture.signIn(''));
  assert.match(await page.locator('.publish-login').innerText(),/请先登录/);
  assert.equal(await page.locator('.publisher form').count(),0);
  assert.equal(await page.evaluate(()=>componentFixture.commands.some(c=>c.action==='publish')),false);
  const loginAlignment=await page.locator('.publish-login>div').evaluate(container=>{
    const selectors=['svg','h2','p','button'];
    return Object.fromEntries(selectors.map(selector=>{
      const rect=container.querySelector(selector).getBoundingClientRect();
      return [selector,rect.left+rect.width/2];
    }));
  });
  assert.ok(Object.values(loginAlignment).every(center=>Math.abs(center-loginAlignment.h2)<1),
    `login icon, copy and action should share one center line: ${JSON.stringify(loginAlignment)}`);
  await page.click('[data-pub=login]');
  await page.waitForSelector('[data-settings-section=user]');
  await page.evaluate(()=>componentFixture.signIn());
  await openStudio();
  await page.click(back);
  assert.deepEqual(await page.locator('.publisher [role=tab]').allTextContents(),['桌面模板','桌面壁纸']);
  await page.click('[data-pub=snapshot]');
  assert.equal(await page.locator('dialog [name=todos]').count(),0);
  assert.ok(await page.isChecked('dialog [name=systemWallpaper]'));
  await page.click('.template-dialog [type=button]');
  assert.equal(await page.evaluate(()=>componentFixture.commands.filter(c=>c.action==='save').length),0);
  await page.click('[data-pub=snapshot]');
  await page.fill('.template-dialog input[name=title]','  我的新桌面  ');
  await page.uncheck('dialog [name=systemWallpaper]');
  await page.click('.template-dialog [type=submit]');
  assert.deepEqual(await page.evaluate(()=>componentFixture.commands.findLast(c=>c.action==='save')),
    {scope:'desktop-templates',version:1,action:'save',name:'我的新桌面',todos:false,systemWallpaper:false});
  const created={...template,id:id(3),name:'我的新桌面',details:{...template.details,wallpapers:[]}};
  await receive({...desktop,items:[...desktop.items,created],createdId:created.id,notice:'模板已保存'});
  assert.equal(await page.inputValue(source),created.id);
  assert.equal(await page.inputValue(title),created.name);
  assert.match(await page.locator('[data-source-help]').innerText(),/不含壁纸/);
  const withSystem={...created,details:{...template.details,wallpapers:[{...template.details.wallpapers[0],id:'custom-system-abc'}]}};
  await receive({...desktop,items:[...desktop.items,withSystem]});
  assert.match(await page.locator('[data-source-help]').innerText(),/Windows 壁纸.*公开/);
  await page.click(history);
  await page.waitForSelector('.studio-list .kd-empty');
  await page.click(back);
  assert.equal(await page.locator(`${history}:focus`).count(),1);
  await choose(template.id);
  assert.equal(await page.inputValue(title),template.name);
  await page.fill('input[name=author]','青禾');
  await page.fill(intro,records[2].intro);
  await page.evaluate(items=>componentFixture.setPublications(items),records);
  await page.locator(title).blur();
  await page.locator(intro).blur();
  await shot('template-dark');
  await page.click('.publish-source [data-settings-choice-trigger]');
  assert.ok(await page.locator(`[data-settings-choice-option="${id(2)}"]`).isDisabled());
  await shot('dropdown-dark');
  await page.keyboard.press('Escape');
  await page.locator(tab('template')).press('ArrowRight');
  assert.ok(await selected('wallpaper'));
  assert.match(await page.locator('[data-source-help]').innerText(),/暂无个人壁纸/);
  await receive({...wall,revision:wall.revision+1,library:[{...paper,id:'custom-official',official:true},
    {...paper,id:'custom-missing',missing:true},paper]});
  await choose(paper.id);
  assert.equal(await page.inputValue(source),paper.id);
  assert.equal(await page.locator(`${source} option`).count(),2);
  await page.fill(intro,records[1].intro);
  assert.equal(await page.locator('[name=price]').count(),0);
  assert.equal(await page.locator('.publish-preview .get').textContent(),'获取');
  await shot('wallpaper-dark');
  await page.locator(tab('wallpaper')).press('ArrowRight');
  assert.ok(await selected('template'));
  await page.locator(tab('template')).press('End');
  assert.ok(await selected('wallpaper'));
  assert.equal(await page.locator('#publish-widget,.publisher .widget-editor').count(),0);
  await page.click(history);
  assert.equal(await page.locator('.studio-work').count(),3);
  assert.deepEqual(await page.locator('.studio-status').allInnerTexts(),['已通过','待审核','已拒绝']);
  await shot('gallery-dark');
  const count=await page.evaluate(()=>componentFixture.commands.length);
  for(const [i,record] of records.entries()){
    const card=`[data-publication="${record.id}"]`;
    await page.click(card);
    assert.equal(await page.locator('.publication-detail h2').textContent(),record.name);
    assert.equal(await page.locator('.publisher :is(input,select,textarea,[contenteditable],[data-remove],[data-buy])').count(),0);
    assert.equal(await page.locator('.publisher button').count(),2);
    if(i===0)assert.match(await page.locator('.publication-detail dl').innerText(),/210 px/);
    await shot(`detail-${i}-dark`);
    if(i===1)await page.click('[data-pub=back]');else await page.keyboard.press('Escape');
    assert.equal(await page.locator(`${card}:focus`).count(),1);
  }
  assert.equal(await page.evaluate(()=>componentFixture.commands.length),count);
  await page.click(back);
  assert.equal(await page.inputValue(source),paper.id);
  assert.equal(await page.inputValue(intro),records[1].intro);
  await page.click(tab('template'));
  assert.equal(await page.inputValue(intro),records[2].intro);
  await page.setInputFiles('[data-file=cover]',{name:'cover.jpg',mimeType:'image/jpeg',buffer:await artwork('coast')});
  await page.waitForSelector('.publish-preview img[src^="data:image/webp"]');
  await page.click('[data-pub=clear]');
  assert.equal(await page.locator('.publish-preview .kd-thumb-piece').count(),4);
  for(const scheme of ['light','dark']){
    await page.emulateMedia({colorScheme:scheme,reducedMotion:'reduce'});
    await page.locator(`html[data-ui-theme="${scheme==='dark'?'dark-violet':'light-blue'}"]`).waitFor();
    for(const width of [1296,1294,1080,984,912,768,640]){
      await page.setViewportSize({width,height:Math.round(width*2/3)});
      const save=[1296,768].includes(width);
      for(const kind of ['wallpaper','template']){
        await page.click(tab(kind));
        assert.doesNotMatch(await page.locator('.publisher').innerText(),/导入|导出|ZIP|JSON/);
        assert.equal(await page.locator('.publisher [data-file=json],.publisher [data-pub=zip]').count(),0);
        await shot(`${kind}-${width}-${scheme}`,save);
        await page.locator(submit).scrollIntoViewIfNeeded();
        await page.locator('.publish-content').evaluate(el=>el.scrollTop=0);
      }
      await page.click(history);
      await shot(`gallery-${width}-${scheme}`,save);
      await page.click(`[data-publication="${records[1].id}"]`);
      await shot(`detail-${width}-${scheme}`,save);
      await page.click(back);
    }
  }
  await page.setViewportSize({width:1296,height:864});
  await page.click(tab('wallpaper'));
  assert.equal(await page.inputValue(intro),records[1].intro);
  await page.click(submit);
  const lastCommand=()=>page.evaluate(()=>componentFixture.commands.findLast(c=>c.scope==='store-publications'));
  const command=await lastCommand();
  assert.ok(command.requestId>0);
  assert.deepEqual(command,{version:1,scope:'store-publications',action:'publish',requestId:command.requestId,source:paper.id,kind:'wallpaper',
    name:paper.title,intro:records[1].intro,author:'青禾',price:0});
  assert.ok(await page.locator(submit).isDisabled());
  await receive(desktop);
  assert.ok(await page.locator(submit).isDisabled(),'a template snapshot cannot acknowledge an upload');
  const reply={version:1,type:'store-publications-state',action:'publish',requestId:command.requestId};
  await receive({...reply,status:'error',error:'store-source-invalid'});
  assert.ok(await page.locator(submit).isEnabled());
  assert.equal(await page.inputValue(source),paper.id);
  assert.equal(await page.inputValue(intro),records[1].intro);
  assert.match(await page.locator('.publisher [role=status]').innerText(),/源文件不可用/);
  await page.click(submit);
  const addition={...records[1],id:id(22),author:command.author};
  await page.evaluate(items=>componentFixture.setPublications(items),[addition,...records]);
  await receive({...reply,status:'ready',requestId:(await lastCommand()).requestId,publication:addition});
  assert.match(await page.locator('.publisher [role=status]').innerText(),/等待管理员审核/);
  assert.equal((await lastCommand()).action,'mine');
  assert.equal(await page.locator(`[data-publication="${addition.id}"]:focus`).count(),1);
  await page.click(back);
  assert.equal(await page.inputValue(title),'');
  await page.click(tab('template'));
  assert.equal(await page.inputValue(intro),records[2].intro);
  const long={...records[1],name:'A'.repeat(60),author:'禾'.repeat(36),intro:'Z'.repeat(300)};
  await page.evaluate(items=>componentFixture.setPublications(items),Array.from({length:51},(_,i)=>({...long,id:id(100+i)})));
  await page.setViewportSize({width:768,height:512});
  await page.click(history);
  assert.equal(await page.locator('[data-publication]').count(),50);
  await page.click('[data-pub=next]');
  assert.equal((await lastCommand()).page,2);
  assert.equal(await page.locator('[data-publication]').count(),1);
  await page.click('[data-pub=prev]');
  assert.equal((await lastCommand()).page,1);
  await shot('gallery-long-text',false);
  const last=`[data-publication="${id(113)}"]`;
  const scroll=()=>page.locator('.publish-content').evaluate(el=>el.scrollTop);
  await page.locator(last).scrollIntoViewIfNeeded();
  const top=await scroll();
  assert.ok(top>0);
  await page.click(last);
  await shot('detail-long-text',false);
  assert.equal(await page.locator('.publication-detail p').innerText(),long.intro);
  await page.keyboard.press('Escape');
  assert.equal(await scroll(),top);
  assert.equal(await page.locator(`${last}:focus`).count(),1);
  await page.click(back);
  await page.setViewportSize({width:1296,height:864});
  // Search must load submissions even if the user has never opened the store.
  const approvedImage={...records[1],status:'APPROVED',width:0,height:0,
    coverUrl:'https://kongdesktop-wallpaper.local/publications/wallpaper/fixture/cover.webp'};
  await page.route(approvedImage.coverUrl,route=>route.fulfill({contentType:'image/webp',body:'unreadable'}));
  await page.evaluate(p=>componentFixture.setCatalog('wallpapers',[{products:[p]}]),approvedImage);
  await page.click('.module-tab[data-view=store]');
  await page.fill('.ModuleSearch .SearchInput',approvedImage.name);
  await page.press('.ModuleSearch .SearchInput','Enter');
  const imageCard=page.locator(`[data-wallpaper-listing="${approvedImage.id}"]`);
  await imageCard.locator('.publish-art').waitFor();
  await imageCard.click();
  await page.waitForSelector('dialog .publication-detail .publish-art');
  assert.equal(await page.locator('dialog .publication-detail h2').textContent(),approvedImage.name);
  await page.keyboard.press('Escape');
  await page.click('.SearchResultsHead [data-action=back]');
  await page.click('.SearchClear');
  await page.click('.kd-navigation [data-view=wallpaperLocal]');
  await page.evaluate(items=>{
    componentFixture.setCatalog('templates',[{products:items.filter(p=>!p.kind)}]);
    componentFixture.setCatalog('widgets',[{products:items.filter(p=>p.kind&&p.kind!=='wallpaper')}]);
    componentFixture.setCatalog('wallpapers',[{products:items.filter(p=>p.kind==='wallpaper')}]);
  },[{...addition,assetUrl:'https://cdn.example.test/publications/wallpaper/fixture/wallpaper.mp4',
    mediaKind:'video',assetBytes:addition.bytes,assetHash:'a'.repeat(28)},...records,{...long,id:id(120)}]
    .map(p=>({...p,status:'APPROVED',price:0})));
  await page.click('.module-tab[data-view=store]');
  assert.equal(await page.locator('.store-card').count(),1);
  assert.equal(await page.locator('#shop-widgets').count(),0);
  await page.click('#shop-wallpapers');
  assert.equal(await page.evaluate(()=>componentFixture.catalogCalls.widgets),0);
  assert.equal(await page.inputValue('#wallpaper-kind'),'all');
  assert.equal(await page.locator('[data-wallpaper-listing]').count(),3);
  await page.click('[data-wallpaper-select-trigger]');
  await page.click('[data-wallpaper-option][data-value=image]');
  const cards=page.locator('[data-wallpaper-listing]');
  assert.equal(await cards.count(),2);
  await page.screenshot({path:`${output}/store-wallpapers.png`,animations:'disabled'});
  const entries=page.locator('.store-entry:has([data-wallpaper-listing])');
  assert.deepEqual(await entries.locator('.store-get:disabled').allTextContents(),['获取','获取']);
  for(const entry of await entries.all()){
    const preview=await entry.locator('[data-wallpaper-listing]').boundingBox();
    const title=await entry.locator('strong').boundingBox();
    const author=await entry.locator('small').boundingBox();
    const get=await entry.locator('.store-get').boundingBox();
    assert.ok(Math.abs(preview.width/preview.height-16/9)<.01);
    assert.ok(preview.y+preview.height<=Math.min(title.y,get.y));
    assert.ok(title.y+title.height<=author.y);
    assert.ok(Math.max(title.x+title.width,author.x+author.width)<=get.x);
  }
  await page.click('[data-wallpaper-select-trigger]');
  await page.click('[data-wallpaper-option][data-value=video]');
  await entries.locator('.store-get').click();
  assert.equal(await page.locator('dialog[open]').count(),0);
  assert.deepEqual(await page.evaluate(()=>componentFixture.commands.at(-1)),
    {version:1,scope:'desktop-templates',action:'acquire-wallpaper',id:addition.id});
  await receive(desktop);
  await page.click(`[data-wallpaper-listing="${addition.id}"]`);
  assert.equal(await page.locator('dialog .publication-detail h2').textContent(),paper.title);
  assert.equal(await page.locator('dialog [data-download]').textContent(),'获取');
  assert.doesNotMatch(await page.locator('dialog[open]').innerText(),/售价|免费|购买|扣款|¥/);
  assert.equal(await page.locator('dialog :is(input,select,textarea,[contenteditable],[data-buy],[data-remove])').count(),0);
  await page.screenshot({path:`${output}/store-wallpaper-detail.png`,animations:'disabled'});
  await page.click('dialog [data-download]');
  assert.deepEqual(await page.evaluate(()=>componentFixture.commands.findLast(c=>c.scope==='desktop-templates')),
    {version:1,scope:'desktop-templates',action:'acquire-wallpaper',id:addition.id});
  await receive(desktop);
  await page.evaluate(()=>componentFixture.setPublications(null));
  await openStudio();
  const stale=await lastCommand();
  await page.evaluate(()=>{componentFixture.signIn('');componentFixture.setPublications([]);componentFixture.signIn('other');});
  await receive({version:1,type:'store-publications-state',action:'mine',status:'ready',requestId:stale.requestId,
    page:1,total:records.length,publications:records});
  await page.click(back);
  assert.equal(await page.inputValue('[name=author]'),'');
  assert.equal(await page.locator('.publish-count').innerText(),'0');
  await page.evaluate(()=>componentFixture.signIn(''));
  assert.equal(await page.locator('.publisher form').count(),0);
  assert.ok(!report.localRequests.includes('/assets/store/widgets.json'));
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.consoleErrors,[]);assert.deepEqual(report.httpErrors,[]);
  await context.close();
  console.log('Publisher passed across both themes, templates and wallpapers, seven widths, account changes and server responses.');
}finally{await harness.close();}
