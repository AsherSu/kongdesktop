import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createBrowserHarness,createDiscoverFixturePage} from './component-settings-browser.mjs';

test('discovery, studio and transaction previews keep demo activity separate from host commands',{
  skip:process.env.KONGDESKTOP_UI_BROWSER_TESTS!=='1',timeout:60000
},async()=>{
  const items=JSON.parse(await readFile(new URL('./desktop-catalog.fixture.json',import.meta.url)));
  const harness=await createBrowserHarness(fileURLToPath(new URL('../../../build-artifacts/market-ui/tests',import.meta.url)));
  try{
    const {page,report}=await createDiscoverFixturePage(harness,{width:800,height:600});
    const click=selector=>page.locator(selector).first().click();
    const commands=()=>page.evaluate(()=>componentFixture.commands.length);
    await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
    await page.evaluate(items=>{
      componentFixture.signIn('Lin');
      componentFixture.setCatalog('templates',[{products:items}]);
      componentFixture.setPublications(items.slice(0,2).map((item,i)=>({
        id:item.id,source:items[3].id,author:'Lin',name:item.name,price:0,intro:item.intro,
        wallpapers:1,screens:1,assets:0,components:[],publishedAt:1,status:i?'APPROVED':'PENDING'
      })));
    },items);
    await click('.kd-navigation [data-view=store]');
    assert.equal(await page.locator('.discovery-metrics').count(),0);
    await click('[data-discover-tab=ranking]');
    assert.match(await page.locator('.store-empty').innerText(),/暂无排行数据/);
    await click('[data-store-action=reset]');
    await click('[data-engage=save]');
    await click('[data-discover-tab=activity]');
    await click('[data-filter=saved]');
    assert.equal(await page.locator('.store-card').count(),1);
    await click('[data-discover-tab=recommend]');
    await page.fill('.SearchInput','Nori');
    await page.press('.SearchInput','Enter');
    assert.equal(await page.locator('.store-card').count(),2);
    await click('.store-card');
    const before=await commands();
    await click('[data-buy=checkout]');
    await page.keyboard.press('Escape');
    await click('[data-buy=checkout]');
    await click('.trade-method input[value="1"]');
    await page.locator('[data-trade=pay]').dblclick();
    await click('[data-trade=orders]');
    assert.equal(await page.locator('.trade-record').count(),1);
    assert.match(await page.locator('.trade-record').innerText(),/支付宝/);
    await click('[data-trade=close]');
    assert.equal(await commands(),before);
    await page.keyboard.press('Escape');
    await click('.SearchResultsHead [data-action=back]');
    await click('.kongdesktop-titlebar__login');
    await click('[data-account-menu-action=creator]');
    await click('[data-review=PENDING]');
    assert.equal(await page.locator('.studio-work').count(),1);
    await click('[data-pub=income]');
    const initial=await commands();
    await click('[data-pub=withdraw]');
    await page.fill('#trade-amount','268.51');
    assert.ok(await page.isDisabled('[data-trade=next]'));
    await page.fill('#trade-amount','1.09');
    await click('[data-trade=next]');
    await click('[data-trade=back]');
    assert.equal(await page.inputValue('#trade-amount'),'1.09');
    await click('[data-trade=next]');
    await click('[data-trade=confirm]');
    await click('[data-trade=close]');
    assert.equal(await page.locator('.income-balance strong').innerText(),'¥267.41');
    assert.equal(await commands(),initial);
    await page.evaluate(()=>componentFixture.signIn('Other'));
    await click('[data-pub=income]');
    assert.equal(await page.locator('.income-row').count(),0);
    await click('.kd-navigation [data-view=store]');
    await click('[data-store-action=orders]');
    assert.equal(await page.locator('.trade-record').count(),0);
    assert.deepEqual(report.errors,[]);
    assert.deepEqual(report.remoteRequests,[]);
  }finally{await harness.close();}
});
