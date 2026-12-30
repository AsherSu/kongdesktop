import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../hub/v2/sdk.js', import.meta.url), 'utf8');
const markdownSource = await readFile(
  new URL('../vendor/markdown-it/markdown-it.umd.min.js', import.meta.url),
  'utf8',
);

function harness(guide) {
  const listeners = [];
  const scroll = {
    dataset: {},
    scrollTop: 0,
    addEventListener: (type, fn) => listeners.push([type, fn]),
    scrollTo({ top }) {
      this.scrollTop = top;
      listeners.forEach(([, fn]) => fn());
    },
  };
  const top = { hidden: true },
    article = { innerHTML: '' };
  const nodes = {
    '#sdk-tutorial-scroll': scroll,
    '.sdk-tutorial-top': top,
    '#sdk-markdown-content': article,
  };
  const context = {
    window: {},
    paths: {},
    main: { addEventListener() {} },
    $: (selector) => nodes[selector],
    esc: (value) =>
      String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
    row: (html) => html,
    icon: () => '',
  };
  vm.createContext(context);
  vm.runInContext(markdownSource, context);
  context.window.markdownit = context.markdownit;
  const create = vm.runInContext(source + '\ncreateHubSdk', context);
  const sdk = create({
    api: { get: async () => ({ markdown: guide }) },
    action: () => '',
    group: () => '',
    me: () => null,
  });
  return { sdk, scroll, top, article, listeners };
}

test('tutorial renders Markdown safely with tables, images and code blocks', async () => {
  const h = harness(
    '# 教程\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n![预览](https://example.com/image.png)\n\n```tsx\n<text>示例</text>\n```\n\n<script>alert(1)</script>',
  );
  assert.match(h.sdk.content(), /id="sdk-tutorial-scroll"[^>]*tabindex="0"/);
  h.sdk.mount();
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(h.article.innerHTML, /<table>/);
  assert.match(h.article.innerHTML, /<img src="https:\/\/example\.com\/image\.png" alt="预览">/);
  assert.match(h.article.innerHTML, /<pre><code class="language-tsx">&lt;text&gt;/);
  assert.doesNotMatch(h.article.innerHTML, /<script>/);
});

test('tutorial back-to-top tracks its own scroll position without duplicate listeners', () => {
  const h = harness('guide');
  h.sdk.mount();
  h.sdk.mount();
  assert.equal(h.listeners.length, 1);
  h.scroll.scrollTop = 1;
  h.listeners[0][1]();
  assert.equal(h.top.hidden, false);
  h.sdk.handle('sdkTutorialTop');
  assert.equal(h.scroll.scrollTop, 0);
  assert.equal(h.top.hidden, true);
});
