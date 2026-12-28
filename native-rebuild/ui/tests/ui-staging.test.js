import test from 'node:test';
import {BACKEND_ORIGIN} from '../service-endpoints.js';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdir,mkdtemp,readFile,writeFile,access} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const repo=fileURLToPath(new URL('../../../',import.meta.url));
const stageScript=path.join(repo,'native-rebuild/cmake/StageUi.cmake');

test('UI staging excludes browser evidence and removes artifacts from incremental output',async t=>{
  const artifacts=path.join(repo,'build-artifacts/ui-staging-tests');
  await mkdir(artifacts,{recursive:true});
  const root=await mkdtemp(path.join(artifacts,'case-'));
  const source=path.join(root,'source'),destination=path.join(root,'staged');
  const header=path.join(root,'generated/ui_integrity_manifest.h');
  const put=async(base,relative,text='fixture')=>{
    const file=path.join(base,relative);await mkdir(path.dirname(file),{recursive:true});await writeFile(file,text);
  };
  const run=(cdn="")=>{
    const result=spawnSync(process.env.CMAKE||'cmake',[
      `-DQINIU_PUBLIC_ORIGIN=${cdn}`,`-DUI_SOURCE=${source}`,`-DUI_DESTINATION=${destination}`,`-DUI_INTEGRITY_HEADER=${header}`,'-P',stageScript,
    ],{encoding:'utf8',windowsHide:true});
    assert.equal(result.status,0,result.error?.message||result.stderr||result.stdout);
  };
  const included=['index.html','app.js','assets/icons/example.png','assets/sources/example.md',
    'vendor/notes-editor/LICENSE.txt','hub/api.js','hub/hub.js','vendor/markdown-it/LICENSE'];
  const retired=['account.js','publisher.js','template-store.js','store-publications-protocol.js','assets/store/dusk.jpg'];
  const excluded=[...retired,'music-visualizers/reference/runtime.js','build-artifacts/screenshots/new.png','test-results/example.png','playwright-report/report.html',
    'coverage/report.js','.cache/example.png','tests/fixture.js','tools/probe.js','node_modules/example/index.js',
    'music-visualizers/reference/verification/frame.png','music-effects/rain/evidence/frame.png',
    'music-visualizers/reference/source/editor.js'];
  for(const relative of [...included,...excluded])await put(source,relative);
  run();
  const manifest=await readFile(path.join(destination,'payload-manifest.txt'),'utf8');
  const integrity=await readFile(header,'utf8');
  assert.deepEqual(manifest.trim().split(/\r?\n/).sort(),[...included].sort());
  for(const relative of included)assert.equal(await readFile(path.join(destination,relative),'utf8'),'fixture');
  for(const relative of excluded){
    await assert.rejects(access(path.join(destination,relative)),{code:'ENOENT'});
    assert.ok(!integrity.includes(relative),'compiled integrity manifest excludes development files');
  }
  const stale=[...retired,'build-artifacts/old-browser/frame.png','music-visualizers/reference/verification/stale.png'];
  for(const relative of stale)await put(destination,relative,'stale evidence');
  await put(source,'build-artifacts/new-browser/extra.png');
  run();
  for(const relative of stale)await assert.rejects(access(path.join(destination,relative)),{code:'ENOENT'});
  assert.equal(await readFile(path.join(destination,'payload-manifest.txt'),'utf8'),manifest);
  assert.equal(await readFile(header,'utf8'),integrity,'new test evidence cannot change the product identity');
  await put(source,'index.html', "img-src 'self'; media-src 'self'; connect-src 'self'; script-src 'self'");
  run();
  const csp=await readFile(path.join(destination,'index.html'),'utf8');
  for(const directive of ['img-src','media-src','connect-src'])
    assert.ok(csp.includes(directive+' '+BACKEND_ORIGIN+" 'self'"));
  assert.ok(csp.endsWith("script-src 'self'"));
  run("https://cdn.example.test");
  const withCdn=await readFile(path.join(destination,'index.html'),'utf8');
  assert.ok(withCdn.includes("img-src https://cdn.example.test "+BACKEND_ORIGIN+" 'self'"));
  t.diagnostic(`UI staging fixture: ${root}`);
});

test('default shell stages the native desktop with the v2 community and removes the desktop bootstrap when switched',async()=>{
  const artifacts=path.join(repo,'build-artifacts/ui-staging-tests');
  await mkdir(artifacts,{recursive:true});
  const root=await mkdtemp(path.join(artifacts,'mock-'));
  const source=path.join(root,'source'),destination=path.join(root,'staged');
  const header=path.join(root,'manifest.h');
  const vendor='vendor/markdown-it/markdown-it.umd.min.js';
  await mkdir(path.join(source,'vendor/markdown-it'),{recursive:true});
  await writeFile(path.join(source,vendor),await readFile(path.join(repo,'native-rebuild/ui',vendor)));
  await writeFile(path.join(source,'index.html'),'<title>API</title>');
  await mkdir(path.join(source,'hub/v2'),{recursive:true});
  for(const file of ['login.css','login.js'])await writeFile(path.join(source,'hub',file),await readFile(path.join(repo,'native-rebuild/ui/hub',file)));
  for(const file of ['community.js','api.js','account.js','studio.js','sdk.js','online.css']){
    await writeFile(path.join(source,'hub/v2',file),await readFile(path.join(repo,'native-rebuild/ui/hub/v2',file)));
  }
  function stage(mode){
    const result=spawnSync(process.env.CMAKE||'cmake',[
      `-DKONGDESKTOP_HUB_MOCK=${mode}`,'-DKONGDESKTOP_VERSION=3.2.1','-DKONGDESKTOP_BUILD_NO=345',`-DUI_SOURCE=${source}`,`-DUI_DESTINATION=${destination}`,
      `-DUI_INTEGRITY_HEADER=${header}`,'-P',stageScript
    ],{encoding:'utf8',windowsHide:true});
    assert.equal(result.status,0,result.error?.message||result.stderr||result.stdout);
  }
  const text=file=>readFile(path.join(destination,file),'utf8');
  stage('ON');
  const entry=await text('index.html'),manifest=await readFile(header,'utf8');
  assert.ok(entry.includes("connect-src 'self' blob: http://127.0.0.1:49080 https://*.qiniup.com https://*.r2.cloudflarestorage.com;"));
  assert.ok(entry.includes("name='hub-api' content='http://127.0.0.1:49080'"));
  assert.ok(entry.includes('src="hub/v2/community.js"'));
  assert.ok(!entry.includes('mock-hub/community.js'));
  assert.match(entry,/script-src 'self';/);
  assert.doesNotMatch(entry,/<script>|service-endpoints|app\.js|https:\/\/backend\./);
  for(const [,file] of entry.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)){
    assert.ok(manifest.includes('"'+file+'"'),file);
    await access(path.join(destination,file));
  }
  assert.match(await text('mock-hub/bootstrap.js'),/hub\.start\(\)/);
  assert.match(await text('mock-hub/host.js'),/v1\|ready/);
  assert.match(await text('mock-hub/island.js'),/const assets='assets\/'/);
  stage('OFF');
  assert.ok(entry.includes("data-build='345'"));
  assert.ok(entry.includes("name='app-version' content='3.2.1'"));
  assert.equal(await text('index.html'),"<meta name='app-version' content='3.2.1'><title>API</title>");
  assert.doesNotMatch(await readFile(header,'utf8'),/mock-hub/);
  await assert.rejects(access(path.join(destination,'mock-hub/bootstrap.js')),{code:'ENOENT'});
});
