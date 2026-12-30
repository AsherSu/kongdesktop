import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../hub/v2/studio.js', import.meta.url), 'utf8');

function harness(result = true) {
  const calls = [],
    modals = [],
    toasts = [],
    pages = new Map([['studio', 3]]);
  let reloads = 0,
    closes = 0;
  const context = {
    page: 3,
    listPages: pages,
    main: { addEventListener() {} },
    document: { querySelector: () => null },
    window: { showHubToast: (message) => toasts.push(message) },
    localStorage: { getItem: () => null, setItem() {} },
    row: (html) => html,
    act: (html) => html,
    searchTabs: (html) => html,
    search: () => '',
    btn: (label, key) => `<button data-act="${key}">${label}</button>`,
    esc: (value) => String(value).replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
    modal: (...args) => modals.push(args),
    closeDialog: () => closes++,
  };
  const create = vm.runInNewContext(source + '\ncreateHubStudio', context);
  const studio = create({
    api: {
      del: async (path) => {
        calls.push(path);
        if (result instanceof Error) throw result;
        return result;
      },
    },
    action: (label, key) => `<button data-act="${key}">${label}</button>`,
    countedTabs: () => '',
    kindNames: { TEMPLATE: '模板' },
    picture: () => '',
    reload: () => reloads++,
    remote: (_key, data, render) => render(data.list),
    perform: () => {},
    safeUrl: (value) => value,
  });
  const item = (state, workId) => ({
    workId,
    versionId: 'v-' + workId,
    kind: 'TEMPLATE',
    versionNo: 1,
    title: '<作品>',
    state,
    visibility: 'PUBLIC',
  });
  const display = (items) => studio.content({ counts: {}, items: { list: items } }, 0, '');
  return {
    studio,
    item,
    display,
    calls,
    modals,
    toasts,
    pages,
    get reloads() {
      return reloads;
    },
    get closes() {
      return closes;
    },
  };
}

test('every work state offers an escaped whole-work deletion confirmation', async () => {
  const h = harness();
  const items = ['DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'REVOKED', 'DISCARDED'].map(
    (state, i) => h.item(state, 'work-' + i),
  );
  const html = h.display(items);
  for (const item of items) assert.match(html, new RegExp(`data-act="deleteWork:${item.workId}"`));
  await h.studio.handle('deleteWork', 'work-0');
  assert.match(h.modals[0][1], /&lt;作品&gt;.*所有版本.*下架.*审核记录/);
  assert.match(h.modals[0][2], /removeWork:work-0/);
  assert.equal(h.calls.length, 0);
});

test('successful work deletion refreshes the list and resets pagination', async () => {
  const h = harness();
  h.display([h.item('APPROVED', 'work-1')]);
  await h.studio.handle('removeWork', 'work-1');
  assert.deepEqual(h.calls, ['/studio/works/work-1']);
  assert.equal(h.pages.has('studio'), false);
  assert.equal(h.reloads, 1);
  assert.equal(h.closes, 1);
  assert.deepEqual(h.toasts, ['作品已删除']);
});

test('failed or stale work deletion does not report success or refresh', async () => {
  const h = harness(Error('network error'));
  h.display([h.item('DRAFT', 'work-1')]);
  await assert.rejects(h.studio.handle('removeWork', 'work-1'), /network error/);
  await assert.rejects(h.studio.handle('removeWork', 'missing'), /列表已变化/);
  assert.equal(h.reloads, 0);
  assert.equal(h.closes, 0);
  assert.equal(h.toasts.length, 0);
  const rejected = harness(false);
  rejected.display([rejected.item('DRAFT', 'work-2')]);
  await assert.rejects(rejected.studio.handle('removeWork', 'work-2'), /删除未完成/);
  assert.equal(rejected.reloads, 0);
});

test('saving and submitting keep button labels and expose a separate pending status', async () => {
  for (const action of ['stash', 'submit']) {
    let resolveSave,
      rejectSave,
      resolveSubmit,
      putCalls = 0,
      postCalls = 0;
    const savePromise = new Promise((resolve, reject) => {
      resolveSave = resolve;
      rejectSave = reject;
    });
    const submitPromise = new Promise((resolve) => {
      resolveSubmit = resolve;
    });
    const root = { inert: false, querySelector: () => null };
    const status = { textContent: '' },
      error = { textContent: '' },
      rights = { checked: true };
    const nodes = {
      '.publish-page': root,
      '#publish-status': status,
      '#publish-error': error,
      '#rights': rights,
    };
    const context = {
      page: 3,
      query: '',
      listPages: new Map(),
      main: { addEventListener() {} },
      document: { querySelector: () => null },
      window: { scrollTo() {}, showHubToast() {} },
      localStorage: { getItem: () => null, setItem() {} },
      workDescription: { editor: () => '', prune() {} },
      row: (html) => html,
      act: (html) => html,
      icon: () => '',
      esc: String,
      closeDialog() {},
      $: (selector) => nodes[selector],
      setTimeout,
      URL,
    };
    const api = {
      get: async () => ({
        versionId: 'v',
        revision: 1,
        versionNo: 1,
        state: 'DRAFT',
        kind: 'WALLPAPER',
        title: '作品',
        bodyMd: '介绍',
        coverId: 'cover',
        artifactId: 'artifact',
      }),
      put: () => {
        putCalls++;
        return savePromise;
      },
      post: () => {
        postCalls++;
        return submitPromise;
      },
    };
    const create = vm.runInNewContext(source + '\ncreateHubStudio', context);
    const studio = create({
      api,
      action: (label, key) => `<button data-act="hub:${key}">${label}</button>`,
      countedTabs: () => '',
      kindNames: { WALLPAPER: '桌面壁纸' },
      picture: () => '',
      reload() {},
      remote: () => '',
      perform() {},
      safeUrl: (value) => value || '',
    });
    await studio.handle('draft', 'v');
    const markup = studio.editor();
    assert.match(markup, /<button data-act="hub:stash">保存草稿<\/button>/);
    assert.match(markup, /<button data-act="hub:submit">提交审核<\/button>/);
    assert.match(
      markup,
      /<\/section><div id="publish-status" role="status" aria-live="polite"><\/div>/,
    );
    const pending = studio.handle(action);
    assert.equal(root.inert, true);
    assert.equal(status.textContent, action === 'submit' ? '正在保存并提交审核…' : '正在保存草稿…');
    await studio.handle(action);
    assert.equal(putCalls, 1);
    if (action === 'stash') {
      rejectSave(Error('网络失败'));
      await assert.rejects(pending, /网络失败/);
    } else {
      resolveSave({ versionId: 'v', revision: 2 });
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(postCalls, 1);
      assert.equal(status.textContent, '正在保存并提交审核…');
      resolveSubmit({});
      await pending;
    }
    assert.equal(root.inert, false);
    assert.equal(status.textContent, '');
  }
});
