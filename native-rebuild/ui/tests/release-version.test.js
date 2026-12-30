import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const read = (relative) => fs.readFileSync(new URL(`../../${relative}`, import.meta.url), 'utf8');

test('release tags update only the configured version and increasing build number', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kong-version-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'tools/release'), { recursive: true });
  const script = 'tools/release/bump-version.mjs';
  fs.writeFileSync(path.join(root, script), read(script));
  const config = path.join(root, 'CMakeLists.txt');
  const source = read('CMakeLists.txt');
  assert.match(source, /^project\(Kongdesktop VERSION \d+\.\d+\.\d+ /m);
  assert.match(source, /^set\(KONGDESKTOP_RELEASE_BUILD [1-9]\d*\)/m);
  fs.writeFileSync(
    config,
    'project(Kongdesktop VERSION 1.0.0 LANGUAGES CXX)\nset(KONGDESKTOP_RELEASE_BUILD 100)\n',
  );
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: root }).status;
  assert.equal(run('1.0.3'), 0);
  assert.match(
    fs.readFileSync(config, 'utf8'),
    /VERSION 1\.0\.3 .*\nset\(KONGDESKTOP_RELEASE_BUILD 103\)/,
  );
  assert.notEqual(run('1.0.2'), 0);
  assert.notEqual(run('1.1.0', '103'), 0);
  assert.equal(run('1.1.0', '205'), 0);
  assert.match(fs.readFileSync(config, 'utf8'), /RELEASE_BUILD 205\)/);
});

test('native resources, desktop UI and installers consume the configured release', () => {
  const resource = read('platform/windows/kongdesktop_app.rc');
  for (const key of ['FILEVERSION', 'PRODUCTVERSION'])
    assert.ok(resource.includes(key + ' KONGDESKTOP_VERSION_RESOURCE'));
  for (const key of ['FileVersion', 'ProductVersion'])
    assert.ok(resource.includes(`VALUE "${key}", KONGDESKTOP_VERSION`));
  assert.match(
    read('core/application_settings/application_settings.h'),
    /CurrentVersion\[\] = KONGDESKTOP_VERSION/,
  );
  for (const file of [
    'platform/windows/native_home_window.cpp',
    'platform/windows/application_settings/update_transport.cpp',
    'platform/windows/weather/weather_http.cpp',
    'platform/windows/dynamic_island/remote_message_receiver.cpp',
    'platform/windows/wallpaper/download.cpp',
    'core/weather/weather_provider.cpp',
    'core/weather/weather_location.cpp',
  ]) {
    assert.match(read(file), /KONGDESKTOP_VERSION/, file);
  }
  for (const file of ['ui/app.js', 'ui/application-settings.js', 'ui/diagnostics.js'])
    assert.match(read(file), /APP_VERSION/);
  assert.match(read('../docs/design/desktop-hub/preferences.js'), /meta\[name=app-version\]/);
  assert.match(read('../docs/design/desktop-hub/preferences.js'), /PolyForm Noncommercial 1\.0\.0/);
  assert.match(read('ui/user-agreement.js'), /PolyForm Noncommercial License 1\.0\.0/);
  const installer = read('packaging/KongdesktopSetup.iss');
  for (const key of ['AppVersion', 'VersionInfoVersion', 'VersionInfoProductVersion'])
    assert.ok(installer.includes(key + '={#ProductVersion}'));
  for (const file of ['tools/package-release.ps1', 'tests/scripts/package-original-pages.ps1']) {
    assert.ok(read(file).includes('/DProductVersion=$version'));
    assert.ok(read(file).includes('KongdesktopSetup-$version'));
  }
  assert.ok(read('tests/scripts/package-original-pages.ps1').includes('previous-$outputName'));
});

test('protected playback audit stays inside the new workspace', () => {
  const audit = read('tests/unit/wallpaper_protected_playback_test.cpp');
  assert.ok(
    audit.includes('lume1.0.3\\\\native-rebuild\\\\build-artifacts\\\\wallpaper-library-audit'),
  );
  assert.doesNotMatch(audit, /kongdesktop1\.0\.2\.1/);
});
