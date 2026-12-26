const client=require('./mock-hub-parity.cjs');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const dir=path.resolve(process.argv[2]||'build-artifacts/hub-client');
const out=path.join(dir,'local-screens');
fs.mkdirSync(out,{recursive:true});
async function run(){
 const instance=await client(dir,true);
 const p=instance.page;
 const errors=[];
 const act=id=>p.locator('[data-act="'+id+'"]').first().click();
 p.setDefaultTimeout(5000);
 p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack);});
 p.on('console',msg=>{if(msg.type()==='error')console.error(msg.text().slice(0,200));});
 try{
   await p.waitForFunction(()=>!!window.nativeLocal);
   await p.waitForTimeout(400);
   const ids=await p.evaluate(()=>nativeLocal.ids().filter(isSystemComponent));
   console.log('native',ids);
   assert.equal(ids.length,19);
   const shot=key=>p.screenshot({path:path.join(out,key+'.png')});
   await shot('local');
   for(const id of ids){
     await p.evaluate(id=>nativeLocal.open(id,true),id);
     await p.waitForSelector('.part-settings');
     assert.equal(await p.locator('[data-act^="uninstall:"]').count(),0);
     await shot(id);
     const count=await p.locator('[data-act^="section:"]').count();
     for(let i=1;i<count;i++)await act('section:'+i);
     await act('return');
     console.log(id,count);
   }
   await p.evaluate(()=>nativeLocal.open("clock",true));
   await p.locator('[data-builtin=style]').selectOption('mond');
   await p.waitForFunction(()=>document.querySelector('[data-builtin=style]')?.value==='mond');
   await p.waitForTimeout(300);
   await act('return');
   await p.evaluate(()=>nativeLocal.open("clock",true));
   assert.equal(await p.inputValue('[data-builtin=style]'),'mond');
   await act('return');
   for(const i of [3,1]){await act('local:'+i);await shot('tab-'+i);}
   await p.locator('[data-act^="previewWall:"]').first().click();
   await p.waitForFunction(()=>document.querySelector('#native-media img')?.naturalWidth>0);
   await shot('wallpaper-detail');
   await act('close');
   await p.locator('[data-act^="deletePaper:"]').first().click();
   await p.locator('[data-act^="removePaper:"]').first().click();
   await p.waitForSelector('[data-act^="previewWall:"]',{state:'detached'});
   await act('local:0');
   await act('save');await p.fill('#title','本地验证模板');await act('store');
   await p.waitForSelector('[data-act^="load:"]');
   await p.locator('[data-act^="load:"]').first().click();
   await p.waitForSelector('[data-act^="applyTemplate:"]');
   await shot('template-detail');
   await act('close');
   await p.locator('[data-act^="deleteTemplate:"]').first().click();
   await p.locator('[data-act^="removeTemplate:"]').first().click();
   await p.waitForSelector('[data-act^="load:"]',{state:'detached'});
   await act('local:2');
   await act('stock:3');
   assert.equal(await p.locator('.pager small').innerText(),'共 19 项');
   await p.fill('#local-query','时钟');
   await act('pick:clock');
   await act('return');
   assert.equal(await p.inputValue('#local-query'),'时钟');
   await act('hub:settings');
   await p.locator('[data-page-index="2"]').click();
   assert.equal(await p.locator('#access-results .pager small').innerText(),'共 19 项');
   await p.locator('[data-pref-action="back"]').click();
   await testExtensions(dir);
   assert.deepEqual(errors,[]);
 }catch(e){
   console.error((await p.innerText('body')).slice(0,480));
   throw e;
 }finally{await instance.close();}
}
// Verification mode blocks external packages. Check the WebView contract in
// the UI-only fixture without installing or running third-party plugin code.
async function testInstances(dir){
 const instance=await client(dir,true);
 const p=instance.page;
 const act=id=>p.locator('[data-act="'+id+'"]').first().click();
 const count=n=>p.waitForFunction(n=>document.querySelector('[data-act="step:clock:1"]')?.parentNode.querySelector('b').textContent===n+' / 16',n,{timeout:6000});
 try{
   p.setDefaultTimeout(6000);
   await p.waitForFunction(()=>!!window.nativeLocal);
   await p.waitForSelector('[data-act="step:clock:1"]:enabled');
   if(await p.getAttribute('[data-act="power:clock"]','aria-checked')==='false')await act('power:clock');
   await count(1);
   await act('step:clock:1');await count(2);
   await act('pick:clock');
   await act('slot:1');
   await p.waitForSelector('[data-act="slot:1"].active');
   const style=p.locator('[data-builtin=style]');
   const original=await style.inputValue();
   const next=await style.evaluate(e=>Array.from(e.options).find(o=>o.value!==e.value).value);
   await style.selectOption(next);
   await act('slot:0');
   await p.waitForSelector('[data-act="slot:0"].active');
   assert.equal(await style.inputValue(),original);
   await act('return');
   await act('step:clock:-1');await count(1);
   await act('step:clock:1');await count(2);
   await act('pick:clock');await act('slot:1');
   await p.waitForSelector('[data-act="slot:1"].active');
   assert.equal(await style.inputValue(),next);
   console.log('Native clock counter, selection and retained instance preferences passed');
 }finally{await instance.close();}
}
async function testExtensions(dir){
 const clientOnly=await client(dir);
 const p=clientOnly.page;
 try{
   p.setDefaultTimeout(5000);
   await p.evaluate(async()=>{
     const {attach}=await import('./hub/native-local.js');
     const host=new EventTarget();
     window.sent=[];
     host.postMessage=m=>window.sent.push(m);
     const emit=data=>host.dispatchEvent(new MessageEvent('message',{data}));
     attach(host);
     emit({type:'hub-native',version:1});
     const common={version:'1.0.0',cpu:false,gpu:false,memory:false};
     emit({type:'performance-state',version:1,instance:1,instances:1,enabled:false,running:false,locked:false,
       material:'none',materialStatus:'inactive',loadStatus:'fresh',error:'',width:400,height:190,
       result:'snapshot',saved:false,style:'1',color:'#ffffff',plugins:{selected:0,failed:false,items:[
         {...common,id:'demo.clock',name:'测试扩展',standalone:true,cpu:true},
         {...common,id:'demo.skin',name:'测试皮肤',extension:true,slot:'dock.theme@1'}]}});
     const rows=['a','b'].map((instanceId,i)=>({pluginId:'demo.clock',enabled:true,instanceId,instance:i+1,
       revision:i+1,values:{text:instanceId},layout:{position:'topLeft',opacity:100,locked:false}}));
     const inventory=()=>emit({type:'plugin-inventory',limits:{'demo.clock':4},instances:structuredClone(rows)});
     inventory();
     window.setInstanceCount=n=>{
       while(rows.length<n){
         const i=rows.length+1;
         rows.push({...structuredClone(rows[0]),enabled:true,instance:i,instanceId:'extra-'+i});
       }
       rows.length=n;
       inventory();
     };
     host.postMessage=m=>{
       window.sent.push(m);
       if(m.action==='inventory')return inventory();
       if(m.id!=='demo.clock')return;
       const r=rows.find(i=>i.instanceId===m.instanceId);
       if(['disable','enable'].includes(m.action))r.enabled=m.action==='enable';
       if(m.action==='set'){r.values[m.key]=m.value;r.revision++;}
       if(m.action==='layout')r.layout[m.key]=m.value;
       emit({type:'plugin-options',ok:true,id:'demo.clock',name:'测试扩展',managed:true,packageVersion:'1.0.0',
         instances:structuredClone(rows),
         schema:{groups:[{title:'组件参数',fields:[{key:'text',type:'string',maxLength:20,label:'标题'}]}]}});
     };
   });
   const act=id=>p.locator('[data-act="'+id+'"]').first().click();
   await p.fill('#local-query','测试');
   const count=n=>p.waitForFunction(n=>document.querySelector('.counter b')?.textContent===n+' / 4',n,{timeout:5000});
   await count(2);
   await act('step:demo.clock:-1');
   await count(1);
   await act('step:demo.clock:1');
   await count(2);
   assert.deepEqual(await p.evaluate(()=>sent.filter(m=>m.instanceId).map(m=>[m.action,m.instanceId])),[['disable','b'],['enable','b']]);
   await act('power:demo.clock');await count(0);
   assert.equal(await p.isDisabled('[data-act="step:demo.clock:-1"]'),true);
   await act('power:demo.clock');await count(2);
   await act('pick:demo.clock');
   await p.waitForSelector('#plugin-setting-text');
   assert.equal(await p.locator('.part-summary h1').innerText(),'测试扩展');
   assert.equal(await p.locator('.plugin-options :is(header,footer),.po-instance-top,dialog[open]').count(),0);
   await act('slot:1');
   assert.equal(await p.inputValue('#plugin-setting-text'),'b');
   await p.fill('#plugin-setting-text','second');await p.locator('#plugin-setting-text').blur();
   await p.selectOption('[data-layout=position]','center');
   await p.click('[data-layout=locked]');
   await act('slot:0');
   assert.equal(await p.inputValue('#plugin-setting-text'),'a');
   assert.equal(await p.inputValue('[data-layout=position]'),'topLeft');
   await act('slot:1');
   assert.equal(await p.inputValue('[data-layout=position]'),'center');
   assert.equal(await p.inputValue('#plugin-setting-text'),'second');
   assert.equal(await p.getAttribute('[data-layout=locked]','aria-checked'),'true');
   await act('section:1');
   await p.waitForSelector('[data-option-action=copy]');
   await act('section:0');
   assert.equal(await p.inputValue('#plugin-setting-text'),'second');
   await act('reset');
   assert.ok(await p.evaluate(()=>sent.some(m=>m.action==='reset'&&m.instanceId==='b'&&m.revision===3)));
   await act('power:demo.clock');
   assert.ok((await p.locator('.component-options').innerText()).includes('已保留实例'));
   await act('slot:1');
   await p.fill('#plugin-setting-text','paused');await p.locator('#plugin-setting-text').blur();
   await act('power:demo.clock');
   await act('slot:1');
   assert.equal(await p.inputValue('#plugin-setting-text'),'paused');
   await act('return');
   await p.evaluate(()=>setInstanceCount(4));
   await count(4);
   assert.equal(await p.isDisabled('[data-act="step:demo.clock:1"]'),true);
   await act('local:3');
   await act('dress:dock:demo.skin');
   assert.ok(await p.evaluate(()=>sent.some(m=>m.action==='toggle'&&m.id==='demo.skin')));
   await act('hub:settings');
   await p.locator('[data-page-index="2"]').click();
   await p.locator('[data-permission="system.cpu.read"]').click();
   assert.ok(await p.evaluate(()=>sent.includes('v1|widget|revoke|1')));
   console.log('Plugin settings, skin selection and permissions passed');
 }finally{await clientOnly.close();}
}
(process.argv.includes('--instances')?testInstances(dir):process.argv.includes('--extensions')?testExtensions(dir):run()).catch(e=>{console.error(e);process.exitCode=1});
