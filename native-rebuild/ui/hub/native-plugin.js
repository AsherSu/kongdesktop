import { renderPluginFields, renderInstanceTools } from '../plugin-settings.js';

const positions = {
  topLeft: '左上角',
  topRight: '右上角',
  bottomLeft: '左下角',
  bottomRight: '右下角',
  center: '居中',
};
const label = (i) => '实例 ' + i.instance;
const identity = (i) => i.instanceId ?? i.instance;
export function instanceRequest(item, action) {
  return {
    action,
    instance: item.instance,
    revision: item.revision,
    ...(item.instanceId ? { instanceId: item.instanceId } : {}),
  };
}

// The selected UUID belongs to the package, never to the visual index of a segment.
export function pluginDetail(send) {
  const { line, group } = builtinSettings;
  let model,
    root,
    selected,
    visible = [],
    cancel = () => {};
  function clear() {
    cancel();
    root = model = selected = undefined;
    visible = [];
  }
  function mount(node) {
    cancel();
    root = node;
    if (model?.id === pick) draw();
    send({ action: 'get', id: pick });
  }
  function choose(n) {
    if (!visible[n]) return;
    selected = identity(visible[n]);
    draw();
  }
  function receive(data) {
    if (!root?.isConnected || pick !== data.id) return;
    model = data;
    const added = model.instances.find((i) => i.instance === data.selected);
    if (added) selected = identity(added);
    draw();
  }
  function draw() {
    cancel();
    if (!root?.isConnected || !model) return;
    const { id, packageVersion, instances, managed } = model;
    const active = instances.filter((i) => i.enabled !== false);
    const summary = root.closest('.component-detail').querySelector('.part-summary .actions');
    const on = managed ? active.length > 0 : nativeLocal.enabled(id);
    summary.innerHTML =
      `<span class="${on ? 'live' : 'idle'}">${on ? Math.max(1, active.length) + ' 个实例运行中' : '已关闭'}</span>` +
      power(esc(model.name) + '开关', 'power:' + id, on);
    visible = section || !active.length ? instances : active;
    const instance = visible.find((i) => identity(i) === selected) ?? visible[0];
    if (!instance) {
      root.innerHTML = group(
        '组件参数',
        line(
          managed ? '还没有运行实例' : '请先在性能监视器中启用此组件',
          on ? '' : btn('开启组件', 'power:' + id, 'mini'),
        ),
      );
      return;
    }
    selected = identity(instance);
    const segments = choices(
      visible.map((i) => esc(i.name || label(i))),
      visible.indexOf(instance),
      'slot',
    );
    const current = model.single
      ? ''
      : line(active.length ? '<b>当前实例</b>' : '<b>已保留实例</b>', segments);
    const add = () => send({ action: 'add', id, packageVersion });
    let preview, timer;
    cancel = () => {
      clearTimeout(timer);
      if (preview) send({ ...preview, action: 'cancel' });
      preview = null;
    };
    function submit(action, patch = {}) {
      const request = { id, packageVersion, ...instanceRequest(instance, action), ...patch };
      if (action === 'preview') {
        if (instance.enabled === false) return;
        preview = request;
        timer ??= setTimeout(() => {
          timer = null;
          send(preview);
        }, 40);
      } else {
        clearTimeout(timer);
        timer = preview = null;
        send(request);
      }
    }
    if (section) {
      const status = instance.failed
        ? '运行异常'
        : instance.overflow
          ? '位置已满'
          : instance.enabled === false
            ? '已暂停'
            : instance.visible === false
              ? '已隐藏'
              : '运行中';
      const diagnostics =
        line('当前状态', status) +
        line('组件编号', esc(id)) +
        (instance.render?.actualPath ? line('渲染方式', esc(instance.render.actualPath)) : '') +
        (instance.subscriptions != null ? line('数据订阅', String(instance.subscriptions)) : '');
      root.innerHTML =
        group('运行诊断', current + diagnostics) +
        (managed
          ? group(
              '实例管理',
              '<div class="plugin-options"><div class="po-instance-top"></div></div>',
            )
          : '');
      if (managed) {
        const panel = root.querySelector('.plugin-options'),
          top = panel.firstElementChild;
        renderInstanceTools({
          model,
          instance,
          panel,
          top,
          submit,
          cancel,
          add,
          warning: toast,
          restore: draw,
        });
      }
      return;
    }
    const layout = instance.layout;
    const editable = instance.enabled !== false || !!layout;
    const fields = editable && instance.values && model.schema?.groups?.length;
    const position = layout
      ? `<select aria-label="桌面位置" data-layout="position">${layout.position === 'custom' ? '<option value="custom" disabled selected>自定义</option>' : ''}${Object.entries(
          positions,
        )
          .map(
            ([k, v]) =>
              `<option value="${k}" ${k === layout.position ? 'selected' : ''}>${v}</option>`,
          )
          .join('')}</select>`
      : '';
    const general = !layout
      ? ''
      : line('桌面位置', position) +
        line(
          '不透明度',
          `<div class="actions"><input aria-label="不透明度" data-layout="opacity" type="range" min="30" max="100" value="${layout.opacity}"><output>${layout.opacity}%</output></div>`,
        ) +
        line(
          '锁定位置',
          `<button class="power" data-layout="locked" role="switch" aria-label="锁定位置" aria-checked="${layout.locked}"></button>`,
        );
    const hint = !editable
      ? line('实例已暂停，开启后可编辑参数', btn('开启实例', 'resumeInstance', 'mini'))
      : !fields && !layout
        ? line(instance.failed ? '实例运行异常，请查看运行诊断' : '此组件没有可配置的参数', '')
        : '';
    const note = !active.length
      ? '已关闭，修改将在开启后生效'
      : model.single
        ? '参数自动保存'
        : '只修改' + label(instance) + '，自动保存';
    const footer =
      editable && (fields || layout)
        ? row('<small>' + note + '</small>' + btn('重置参数', 'reset', 'plain', 'undo'), 'sep')
        : '';
    const focus = root.contains(document.activeElement)
      ? document.activeElement.dataset.focusKey
      : null;
    root.innerHTML = `<div class="props component-options">${current}${fields ? '<div class="plugin-options"></div>' : ''}${general}${hint}${footer}</div>`;
    if (fields)
      renderPluginFields(root.querySelector('.plugin-options'), model, instance, submit, cancel);
    if (focus)
      Array.from(root.querySelectorAll('[data-focus-key]'))
        .find((el) => el.dataset.focusKey === focus)
        ?.focus({ preventScroll: true });
    for (const control of root.querySelectorAll('[data-layout]')) {
      const key = control.dataset.layout;
      const save = (value) => submit('layout', { key, value });
      if (key === 'locked') control.onclick = () => save(!layout.locked);
      else {
        if (key === 'opacity')
          control.oninput = () => {
            control.nextElementSibling.textContent = control.value + '%';
          };
        control.onchange = () => save(key === 'opacity' ? control.valueAsNumber : control.value);
      }
    }
    root.querySelector('[data-act="reset"]')?.addEventListener('click', () => {
      if (fields) submit('reset');
      if (layout) submit('layout', { key: 'reset', value: true });
    });
    root
      .querySelector('[data-act="resumeInstance"]')
      ?.addEventListener('click', () => submit('enable'));
  }
  return {
    mount,
    clear,
    receive,
    choose,
    unmount: () => {
      cancel();
      root = undefined;
    },
  };
}
