import { templateComponentName, templateParameters } from '../template-details.js';
import { defaultTemplateCover } from '../cover-image.js';
import { artwork, firstScreen, isActive, previewImage, wallpaperFor } from '../editor/preview.js';
import { geometry, ownerScreen } from '../editor/parameters.js';

const skin = (p) => ['dock.theme@1', 'island.theme@1'].includes(p.slot);
const nativeId = (kind) => (kind === 'today' ? 'todayTodo' : kind);
function desktopPreview(item, library) {
  const d = item.details;
  const screen = d && firstScreen(d);
  const paper = d && wallpaperFor(d, screen);
  const image = item.cover || previewImage(paper, { library, catalog: [] }) || defaultTemplateCover;
  const pieces =
    item.cover || !screen
      ? ''
      : d.components
          .filter((c) => isActive(c) && c.kind !== 'icons' && ownerScreen(c, d) === screen)
          .map((c, i) => {
            const box = geometry(
              Number.isFinite(c.x) && Number.isFinite(c.y) ? c : { ...c, placed: false },
              screen,
              i,
            );
            const left = ((box.x - screen.x) * 100) / screen.w,
              top = ((box.y - screen.y) * 100) / screen.h;
            return `<span class="layout-node" style="left:${left}%;top:${top}%;width:${(box.w * 100) / screen.w}%;height:${(box.h * 100) / screen.h}%">${artwork(c)}</span>`;
          })
          .join('');
  return `<div class="native-image layout-preview"><img alt="桌面预览" src="${esc(image)}">${pieces}</div>`;
}
export function templateGroups(details) {
  const groups = new Map();
  function append(key, group, instance) {
    if (!groups.has(key)) groups.set(key, { ...group, instances: [] });
    groups.get(key).instances.push(instance);
  }
  for (const p of details?.plugins || []) {
    if (!skin(p))
      append(
        'plugin:' + p.pluginId,
        { id: p.pluginId, name: p.packageName || p.name || p.pluginId, plugin: true },
        p,
      );
  }
  for (const c of details?.components || []) {
    if (isActive(c))
      append(c.kind, { id: nativeId(c.kind), name: templateComponentName(c.kind) }, c);
  }
  return [...groups.values()];
}

export function inspectResources(details, library, packages) {
  const resources = new Map(),
    themes = new Map();
  for (const w of details?.wallpapers || []) {
    const ready = w.source === 'local' || library.some((v) => v.id === w.id && !v.missing);
    resources.set('wall:' + w.id, {
      type: '壁纸',
      name: w.title || w.id,
      ready,
      info:
        (w.kind === 'image' ? '静态壁纸' : '动态壁纸') +
        (w.source === 'local' ? ' · 模板内含' : ''),
    });
  }
  for (const p of details?.plugins || []) {
    const installed = packages.find((v) => v.id === p.pluginId);
    const name = p.packageName || installed?.name || p.pluginId;
    const host = skin(p) ? p.slot.split('.')[0] : '';
    if (host) themes.set(host, name);
    const key = 'package:' + p.pluginId;
    const count = (resources.get(key)?.count || 0) + 1;
    resources.set(key, {
      name,
      count,
      type: host ? '皮肤' : '组件',
      ready: !!installed,
      info:
        (host ? (host === 'dock' ? 'Dock' : '灵动岛') + ' 皮肤' : count + ' 个实例') +
        (installed?.version ? ' · v' + installed.version : ''),
    });
  }
  return { assets: [...resources.values()], themes };
}

function resource(r) {
  return `<div class="resource"><div class="rtype">${icon({ 壁纸: 'desk', 组件: 'box', 皮肤: 'skin' }[r.type])}${r.type}</div>
    <div><b>${esc(r.name)}</b><small>${esc(r.info)}</small></div>
    <div class="rstatus ${r.ready ? 'good' : 'warn'}">${r.ready ? '已就绪' : '本地缺少'}</div></div>`;
}

function permissions(g, packages) {
  const { catalog, builtins } = permissionLabels();
  if (!g.plugin) return builtins[g.id]?.[0] || '无需额外权限';
  if (!packages.some((p) => p.id === g.id)) return '未安装，无法读取权限';
  return (
    nativeLocal
      .keys(g.id)
      .map(
        (k) =>
          (catalog.get(k)?.[0] || k) + ' · ' + (nativeLocal.granted(g.id, k) ? '已授权' : '未授权'),
      )
      .join('、') || '无需额外权限'
  );
}

function spec(g, i, slot, themes, packages) {
  const c = g.instances[slot],
    n = g.instances.length;
  const rows = templateParameters(c);
  if (g.plugin) {
    if (c.name) rows.unshift(['实例名称', c.name]);
    if (c.slot) rows.push(['挂载位置', c.slot + ' · ' + c.order]);
  } else if (['dock', 'island'].includes(g.id))
    rows.unshift(['皮肤', themes.get(g.id) || '系统默认']);
  const preview =
    !g.plugin && isSystemComponent(g.id)
      ? sample(g.id)
      : '<span class="cover package-icon">' + icon('box') + '</span>';
  const slots =
    n > 1
      ? row(
          '<span>当前实例</span><div class="switch">' +
            g.instances
              .map(
                (_, j) =>
                  `<button data-act="nativeSlot:${i}:${j}" class="${slot === j ? 'active' : ''}" aria-pressed="${slot === j}">实例 ${j + 1}</button>`,
              )
              .join('') +
            '</div>',
        )
      : '';
  const heading = `<div class="row"><h4 title="${esc(g.name)}">${esc(g.name)}</h4>${tag(n + ' 个实例')}</div><small>${g.plugin ? '功能组件' : '系统内置'}</small>`;
  return `<article class="spec-card" data-spec="${i}">${row(heading)}${preview}
    <div class="props" tabindex="0" aria-label="${esc(g.name)}参数">${slots}${rows.map(([k, v]) => specValue(esc(k), esc(v))).join('')}</div>
    ${row('<span class="tag permission-tag">' + icon('shield') + esc(permissions(g, packages)) + '</span>', 'spec-footer')}</article>`;
}

export function openLocalTemplate(item, library, packages) {
  const groups = templateGroups(item.details);
  const { assets, themes } = inspectResources(item.details, library, packages);
  const missing = assets.filter((r) => !r.ready).length;
  const built = groups.filter((g) => !g.plugin);
  const defaults = built.filter((g) => ['dock', 'island'].includes(g.id) && !themes.has(g.id));
  const extra = [
    built.length
      ? '系统内置　' +
        built
          .map((g) => esc(g.name) + (g.instances.length > 1 ? ' × ' + g.instances.length : ''))
          .join('、')
      : '',
    defaults.length ? '默认皮肤　' + defaults.map((g) => esc(g.name)).join('、') : '',
  ]
    .filter(Boolean)
    .join('<br>');
  const left = `<div class="stack">${row('<h2>' + esc(item.name) + '</h2><small>本地模板</small>')}
    ${desktopPreview(item, library)}
    <small>应用前自动备份原有桌面，应用后重新加载客户端。${item.todos ? '此模板会替换本地待办。' : '保留文件和快捷方式。'}</small></div>`;
  const [head, desc] = !item.details
    ? ['暂无资源信息', '此模板未提供配置清单，应用时由客户端校验。']
    : missing
      ? ['缺少 ' + missing + ' 项', '请先补齐缺少的资源，再重新打开模板检查。']
      : ['资源齐全', '可直接应用，无需重复下载。'];
  const slots = new Map();
  const drawCard = (g, i) => spec(g, i, slots.get(i) || 0, themes, packages);
  const lists = {
    nativeAssets: () =>
      paged(
        'nativeAssets',
        assets,
        (rows) => rows.map(resource).join('') || '<small>无需外部资源</small>',
      ),
    nativeSpecs: () =>
      paged(
        'nativeSpecs',
        groups,
        (rows, start) =>
          '<div class="spec-grid">' +
          (rows.map((g, j) => drawCard(g, start + j)).join('') || '<small>暂无组件配置</small>') +
          '</div>',
      ),
  };
  for (const k of Object.keys(lists)) listPages.delete(k);
  const right = `<div class="stack check-assets">${row('<h3>模板资源</h3><small>' + (item.details ? '已检查本机' : '未检查') + '</small>')}
    <div role="status" class="plan-note ${missing || !item.details ? 'attention' : ''}"><b>${head}</b><p>${desc}</p></div>
    <div class="resources">${lists.nativeAssets()}</div>${extra ? '<small>' + extra + '</small>' : ''}</div>`;
  const body = `<div class="split asset-view">${left}${right}</div><section class="component-specs" aria-label="组件参数与权限">
    ${row('<h3>组件参数与权限</h3><small>' + groups.length + ' 个组件</small>')}${lists.nativeSpecs()}</section>`;
  modal(
    '桌面模板详情',
    body,
    btn('取消', 'close') +
      (missing
        ? '<button class="primary" disabled>暂时无法应用</button>'
        : btn('应用模板', 'applyTemplate:' + item.id, 'primary', 'check')),
    true,
  );
  return (key, id, value) => {
    const n = Number(value);
    if (key === 'nativeSlot') {
      const i = Number(id),
        g = groups[i];
      if (!g?.instances[n]) return true;
      slots.set(i, n);
      dlg.querySelector('[data-spec="' + i + '"]').outerHTML = drawCard(g, i);
      dlg
        .querySelector('[data-act="nativeSlot:' + i + ':' + n + '"]')
        .focus({ preventScroll: true });
      return true;
    }
    if (key !== 'turn' || !Object.hasOwn(lists, id)) return false;
    const selector = '[data-list="' + id + '"]';
    const old = listPages.get(id);
    listPages.set(id, n);
    dlg.querySelector(selector).outerHTML = lists[id]();
    const node = dlg.querySelector(selector);
    enterView(node.querySelector('.page-content'), n - old);
    node.scrollIntoView({ block: 'nearest' });
    node.querySelector('[aria-current]')?.focus({ preventScroll: true });
    return true;
  };
}
