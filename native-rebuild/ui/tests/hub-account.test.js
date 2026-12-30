import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const accountUrl = new URL('../hub/v2/account.js', import.meta.url);
const regions = await import('../hub/shared/regions.js');
const source = (await readFile(accountUrl, 'utf8')).replace(
  "await import('../shared/regions.js')",
  'await Promise.resolve(regions)',
);

async function createAccount() {
  const account = vm.runInNewContext(
    source + '\ncreateHubAccount({},()=>{},()=>{},()=>"<span>头像</span>")',
    {
      esc: String,
      icon: () => '',
      row: (html) => html,
      regions,
    },
  );
  await account.edit({ userId: 'user', nickname: '测试用户', handle: 'tester' }, () => {});
  return account;
}

test('profile editor defaults an unset country to China and keeps it read-only', async () => {
  const html = (await createAccount()).content({
    userId: 'user',
    nickname: '测试用户',
    handle: 'tester',
  });
  assert.match(html, /<select id="profile-country" disabled><option value="CN">中国<\/option>/);
  assert.doesNotMatch(html, /<dialog\b|modal\(/);
});

test('profile editor preserves the saved country when one is set', async () => {
  const html = (await createAccount()).content({
    userId: 'user',
    nickname: '测试用户',
    handle: 'tester',
    countryCode: 'US',
  });
  assert.match(html, /<select id="profile-country" disabled><option value="US">/);
});

test('Kong number editing is enabled only when the server supports it', async () => {
  const account = await createAccount();
  const me = { userId: 'user', nickname: '测试用户', handle: 'tester' };
  assert.match(account.content(me), /id="profile-handle"[^>]*disabled/);
  assert.match(account.content(me), /当前服务暂不支持修改 Kong 号/);
  assert.doesNotMatch(
    account.content({ ...me, handleEditable: true }),
    /id="profile-handle"[^>]*disabled/,
  );
});

test('profile editor displays the actual Alipay binding status without offering unsupported binding', async () => {
  const account = await createAccount();
  for (const [status, label] of [
    [true, '已绑定'],
    [false, '未绑定'],
    [undefined, '状态暂不可用'],
  ]) {
    const html = account.content({
      userId: 'user',
      nickname: '测试用户',
      handle: 'tester',
      alipayBound: status,
    });
    assert.ok(
      html.includes(
        `<div class="contact-row"><span>支付宝</span><span class="contact-value">${label}</span><span class="contact-action"></span></div>`,
      ),
    );
    assert.doesNotMatch(html, /data-contact="ALIPAY"/);
  }
});

test('bound phone and email show server-masked values with change actions', async () => {
  const html = (await createAccount()).content({
    nickname: '测试用户',
    handle: 'tester',
    maskedPhone: '138****1234',
    maskedEmail: 'a***@example.test',
  });
  assert.match(
    html,
    /<span class="contact-value">138\*\*\*\*1234<\/span>[\s\S]*?data-contact="PHONE">更改/,
  );
  assert.match(
    html,
    /<span class="contact-value">a\*\*\*@example\.test<\/span>[\s\S]*?data-contact="EMAIL">更改/,
  );
});
