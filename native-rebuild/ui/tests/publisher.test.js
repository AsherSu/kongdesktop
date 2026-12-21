import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validTemplateCommand,validTemplateState} from '../desktop-templates.js';
import {createBridge,validHostMessage} from '../bridge.js';
import {validPublication,validStoreCommand} from '../store-publications-protocol.js';
import {categories,publicationCaption,publicationDetails} from '../publication.js';
import {setLanguage} from '../localization.js';
import {initialState,reduce} from '../state.js';
import {library,search} from '../pages.js';
import {wallpaperCollection} from '../wallpapers.js';

const widgets=JSON.parse(readFileSync(new URL('../assets/store/widgets.json',import.meta.url),'utf8'));
const fields={source:'custom-10234567-1',name:'晨雾 <b>',author:'青禾',intro:'<img src=x>',price:2,kind:'wallpaper'};
const listing={...fields,id:'5076ee86-2d63-4953-960c-722c0afa9c35',mediaKind:'image',width:1920,height:1080,bytes:12000,
  status:'APPROVED',publishedAt:1782000000000};
const state={items:[],published:[listing],undo:false,notice:'',reopen:false};

test('wallpaper publishing only accepts a local library id and public descriptive fields',()=>{
  assert.equal(validTemplateCommand('publish',fields),false);
  assert.ok(validStoreCommand('publish',{...fields,requestId:1}));
  for(const change of [{source:'official-id'},{source:'custom-../x'},{source:widgets[0].id},{kind:'clock'},
    {path:'C:/other'},{url:'https://example.test/'},{options:widgets[0].options},{price:0.5},{author:' '},
    {requestId:0},{cover:'data:image/svg+xml;base64,AA=='},{token:'fake'},{cover:'https://example.test/x'}]){
    assert.equal(validStoreCommand('publish',{...fields,requestId:1,...change}),false);
  }
  assert.equal(validTemplateState(state),false);
  assert.ok(validPublication(listing));
  for(const change of [{options:widgets[0].options},{width:-1},{mediaKind:'html'},{source:'official'},{bytes:0},{bytes:2**30+1},
    {status:'UPLOADING'},{token:'fake'},{coverUrl:'http://example.test/1.png'},{assetUrl:'javascript:alert(1)'}]){
    assert.equal(validPublication({...listing,...change}),false);
  }
});
test('the store bridge separates server history, direct uploads and template operations',()=>{
  const sent=[],bridge=createBridge({postMessage:value=>sent.push(value)});
  assert.ok(bridge.storePublications('mine',{requestId:1,page:1}));
  assert.ok(bridge.storePublications('publish',{requestId:2,...fields}));
  assert.equal(bridge.storePublications('mine',{requestId:1,page:1,userId:'other'}),false);
  assert.equal(bridge.storePublications('approve',{requestId:1,id:listing.id}),false);
  assert.equal(sent[1].scope,'store-publications');
  const response={version:1,type:'store-publications-state',requestId:1,page:1,action:'mine',total:1,status:'ready',publications:[listing]};
  assert.ok(validHostMessage(response));
  assert.equal(validHostMessage({...response,publications:Array(51).fill(listing)}),false);
  assert.equal(validHostMessage({...response,token:'fake'}),false);
  for(const status of ['PENDING','APPROVED','REJECTED']){
    assert.ok(validHostMessage({version:1,type:'store-publications-state',action:'publish',requestId:2,
      status:'ready',publication:{...listing,status}}));
  }
});

test('malformed replies fail only the corresponding publication operation without exposing fields',()=>{
  let dispatch;
  const received=[];
  const bridge=createBridge({addEventListener:(_,listener)=>{dispatch=listener;}});
  bridge.subscribe(message=>received.push(message));
  const reply={version:1,type:'store-publications-state',requestId:3,action:'publish',status:'ready',
    publication:{...listing,token:'invalid'}};
  dispatch({data:reply});
  dispatch({data:{...reply,requestId:0}});
  assert.deepEqual(received,[{version:1,type:reply.type,requestId:3,action:'publish',status:'error',error:'invalid-response'}]);
});

test('published wallpapers only appear under their matching store filter',()=>{
  const base={...initialState(),desktopTemplates:state,storeWallpapers:[listing,{...listing,status:'PENDING'}]};
  const visible=kind=>wallpaperCollection({...base,view:'wallpaperOfficial',
    wallpaperBrowse:{official:{page:1,query:'晨雾',kind}}}).items;
  assert.equal(visible('image')[0].publication,listing);
  assert.deepEqual(visible('video'),[]);
  assert.deepEqual(wallpaperCollection({...base,view:'wallpaperLibrary'}).items,[]);
  assert.deepEqual(base.wallpaper.catalog,[]);
});

test('approved images are discoverable by default and by name before the official catalog loads',()=>{
  const image={...listing,width:0,height:0,coverUrl:'https://cdn.example.test/publications/wallpaper/fixture/cover.webp'};
  const base={...initialState(),storeWallpapers:[image,{...image,status:'PENDING'},{...image,status:'REJECTED'}]};
  const market=reduce(base,{type:'navigate',view:'wallpaperOfficial'});
  const query='晨雾';
  const filtered=reduce(market,{type:'wallpaper-filter',query});
  for(const html of [library(market),library(filtered),search({...base,view:'search',query})]){
    assert.equal((html.match(/data-wallpaper-listing=/g)||[]).length,1);
    assert.ok(html.includes(`data-wallpaper-listing="${image.id}"`));
    assert.match(html,/晨雾 &lt;b&gt;/);
    assert.doesNotMatch(html,/data-wallpaper-source="official"/);
  }
  assert.doesNotMatch(search({...base,view:'search',query:'unrelated'}),/data-wallpaper-listing=/);
});

test('the store card uses the cover and details preview the downloadable still image',()=>{
  const base='https://cdn.example.test/publications/wallpaper/fixture/';
  const image={...listing,bytes:17489,coverUrl:base+'cover.webp',assetUrl:base+'wallpaper.png'};
  const state=reduce({...initialState(),storeWallpapers:[image]},{type:'navigate',view:'wallpaperOfficial'});
  assert.ok(library(state).includes(`src="${image.coverUrl}"`));
  assert.ok(publicationDetails(image).includes(`src="${image.assetUrl}"`));
  const large=publicationDetails({...image,bytes:20*1024*1024});
  assert.ok(large.includes(`src="${image.coverUrl}"`));
  assert.match(large,/作者封面/);
});

test('the gallery and details escape user text and render no edit or removal controls',()=>{
  for(const item of [listing,...widgets]){
    const markup=publicationDetails(item,null,{library:[]});
    assert.doesNotMatch(markup,/<(input|button|textarea|select|form)\b|contenteditable|data-remove/);
    assert.match(markup,/发布类型/);
  }
  assert.match(publicationCaption(listing,true),/桌面壁纸 · 青禾/);
  assert.match(publicationCaption(widgets[0],true),/桌面组件 · Nori/);
  assert.match(publicationDetails(listing,null,{library:[]}),/晨雾 &lt;b&gt;[\s\S]*&lt;img src=x&gt;/);
  assert.match(publicationDetails(widgets[0]),new RegExp(widgets[0].options.size+' px'));
});

test('only wallpapers are available to publish in each language',()=>{
  try{
    for(const [language,titles] of [['zh-CN',['桌面壁纸']],
      ['en',['Desktop wallpapers']]]){
      setLanguage(language);assert.deepEqual(Object.values(categories()),titles);
    }
    setLanguage('zh-TW');assert.match(categories().wallpaper,/壁紙/);
    assert.deepEqual(Object.keys(categories()),['wallpaper']);
  }finally{setLanguage('zh-CN');}
});

test('publisher categories, draft preservation, gallery and keyboard navigation in Edge',{
  skip:process.env.KONGDESKTOP_UI_BROWSER_TESTS!=='1',timeout:120000,
},async()=>{await import('./publisher-browser.mjs');});
