import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';

// 用独立的参数记录程序代替用户正在运行的 Shell，避免打开或修改真实桌面。
const dir = mkdtempSync(join(tmpdir(), 'Kong launcher '));
try {
  const launcher = join(dir, 'KongdesktopLauncher.exe');
  copyFileSync(process.argv[2], launcher);
  assert.equal(spawnSync(launcher, [], { windowsHide: true }).status, 1);
  copyFileSync(process.execPath, join(dir, 'KongdesktopShell.exe'));
  writeFileSync(
    join(dir, 'probe.cjs'),
    `require('fs').writeFileSync('args.json',JSON.stringify(process.argv.slice(2)))`,
  );
  const args = ['--login-callback', 'kong://example/a b', '中文', 'escaped"quote'];
  assert.equal(spawnSync(launcher, ['probe.cjs', ...args], { windowsHide: true }).status, 0);
  let result;
  for (let retry = 0; retry < 100 && !result; retry++) {
    await wait(40);
    try {
      result = readFileSync(join(dir, 'args.json'), 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  assert.deepEqual(JSON.parse(result), args);
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
