import {BACKEND_ORIGIN} from "../service-endpoints.js";
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createBrowserHarness,createDiscoverFixturePage} from './component-settings-browser.mjs';
import {validHostMessage} from '../bridge.js';

// Use the bundled artwork to exercise the official list offline. No fixture
// metadata is added to the client catalog or sent to a wallpaper service.
const assets=['dusk','mist','coast','dunes','aurora','silk'];
const titles=['暮色山湖','林间薄雾','海岸微澜','沙丘落日','极光漫游','柔光'];
const mediaPath=`${BACKEND_ORIGIN}/lume/wallpapers/official`;
const catalog=['video','image'].flatMap(kind=>assets.map((art,i)=>({
  id:`${kind}-${art}`,title:titles[i],kind,thumbnail:`${mediaPath}/images/${art}.jpg`,
  url:`${mediaPath}/${kind==='image'?'images':'videos'}/${art}.${kind==='image'?'jpg':'mp4'}`,width:2560,height:1440,
  bytes:(kind==='image'?2:32)*1024*1024+i*100000,libraryId:'',
})));
const harness=await createBrowserHarness('build-artifacts/wallpaper-market');
try{
  for(const viewport of [{width:1160,height:790},{width:680,height:864}]){
    const {page,context,report,output}=await createDiscoverFixturePage(harness,viewport);
    await page.evaluate(()=>window.componentFixture.setCatalog('templates',[{products:[]}]));
    await page.route(`${BACKEND_ORIGIN}/lume/wallpapers/official/images/*.jpg`,route=>{
      const art=pathOf(route.request().url());
      assert.ok(assets.includes(art));
      return route.fulfill({path:fileURLToPath(new URL(`../assets/store/${art}.jpg`,import.meta.url))});
    });
    function pathOf(source){return new URL(source).pathname.split('/').at(-1).split('.')[0];}
    const base=await page.evaluate(()=>window.componentFixture.received.find(m=>m.type==='wallpaper-state'));
    const message={...base,revision:base.revision+1,catalog,
      library:[{id:'local-1',title:'本地图片',kind:'image',bytes:4096,missing:false,thumbnail:'',url:''}]};
    assert.equal(validHostMessage(message),true);
    await page.evaluate(state=>window.componentFixture.receive(state),message);
    await page.click('.module-tab[data-view=store]');
    await page.click('#shop-wallpapers');
    const refreshCount=()=>page.evaluate(()=>componentFixture.commands.filter(command=>
      command?.scope==='wallpaper'&&command.action==='refresh').length);
    await page.waitForFunction(()=>window.componentFixture.commands.some(command=>
      command?.scope==='wallpaper'&&command.action==='refresh'));
    assert.equal(await refreshCount(),1,'Opening the store wallpaper tab refreshes the native catalog');
    assert.equal(await page.locator('.wallpaper-grid [data-wallpaper-source=official]').count(),catalog.length);
    assert.equal(await page.locator('.wallpaper-import-card').count(),0);
    await page.click('[data-wallpaper-select-trigger]');
    await page.click('[data-wallpaper-option][data-value=image]');
    await page.waitForSelector('[data-wallpaper-id=image-dusk]');
    assert.equal(await page.locator('.wallpaper-grid [data-wallpaper-source=official]').count(),assets.length);
    await page.evaluate(()=>Promise.all([...document.querySelectorAll('.wallpaper-card img')].map(img=>img.decode())));
    await page.screenshot({path:`${output}/store-${viewport.width}.png`});
    const entry=page.locator('.store-entry:has([data-wallpaper-id=image-dusk])');
    const preview=await entry.locator('.wallpaper-card').boundingBox();
    const get=await entry.locator('.store-get').boundingBox();
    assert.ok(get.y>=preview.y+preview.height);
    assert.equal(await entry.locator('strong').innerText(),titles[0]);
    assert.match(await entry.locator('small').innerText(),/图片壁纸 · 2.0 MB/);
    await entry.locator('.store-get').click();
    assert.deepEqual(await page.evaluate(()=>componentFixture.commands.findLast(c=>c.scope==='wallpaper')),
      {version:1,scope:'wallpaper',action:'download',id:'image-dusk'});
    await page.evaluate(()=>{
      const current=componentFixture.received.findLast(m=>m.type==='wallpaper-state');
      componentFixture.receive({...current,revision:current.revision+1,
        catalog:current.catalog.map(item=>item.id==='image-dusk'?{...item,libraryId:'local-1'}:item)});
    });
    assert.equal(await entry.locator('.owned').innerText(),'✓ 已获取');
    assert.equal(await entry.locator('.store-get').count(),0);
    await page.fill('.SearchInput','山湖');
    await page.locator('.SearchInput').press('Enter');
    assert.equal(await page.locator('.wallpaper-grid [data-wallpaper-source=official]').count(),1);
    await entry.locator('.wallpaper-card').click();
    await page.waitForSelector('.wallpaper-detail-bar');
    await page.click('.wallpaper-detail-back');
    await page.waitForFunction(()=>window.componentFixture.commands.filter(command=>
      command?.scope==='wallpaper'&&command.action==='refresh').length===2);
    assert.equal(await refreshCount(),2,'Returning to the wallpaper tab from a detail refreshes the catalog');
    assert.equal(await page.inputValue('.SearchInput'),'山湖');
    assert.equal(await page.locator('.store-tabs [aria-selected=true]').getAttribute('id'),'shop-wallpapers');
    await page.click('.SearchClear');
    await page.locator('#shop-wallpapers').press('ArrowLeft');
    await page.waitForSelector('#shop-catalog[aria-selected=true]');
    await page.locator('#shop-catalog').press('ArrowRight');
    await page.waitForSelector('#shop-wallpapers[aria-selected=true]');
    await page.waitForFunction(()=>window.componentFixture.commands.filter(command=>
      command?.scope==='wallpaper'&&command.action==='refresh').length===3);
    assert.equal(await refreshCount(),3,'Re-entering the wallpaper tab refreshes the catalog again');
    await page.locator('#shop-wallpapers').press('ArrowRight');
    await page.waitForSelector('#shop-catalog[aria-selected=true]');
    assert.equal(await page.evaluate(()=>componentFixture.catalogCalls.widgets),0);
    await page.click('.module-tab[data-view=wallpaperLocal]');
    await page.click('[data-view=wallpaperLibrary]');
    await page.waitForSelector('.wallpaper-import-card');
    assert.equal(await page.locator('.wallpaper-card[data-wallpaper-id=local-1]').count(),1);
    await page.click('.module-tab[data-view=wallpaperLocal]');
    assert.equal(await page.locator('[data-wallpaper-drop-zone],.wallpaper-grid').count(),0);
    assert.deepEqual(report.errors,[]);
    assert.deepEqual(report.consoleErrors,[]);
    assert.deepEqual(report.remoteRequests,[]);
    assert.deepEqual(report.httpErrors,[]);
    console.log(viewport,'passed');
    await context.close();
  }
}finally{await harness.close();}
