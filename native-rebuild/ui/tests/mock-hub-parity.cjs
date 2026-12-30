const { chromium } = require('playwright'),
  { spawn } = require('child_process'),
  fs = require('fs'),
  path = require('path'),
  os = require('os'),
  pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function client(dir, native = false) {
  if (!fs.existsSync(path.resolve(dir, 'ui/mock-hub/bootstrap.js')))
    throw Error('Build the desktop hub UI first.');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'kong-hub-qa-'));
  const app = spawn(
    path.resolve(dir, native ? 'KongdesktopLocalFixture.exe' : 'KongdesktopHubFixture.exe'),
    [],
    {
      windowsHide: true,
      env: {
        ...process.env,
        WEBVIEW2_USER_DATA_FOLDER: profile,
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
          '--remote-debugging-port=0 --remote-debugging-address=127.0.0.1',
      },
    },
  );
  const stop = () => {
    if (app.exitCode === null) app.kill();
  };
  process.on('exit', stop);
  try {
    let file = path.join(profile, 'EBWebView', 'DevToolsActivePort');
    for (let n = 0; n < 140 && !fs.existsSync(file) && app.exitCode === null; n++) await pause(100);
    if (!fs.existsSync(file))
      throw Error('WebView2 not available ' + app.exitCode + fs.readdirSync(profile));
    const port = Number(fs.readFileSync(file, 'utf8').split('\n')[0]);
    const browser = await chromium.connectOverCDP('http://127.0.0.1:' + port);
    const ctx = browser.contexts()[0],
      page = ctx.pages()[0] || (await ctx.waitForEvent('page'));
    await page.waitForSelector('[data-act=redeem]', { timeout: 10000 });
    return {
      page,
      browser,
      app,
      async close() {
        await page
          .evaluate(() => window.chrome.webview.postMessage('v1|window|close'))
          .catch(() => {});
        await browser.close().catch(() => {});
        await pause(300);
        stop();
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 });
      },
    };
  } catch (e) {
    stop();
    throw e;
  }
}

const { pathToFileURL } = require('url');
const { PNG } = require('pngjs');
const pixelmatch = require('pixelmatch');
const assert = require('node:assert/strict');
const dir = path.resolve(process.argv[2] || 'build-artifacts/hub-client');
const output = path.resolve(process.argv[3] || 'build-artifacts/hub-parity');
const design = path.resolve('docs/design/desktop-hub');
const W = 1296,
  H = 864;
const read = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const write = (file, data) => fs.writeFileSync(path.join(output, file), data);
const rows = [],
  errors = [],
  actions = [],
  coverage = new Set(),
  groups = [];
fs.mkdirSync(output, { recursive: true });

// Check every handler, even for actions that require a particular sample state.
function checkAssets() {
  const html = read(path.join(design, 'index.html'));
  const mock = path.join(dir, 'ui/mock-hub');
  for (const [, file] of html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)) {
    const expected = read(path.join(design, file)).replace(
      '../../../native-rebuild/ui/assets/',
      'assets/',
    );
    assert.equal(
      read(path.join(file.startsWith('vendor/') ? path.join(dir, 'ui') : mock, file)),
      expected,
      file,
    );
  }
  assert.equal(
    read(path.join(mock, 'bootstrap.js')),
    html.split('<script>')[1].split('</script>')[0],
    'inline bootstrap',
  );
}
function state() {
  const modal = document.querySelector('dialog[open]');
  const root = modal || document;
  const visible = (el) =>
    el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  const controls = [
    ...root.querySelectorAll('button,input,select,textarea,a,[data-act],summary,[role=button]'),
  ].filter(visible);
  const clean = (v) =>
    String(v)
      .replace(/(?:file:|https:)[^ \n]+?index.html/g, '<entry>')
      .replace(/:m\d{12,}/g, ':local');
  const ui = controls.map((el) => [
    el.localName,
    clean(el.dataset.act || el.id || JSON.stringify(el.dataset)),
    el.disabled ? 'disabled' : '',
    el.checked || false,
    el.getAttribute('aria-pressed'),
    el.getAttribute('aria-checked'),
    el.getAttribute('aria-selected'),
    el.getAttribute('aria-current'),
    el.title,
    el.getAttribute('aria-label'),
    el.protocol === 'blob:' ? 'blob:' + el.download : el.getAttribute('href'),
    el.localName === 'select' ? [...el.options].map((o) => [o.value, o.text, o.disabled]) : null,
    clean(
      el.localName === 'select' || el.localName === 'textarea' || el.localName === 'input'
        ? el.value
        : el.innerText,
    ).trim(),
  ]);
  return {
    ui,
    screen: clean((modal || document.querySelector('main')).innerText).trim(),
    modal: !!modal,
    copy: clean(window.lastCopy || ''),
    missing: [...(root.images || root.querySelectorAll('img'))]
      .filter((im) => visible(im) && im.complete && !im.naturalWidth)
      .map((im) => im.getAttribute('src').slice(0, 84)),
  };
}
async function interact(p, key) {
  const modal = p.locator('dialog[open]');
  const root = (await modal.count()) ? modal : p;
  const selector = key.startsWith('@') ? key.slice(1) : '[data-act="' + key + '"]';
  const el = root.locator(selector).filter({ visible: true }).first();
  await el.click({ timeout: 2000 });
  await p.mouse.move(1, 1);
}
async function main() {
  checkAssets();
  // Use native Edge font metrics and system scrollbars, as in WebView2.
  const edge = await chromium.launch({
    channel: 'msedge',
    headless: false,
    args: ['--window-position=-3000,0'],
  });
  const app = await client(dir);
  try {
    const ref = await edge.newPage({ viewport: { width: W, height: H }, colorScheme: 'light' });
    const pages = [ref, app.page];
    const sessions = await Promise.all(pages.map((p) => p.context().newCDPSession(p)));
    const both = (fn) => Promise.all(pages.map(fn));
    await Promise.all(
      sessions.map((c) =>
        c.send('Emulation.setDeviceMetricsOverride', {
          width: W,
          height: H,
          deviceScaleFactor: 1,
          mobile: false,
        }),
      ),
    );
    await Promise.all(
      sessions.map((c) => c.send('Emulation.setFocusEmulationEnabled', { enabled: true })),
    );
    const reference = pathToFileURL(path.join(design, 'index.html')).href;
    const fixed = Date.now();
    await both(async (p, i) => {
      p.setDefaultTimeout(3500);
      p.on('pageerror', (e) => errors.push('script ' + i + ' ' + e.message.slice(0, 150)));
      p.on('console', (m) => {
        if (m.type() === 'error')
          errors.push(
            'console ' + i + ' ' + m.location().url.slice(0, 145) + ' ' + m.text().slice(0, 160),
          );
      });
      p.on('request', (r) => {
        if (/^https?:/.test(r.url()) && !r.url().startsWith('https://kongdesktop.local/'))
          errors.push('network ' + r.url().slice(0, 90));
      });
      await p.emulateMedia({ colorScheme: 'light' });
      await p.clock.setFixedTime(fixed);
      await p.addInitScript(() => {
        let seed = 31;
        Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        // Keep clipboard tests local, without overwriting the user's clipboard.
        Object.defineProperty(navigator, 'clipboard', {
          value: { writeText: async (s) => (window.lastCopy = s) },
        });
        const exec = document.execCommand.bind(document);
        document.execCommand = (op, ...args) => {
          if (op !== 'copy') return exec(op, ...args);
          window.lastCopy = document.activeElement.value;
          return true;
        };
      });
    });
    let current = '';
    async function reset() {
      await both(async (p, i) => {
        if (i) await p.reload();
        else await p.goto(reference);
        await p.waitForSelector('[data-act=redeem]');
        await p.mouse.move(1, 1);
        await p.addStyleTag({
          content:
            '*,*::before,*::after{animation-duration:.001ms!important;animation-delay:0ms!important;transition-duration:0s!important;scroll-behavior:auto!important;caret-color:transparent!important}',
        });
      });
    }
    async function check(label) {
      if (label)
        await both((p) =>
          p.evaluate(async () => {
            await document.fonts.ready;
            for (const animation of document.getAnimations()) {
              if (animation.id === 'hub-enter') animation.finish();
              // Compare the same wallpaper frame in both Chromium processes.
              if (['northern-lights', 'sunlight'].includes(animation.animationName)) {
                animation.pause();
                animation.currentTime = 0;
              }
            }
            await Promise.all([...document.images].map((img) => img.decode().catch(() => {})));
            await new Promise((r) => setTimeout(r, 100));
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          }),
        );
      const [a, b] = await both((p) => p.evaluate(state));
      const equal =
        JSON.stringify(a.ui) === JSON.stringify(b.ui) && a.modal === b.modal && a.copy === b.copy;
      const sameText = a.screen === b.screen;
      if (!equal || !sameText || a.missing.length || b.missing.length) {
        errors.push(
          [
            current,
            label || actions.at(-1),
            'controls',
            equal,
            'text',
            sameText,
            a.missing,
            b.missing,
          ].join(' '),
        );
        write('issue-' + errors.length + '.json', JSON.stringify({ a, b }, null, 2));
      }
      a.ui.forEach((x) => coverage.add(x[1]));
      if (!label || process.env.HUB_FAST) return;
      const name = String(rows.length + 1).padStart(3, '0');
      const captures = await Promise.all(
        sessions.map(async (c, i) => {
          const raw = Buffer.from(
            (await c.send('Page.captureScreenshot', { format: 'png' })).data,
            'base64',
          );
          write(name + (i ? '-client.png' : '-design.png'), raw);
          return PNG.sync.read(raw);
        }),
      );
      const [left, right] = captures;
      assert.equal(left.width, right.width);
      assert.equal(left.height, right.height);
      const diff = new PNG({ width: left.width, height: left.height });
      const pixels = pixelmatch(left.data, right.data, diff.data, left.width, left.height, {
        threshold: 0.1,
        diffColor: [225, 29, 72],
      });
      write(name + '-diff.png', PNG.sync.write(diff, { deflateLevel: 2 }));
      rows.push({
        name,
        group: current,
        label,
        controls: a.ui.length,
        equal,
        sameText,
        pixels,
        ratio: +((100 * pixels) / left.width / left.height).toFixed(3),
      });
    }
    const shot = check;
    const go = async (...steps) => {
      for (const key of steps) {
        if (typeof key === 'number') {
          await pause(key);
          continue;
        }
        if (key.startsWith('=')) {
          await shot(key.slice(1));
          continue;
        }
        if (key.startsWith('!')) await both((p) => p.keyboard.press(key.slice(1)));
        else if (key.startsWith('~')) {
          const [selector, ...v] = key.slice(1).split('|');
          await both((p) => p.locator(selector).first().fill(v.join('|')));
        } else if (key.startsWith('>')) {
          const [button, fixture] = key.slice(1).split('|');
          const file = await require('./mock-hub-files.cjs')(fixture, ref, design);
          await both(async (p) => {
            const [chooser] = await Promise.all([
              p.waitForEvent('filechooser'),
              interact(p, button),
            ]);
            await chooser.setFiles(file);
          });
          await pause(400);
        } else if (key.startsWith('+')) {
          const file = fs.readFileSync(path.join(design, 'components.png'));
          await both((p) =>
            p
              .locator(key.slice(1))
              .first()
              .setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: file }),
          );
          await pause(360);
        } else if (key.startsWith('%')) {
          const [selector, value] = key.slice(1).split('|');
          await both((p) => p.locator(selector).first().selectOption(value));
        } else if (key === 'verify') {
          await both(async (p) => p.fill('#contact-code', await p.innerText('#code-status b')));
        } else if (key === 'paste') {
          await both((p) =>
            p.locator('.clip-pad').evaluate((el) => {
              const clipboardData = new DataTransfer();
              clipboardData.setData('text/plain', '桌面测试');
              el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }));
            }),
          );
        } else if (key === 'playing') {
          await both(async (p) => {
            await p.waitForFunction(() =>
              [...document.querySelectorAll('video')].some((v) => v.currentTime > 0 && !v.paused),
            );
            // After checking autoplay, capture both native transport bars at the same frame.
            await p
              .locator('video')
              .first()
              .evaluate((v) => {
                v.pause();
                v.currentTime = 0.25;
              });
          });
          await pause(350);
        } else await both((p) => interact(p, key));
        actions.push(key);
        await pause(23);
        await check();
      }
    };
    const group = async (title, ...steps) => {
      if (process.env.HUB_ONLY && !title.match(process.env.HUB_ONLY)) return;
      current = title;
      const start = actions.length,
        previousErrors = errors.length;
      try {
        await reset();
        await go(...steps);
      } catch (e) {
        errors.push(title + ' ' + e.message.slice(0, 200));
        console.error(errors.at(-1));
      }
      console.log(title, actions.length, rows.length, errors.length);
      groups.push({ title, actions: actions.slice(start), errors: errors.slice(previousErrors) });
      write(
        'results.json',
        JSON.stringify({ rows, actions, groups, errors, coverage: [...coverage] }, null, 2),
      );
    };
    await require('./mock-hub-scenarios.cjs')(group);
    await require('./mock-hub-flows.cjs')(group);
    if (errors.length) {
      console.log(errors.slice(0, 10));
      process.exitCode = 1;
    }
  } finally {
    await edge.close();
    await app.close();
  }
}
module.exports = client;
if (require.main === module)
  main().catch((e) => {
    console.error(e.message.slice(0, 300));
    process.exit(1);
  });
