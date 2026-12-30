const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const client = require('./mock-hub-parity.cjs');
const dir = path.resolve(process.argv[2] || 'build-artifacts/hub-client');
const output = path.resolve(process.argv[3] || 'build-artifacts/hub-native');
fs.mkdirSync(output, { recursive: true });
const passed = [];
function pass(text) {
  passed.push(text);
  console.log(text);
}
async function run() {
  const instance = await client(dir);
  const { page: p, app } = instance;
  try {
    p.setDefaultTimeout(5000);
    const click = (selector) => p.locator(selector).filter({ visible: true }).first().click();
    const act = (id) => click('[data-act="' + id + '"]');
    const settings = (i) => click('[data-page-index="' + i + '"]');
    const titlebar = (key) => click('[data-window="' + key + '"]');
    await p.reload();
    await act('page:1');
    await act('hub:login');
    await p.waitForSelector('#login-form #login-email');
    await p.getByRole('button', { name: /支付宝.*推荐/ }).waitFor();
    assert.equal(await p.locator('[data-act^="hub:signin:"]').count(), 0);
    pass('未登录时展示验证码登录表单');
    await act('close');
    await act('hub:settings');
    await settings(4);
    for (const name of ['LICENSE', 'THIRD-PARTY.md', 'README.md']) {
      await click('a[href$="' + name + '"]');
      const panel = p.locator('dialog[open][aria-label="' + name + '"]');
      await panel.locator('pre').filter({ hasText: /.+/ }).waitFor();
      const clean = (s) => s.replace(/\r/g, '').replace(/^\uFEFF/, '');
      assert.ok(
        clean(await panel.locator('pre').textContent()) === clean(fs.readFileSync(name, 'utf8')),
        name,
      );
      await panel.locator('button').click();
      pass('本地文件 ' + name);
    }
    await click('[data-pref-action=update]');
    await p.waitForSelector('a[href$="/releases"]');
    const external = () =>
      p
        .locator('dialog[open] a[href^="https://"]')
        .evaluateAll((links) => links.map((a) => a.href));
    const links = await external();
    await settings(3);
    links.push(...(await external()));
    assert.equal(links.length, 3);
    for (const url of links) {
      assert.ok(
        fs.readFileSync('native-rebuild/apps/shell/hub_links.h', 'utf8').includes('"' + url + '"'),
      );
      assert.ok(
        fs.readFileSync(path.join(dir, 'ui/mock-hub/host.js'), 'utf8').includes("'" + url + "'"),
      );
    }
    pass('检查作者、版本、反馈链接目标，未访问外站');
    const session = await p.context().newCDPSession(p);
    const downloadPath = fs.mkdtempSync(path.join(output, 'export-'));
    await session.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath });
    await click('[data-pref-action=export]');
    const report = path.join(downloadPath, 'Kongdesktop-diagnostics.txt');
    for (let i = 0; i < 50 && !fs.existsSync(report); i++) await p.waitForTimeout(100);
    assert.match(fs.readFileSync(report, 'utf8'), /^Kongdesktop /);
    pass('导出诊断报告');
    const dimensions = () => p.evaluate(() => [innerWidth, innerHeight]);
    const [w, h] = await dimensions();
    for (const [x, y, edge] of [
      [2, h / 2, 'w'],
      [w - 2, h / 2, 'e'],
      [w / 2, 2, 'n'],
      [w / 2, h - 2, 's'],
      [6, 6, 'nw'],
      [w - 6, 6, 'ne'],
      [6, h - 6, 'sw'],
      [w - 6, h - 6, 'se'],
    ]) {
      await p.mouse.move(x, y);
      await p.waitForFunction(
        (edge) => document.documentElement.style.getPropertyValue('--sizing') === edge + '-resize',
        edge,
      );
    }
    pass('四边与四角调整大小的光标');
    await titlebar('maximize');
    await p.waitForSelector('[data-window=maximize][title="还原"]');
    await p.mouse.move(2, 100);
    assert.equal(await p.locator('html').getAttribute('data-sizing'), null);
    await titlebar('maximize');
    await p.waitForSelector('[data-window=maximize][title="最大化"]');
    assert.deepEqual(await dimensions(), [w, h]);
    pass('设置窗口最大化与还原');
    await click('[data-pref-action=back]');
    await titlebar('minimize');
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        [
          'Add-Type -Name QAWindow -Namespace Hub -MemberDefinition \'[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h); [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h,int n);\'',
          '$h=(Get-Process -Id ' + app.pid + ').MainWindowHandle',
          'if(![Hub.QAWindow]::IsIconic($h)){exit 1}',
          '[Hub.QAWindow]::ShowWindow($h,9)',
        ].join(';'),
      ],
      { windowsHide: true },
    );
    pass('原生窗口最小化与还原');
    await titlebar('close').catch((e) => {
      if (!p.isClosed()) throw e;
    });
    for (let i = 0; i < 50 && app.exitCode === null; i++)
      await new Promise((r) => setTimeout(r, 100));
    assert.equal(app.exitCode, 0);
    pass('关闭客户端');
    fs.writeFileSync(path.join(output, 'native.json'), JSON.stringify(passed, null, 2));
  } finally {
    await instance.close();
  }
}
run().catch((e) => {
  console.error(e.message.slice(0, 650));
  process.exitCode = 1;
});
