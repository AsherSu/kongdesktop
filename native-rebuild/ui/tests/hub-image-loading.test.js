import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(
  new URL('../../../docs/design/desktop-hub/image-loading.js', import.meta.url),
  'utf8',
);

function harness(initial = []) {
  const listeners = {};
  let mutation;
  const root = {
    body: {},
    addEventListener: (type, fn) => {
      listeners[type] = fn;
    },
    querySelectorAll: () => initial,
  };
  class MutationObserver {
    constructor(callback) {
      mutation = callback;
    }
    observe() {}
  }
  vm.runInNewContext(source + '\ninstallHubImageLoading(root)', { root, MutationObserver });
  const parent = () => {
    const classes = new Set();
    return {
      classes,
      classList: { add: (name) => classes.add(name), remove: (name) => classes.delete(name) },
    };
  };
  const image = (holder, { complete = false, selected = true } = {}) => ({
    nodeType: 1,
    isConnected: true,
    parentElement: holder,
    complete,
    matches: (selector) => selector === 'img' || selected,
    querySelectorAll: () => [],
  });
  const add = (...nodes) => mutation([{ type: 'childList', addedNodes: nodes, removedNodes: [] }]);
  const remove = (...nodes) =>
    mutation([{ type: 'childList', addedNodes: [], removedNodes: nodes }]);
  const change = (node) => mutation([{ type: 'attributes', target: node }]);
  return {
    parent,
    image,
    add,
    remove,
    change,
    event: (type, target) => listeners[type]({ target }),
  };
}

test('slow images display a placeholder until load or error', () => {
  const h = harness(),
    parent = h.parent(),
    image = h.image(parent);
  h.add(image);
  assert.equal(parent.classes.has('hub-image-pending'), true);
  h.event('load', image);
  assert.equal(parent.classes.has('hub-image-pending'), false);
  image.complete = false;
  h.change(image);
  assert.equal(parent.classes.has('hub-image-pending'), true);
  h.event('error', image);
  assert.equal(parent.classes.has('hub-image-pending'), false);
});

test('cached and unrelated images never show a placeholder', () => {
  const h = harness(),
    cached = h.parent(),
    unrelated = h.parent();
  h.add(h.image(cached, { complete: true }), h.image(unrelated, { selected: false }));
  assert.equal(cached.classes.size, 0);
  assert.equal(unrelated.classes.size, 0);
});

test('removing or replacing a pending image does not leave a stale placeholder', () => {
  const h = harness(),
    parent = h.parent(),
    old = h.image(parent),
    next = h.image(parent);
  h.add(old, next);
  h.remove(old);
  assert.equal(parent.classes.has('hub-image-pending'), true);
  h.remove(next);
  assert.equal(parent.classes.has('hub-image-pending'), false);
});
