const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { PNG } = require('pngjs');
const client = require('./mock-hub-parity.cjs');
const dir = path.resolve(process.argv[2] || 'build-artifacts/hub-client');
async function run() {
  const app = await client(dir, true),
    p = app.page,
    errors = [],
    calls = [];
  let state = 'PENDING',
    device;
  const qr = new PNG({ width: 20, height: 20 });
  qr.data.fill(255);
  const qrCode = 'data:image/png;base64,' + PNG.sync.write(qr).toString('base64');
  const routes = {
    '/auth/challenges': () => ({ challengeId: 'challenge', expiresIn: 300, resendAfter: 60 }),
    '/auth/alipay/challenges': () => ({
      challengeId: 'qr',
      pollToken: 'poll',
      expiresIn: 15,
      interval: 1,
      qrCode,
    }),
    '/auth/alipay/status': () => ({
      status: state,
      loginTicket: state === 'CONFIRMED' ? 'ticket' : undefined,
    }),
    '/auth/sessions': () => ({ accessToken: 'access', refreshToken: 'refresh' }),
    '/me': () => ({
      nickname: '测试用户',
      handle: 'demo',
      userId: '42',
      creatorStatus: 'NONE',
      unreadCount: 0,
    }),
    '/auth/session': () => true,
  };
  const server = http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    const key = req.url.slice('/app-api/kong'.length);
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const data = raw ? JSON.parse(raw) : {};
    if (!routes[key] || req.headers['tenant-id'] !== '1') errors.push(key);
    if (data.deviceId) {
      device ??= data.deviceId;
      if (device !== data.deviceId) errors.push('device changed');
    }
    if (key === '/me' && req.headers.authorization !== 'Bearer access')
      errors.push('missing token');
    calls.push([key, data]);
    res.end(
      JSON.stringify(
        key === '/auth/alipay/challenges' && state === 'OFF'
          ? { code: 1600001003, msg: '支付宝登录暂未配置' }
          : { code: 0, data: routes[key]?.() },
      ),
    );
  });
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    await p.route('**/app-api/kong/**', async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      const headers = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'tenant-id,authorization,content-type,idempotency-key',
        'Access-Control-Allow-Methods': 'POST,GET,DELETE,OPTIONS',
      };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const response = await route.fetch({ url: base + url.pathname + url.search });
      await route.fulfill({ response, headers });
    });
    p.setDefaultTimeout(6000);
    p.on('pageerror', (e) => errors.push(e.message));
    const open = async () => {
      await p.click('.identity [data-act="hub:login"]');
      await p.waitForSelector('#login-email');
    };
    const close = () => p.click('dialog [data-act=close]');
    const logout = async () => {
      await p.click('[popovertarget=account-menu]');
      await p.click('[data-act="hub:logout"]');
      await p.click('[data-act="page:0"]');
    };
    const loggedIn = async () => {
      await p.waitForSelector('[popovertarget=account-menu]');
      assert.equal(await p.textContent('#account-menu small'), '@demo');
    };
    await open();
    assert.equal(await p.evaluate(() => document.activeElement.id), 'login-email');
    await p.getByRole('button', { name: /支付宝.*推荐/ }).waitFor();
    await p.screenshot({ path: path.join(dir, 'login-email.png') });
    await p.fill('#login-email', 'invalid');
    await p.click('#send-code');
    assert.equal(calls.length, 0);
    await p.fill('#login-email', 'me@example.test');
    await p.click('#send-code');
    await p.getByText(/验证码已发送/).waitFor();
    assert.deepEqual(calls.at(-1)[1], { email: 'me@example.test' });
    await p.fill('#login-email', 'another@example.test');
    await p.fill('#login-code', '123456');
    await p.press('#login-code', 'Enter');
    await p.getByText(/请先获取当前邮箱/).waitFor();
    assert.equal(calls.length, 1);
    await p.click('#login-switch');
    await p.waitForSelector('#login-mobile');
    await close();
    for (const [field, value] of [
      ['email', 'me@example.test'],
      ['mobile', '13800000000'],
    ]) {
      await open();
      if (field === 'mobile') await p.click('#login-switch');
      await p.fill('#login-' + field, value);
      await p.click('#send-code');
      await p.getByText(/验证码已发送/).waitFor();
      await p.fill('#login-code', '123456');
      await p.press('#login-code', 'Enter');
      await loggedIn();
      assert.deepEqual(calls.findLast(([k]) => k === '/auth/sessions')[1], {
        [field]: value,
        code: '123456',
        challengeId: 'challenge',
        deviceId: device,
      });
      await logout();
    }
    await open();
    state = 'OFF';
    await p.click('#login-alipay');
    await p.getByText('支付宝登录暂未配置').waitFor();
    await p.click('#back-otp');
    state = 'EXPIRED';
    await p.click('#login-alipay');
    await p.getByText(/二维码已过期/).waitFor();
    state = 'DENIED';
    await p.click('#refresh-qr');
    await p.getByText('已取消授权').waitFor();
    state = 'PENDING';
    await p.click('#refresh-qr');
    await p.waitForSelector('.login-qr img');
    await close();
    const before = calls.length;
    await p.waitForTimeout(1200);
    assert.equal(calls.length, before);
    await open();
    state = 'SCANNED';
    await p.click('#login-alipay');
    await p.getByText(/已扫码/).waitFor();
    assert.deepEqual(calls.at(-1)[1], { deviceId: device, challengeId: 'qr', pollToken: 'poll' });
    state = 'CONFIRMED';
    await loggedIn();
    assert.deepEqual(calls.findLast(([k]) => k === '/auth/sessions')[1], {
      deviceId: device,
      alipayTicket: 'ticket',
    });
    assert.deepEqual(errors, []);
    console.log('Email, SMS, Alipay approval, expiry, denial, cancellation and logout passed');
  } finally {
    server.close();
    await app.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
