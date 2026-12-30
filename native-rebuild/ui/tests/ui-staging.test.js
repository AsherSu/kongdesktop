import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const stageScript = path.join(repo, 'native-rebuild/cmake/StageUi.cmake');

test('default shell stages the native desktop with the v2 community', async () => {
  const artifacts = path.join(repo, 'build-artifacts/ui-staging-tests');
  await mkdir(artifacts, { recursive: true });
  const root = await mkdtemp(path.join(artifacts, 'mock-'));
  const source = path.join(root, 'source'),
    destination = path.join(root, 'staged');
  const header = path.join(root, 'manifest.h');
  const vendor = 'vendor/markdown-it/markdown-it.umd.min.js';
  await mkdir(path.join(source, 'vendor/markdown-it'), { recursive: true });
  await writeFile(
    path.join(source, vendor),
    await readFile(path.join(repo, 'native-rebuild/ui', vendor)),
  );
  await writeFile(path.join(source, 'index.html'), '<title>API</title>');
  await mkdir(path.join(source, 'hub/v2'), { recursive: true });
  await writeFile(
    path.join(source, 'hub/login.css'),
    await readFile(path.join(repo, 'native-rebuild/ui/hub/login.css')),
  );
  for (const file of [
    'community.js',
    'api.js',
    'account.js',
    'studio.js',
    'sdk.js',
    'online.css',
    'default-avatar.svg',
  ]) {
    await writeFile(
      path.join(source, 'hub/v2', file),
      await readFile(path.join(repo, 'native-rebuild/ui/hub/v2', file)),
    );
  }
  await mkdir(path.join(source, 'hub/shared'), { recursive: true });
  for (const file of [
    'hub/shared/api.js',
    'hub/shared/login.js',
    'hub/shared/regions.js',
    'hub/shared/template-layout.js',
    'service-endpoints.js',
  ]) {
    await writeFile(
      path.join(source, file),
      await readFile(path.join(repo, 'native-rebuild/ui', file)),
    );
  }
  function stage() {
    const result = spawnSync(
      process.env.CMAKE || 'cmake',
      [
        '-DKONGDESKTOP_VERSION=3.2.1',
        '-DKONGDESKTOP_BUILD_NO=345',
        `-DUI_SOURCE=${source}`,
        `-DUI_DESTINATION=${destination}`,
        `-DUI_INTEGRITY_HEADER=${header}`,
        '-P',
        stageScript,
      ],
      { encoding: 'utf8', windowsHide: true },
    );
    assert.equal(result.status, 0, result.error?.message || result.stderr || result.stdout);
  }
  const text = (file) => readFile(path.join(destination, file), 'utf8');
  stage();
  const entry = await text('index.html'),
    manifest = await readFile(header, 'utf8');
  const hubCss = await text('mock-hub/hub.css');
  assert.match(hubCss, /\.sdk-stage:has\(\.sdk-paged\)\{display:flex;flex-direction:column/);
  const onlineCss = await text('hub/v2/online.css');
  assert.match(onlineCss, /\.local-artifact-option-main\{display:grid/);
  assert.match(onlineCss, /\.local-artifact-options\{[^}]*display:grid/);
  assert.match(onlineCss, /\.local-artifact-option\{box-sizing:border-box;display:flex!important/);
  assert.ok(
    entry.includes(
      "connect-src 'self' blob: http://127.0.0.1:49080 https://*.qiniup.com https://*.r2.cloudflarestorage.com;",
    ),
  );
  assert.ok(entry.includes("name='hub-api' content='http://127.0.0.1:49080'"));
  assert.ok(entry.includes('src="hub/v2/community.js"'));
  assert.ok(entry.includes('src="mock-hub/image-loading.js"'));
  assert.ok(!entry.includes('mock-hub/community.js'));
  assert.match(entry, /script-src 'self';/);
  assert.doesNotMatch(entry, /<script>|service-endpoints|app\.js|https:\/\/backend\./);
  for (const [, file] of entry.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)) {
    assert.ok(manifest.includes('"' + file + '"'), file);
    await access(path.join(destination, file));
  }
  const payload = new Set((await text('payload-manifest.txt')).trim().split(/\r?\n/));
  assert.ok(payload.has('hub/v2/default-avatar.svg'));
  assert.ok(manifest.includes('"hub/v2/default-avatar.svg"'));
  for (const file of [
    'hub/v2/account.js',
    'hub/v2/api.js',
    'hub/v2/studio.js',
    'hub/shared/api.js',
  ]) {
    const script = await text(file);
    for (const [, specifier] of script.matchAll(
      /(?:\bimport\s*\(\s*|\bfrom\s+)['"](\.{1,2}\/[^'"]+)['"]/g,
    )) {
      const dependency = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
      assert.ok(
        payload.has(dependency),
        `${file} imports ${dependency}, which is missing from the payload`,
      );
      assert.ok(manifest.includes('"' + dependency + '"'), dependency);
      await access(path.join(destination, dependency));
    }
  }
  assert.match(await text('mock-hub/bootstrap.js'), /hub\.start\(\)/);
  assert.match(await text('mock-hub/host.js'), /v1\|ready/);
  assert.match(await text('mock-hub/island.js'), /const assets='assets\/'/);
});
