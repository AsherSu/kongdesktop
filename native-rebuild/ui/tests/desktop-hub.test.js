import test from 'node:test';
import assert from 'node:assert/strict';
import {templateDependencies} from '../hub/template-layout.js';
import {createApi,digest} from '../hub/api.js';
import {inventory,localPage,permissions} from '../hub/local.js';
import {initialState,reduce} from '../state.js';

const ok=data=>Response.json({code:0,msg:'',data});
const token={accessToken:'access',refreshToken:'refresh',userId:'12'};
const login={mobile:'13800000000',code:'123456',challengeId:crypto.randomUUID()};
const me={userId:'12',creatorStatus:'NONE'};
const origin='https://hub.example';
function client(respond,expired){
  const transport=async (url,init)=>{
    assert.equal(url.origin,origin);
    assert.equal(init.headers['tenant-id'],'1');
    assert.equal(init.credentials,'omit');
    assert.equal(init.redirect,'error');
    assert.ok(url.pathname.startsWith('/app-api/kong/'));
    const path=url.pathname.slice('/app-api/kong'.length);
    if(path==='/auth/sessions'){
      assert.equal(init.headers.Authorization,undefined);
      assert.equal(JSON.parse(init.body).mobile,login.mobile);
      return ok(token);
    }
    if(path==='/me')return ok(me);
    return respond(path,init,url);
  };
  return createApi({origin,transport,expired});
}
test('guest mode rejects community reads and does not probe legacy endpoints',async()=>{
  let calls=0;
  const api=client(()=>{calls++;return Response.json({code:1600001001,msg:'验证码过期'});});
  await assert.rejects(api.get('/works'),/请先登录/);
  assert.equal(calls,0);
  await assert.rejects(api.post('/auth/challenges',{mobile:login.mobile}),/验证码过期/);
  assert.equal(calls,1);
});
test('concurrent expired requests share one refresh and preserve idempotency keys',async()=>{
  const seen=new Map();let refreshes=0;
  const api=client(async(path,init)=>{
    if(path==='/auth/refresh'){
      refreshes++;assert.equal(JSON.parse(init.body).refreshToken,token.refreshToken);
      await new Promise(resolve=>setTimeout(resolve,20));
      return ok({...token,accessToken:'next'});
    }
    const key=init.headers['Idempotency-Key'];
    assert.ok(key);
    if(init.headers.Authorization==='Bearer access'){
      seen.set(path,key);return Response.json({code:401});
    }
    assert.equal(init.headers.Authorization,'Bearer next');
    assert.equal(seen.get(path),key);
    return ok(true);
  });
  await api.login(login);
  await Promise.all([api.post('/reports',{}),api.post('/version-checks',{})]);
  assert.equal(refreshes,1);assert.equal(new Set(seen.values()).size,2);
});
test('expired refresh clears credentials and later calls require login',async()=>{
  let expired=0;
  const api=client(()=>Response.json({code:401}),()=>expired++);
  await api.login(login);
  await assert.rejects(api.get('/works'));
  await assert.rejects(api.get('/works'),/请先登录/);
  assert.equal(expired,1);
});
test('upload sends credentials only to Kong and waits for asset verification',async()=>{
  const file=new File(['cover'],'cover.webp',{type:'image/webp'});
  const sha256=await digest(file);
  const calls=[];
  const api=createApi({origin,transport:async(url,init)=>{
    calls.push(url.pathname);
    if(url.origin!==origin){
      assert.equal(init.headers,undefined);
      assert.equal(init.body.get('file').name,file.name);
      assert.equal(init.body.get('key'),'planned');
      return new Response(null,{status:204});
    }
    if(url.pathname.endsWith('/auth/sessions'))return ok(token);
    if(url.pathname.endsWith('/me'))return ok(me);
    assert.equal(init.headers.Authorization,'Bearer access');
    if(url.pathname.endsWith('/assets')){
      assert.deepEqual(JSON.parse(init.body),{mime:file.type,byteCount:file.size,purpose:'COVER',sha256});
      return ok({assetId:'asset',uploadUrl:'https://objects.example/put',formFields:{key:'planned'}});
    }
    if(url.pathname.endsWith('/verification'))return ok({state:'PENDING'});
    return ok({state:'VERIFIED',purpose:'COVER',sha256});
  }});
  await api.login(login);
  assert.equal(await api.upload(file,'COVER'),'asset');
  assert.deepEqual(calls.slice(-3),['/put','/app-api/kong/assets/asset/verification','/app-api/kong/assets/asset']);
});
test('installed skins are separate and only third-party packages can be removed',()=>{
  const state=initialState();
  state.performance.plugins={items:[
    {extension:true,id:'demo.theme',name:'皮肤',slot:'dock.theme@1'},
    {standalone:true,id:'demo.app',name:'测试',app:true,denied:512}]};
  const route={kind:'WIDGET',q:'',filter:'system',page:1};
  assert.equal(inventory(state,[],'SKIN').filter(x=>!x.system).length,1);
  assert.doesNotMatch(localPage(route,state,[]),/uninstall:|demo.theme/);
  const functional=localPage({...route,filter:''},state,[]);
  assert.match(functional,/功能组件/);
  assert.match(functional,/uninstall:2/);
  assert.match(functional,/共 1 项/);
  assert.doesNotMatch(functional,/demo.theme|全部组件/);
  route.filter='on';
  const rendered=localPage(route,state,[{pluginId:'demo.app',enabled:true}]);
  assert.match(rendered,/uninstall:2/);assert.doesNotMatch(rendered,/demo.theme/);
  assert.match(permissions(state),/widget-grant-146/);
  route.q='no matches';route.page=99;
  assert.match(localPage(route,state,[]),/共 0 项/);assert.equal(route.page,1);
});

test('retired account and catalog scopes cannot cross the native bridge',async()=>{
  const {createBridge,validHostMessage}=await import('../bridge.js');
  const bridge=createBridge({postMessage(){assert.fail('retired native command sent');}});
  for(const name of ['account','storeCatalog','storePublications'])assert.equal(bridge[name],undefined);
  for(const type of ['account-state','store-catalog-state','store-publications-state']){
    assert.equal(validHostMessage({version:1,type}),false);
  }
  for(const action of ['acquire','publish','widget-save','widget-apply']){
    assert.equal(bridge.desktopTemplates(action,{id:crypto.randomUUID()}),false);
  }
});

test('obsolete store and publishing views are no longer registered',()=>{
  const state={...initialState(),view:'hub'};
  for(const view of ['store','publish'])assert.equal(reduce(state,{type:'navigate',view}),state);
});

test('cloud layouts deduplicate instance versions and preserve existing optional dependencies',async()=>{
  const a=crypto.randomUUID(),b=crypto.randomUUID();
  const instance=versionId=>({versionId,display:0,x:0,y:0,width:1,height:0.25});
  const file=(instances,fields={})=>new Blob([JSON.stringify({kind:'TEMPLATE',displayCount:1,instances,...fields})]);
  assert.deepEqual(await templateDependencies(file([instance(a),instance(b),instance(a)]),[{versionId:a,required:false}]),
    [{versionId:a,required:false},{versionId:b,required:true}]);
  await assert.rejects(templateDependencies(file([{...instance(a),display:1}])),/显示器编号/);
  await assert.rejects(templateDependencies(file([instance(a)],{localPath:'invalid'})),/云端桌面模板/);
  await assert.rejects(templateDependencies(file(Array.from({length:65},()=>instance(crypto.randomUUID())))),/64/);
});

test('draft deletion sends the current revision as a query parameter',async()=>{
  const api=client((path,init,url)=>{
    assert.equal(init.method,'DELETE');
    assert.equal(url.searchParams.get('revision'),'3');
    return ok(true);
  });
  await api.login(login);
  assert.equal(await api.del('/studio/versions/'+crypto.randomUUID(),{revision:3}),true);
});
