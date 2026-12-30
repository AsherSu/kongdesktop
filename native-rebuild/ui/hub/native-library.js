import { openLocalTemplate, templateGroups } from './native-template.js';
import { defaultTemplateCover, readCover } from '../cover-image.js';
import { wallpaperLocalThumbnailUrl, wallpaperError } from '../wallpapers.js';

export function createLibrary(bridge, packages, refresh) {
  let templates = { items: [] },
    wall = { library: [], displays: [], revision: -1 },
    preview,
    templateAction;
  let paperFilter = 0;
  const active = (id) => wall.displays.some((d) => d.wallpaperId === id && d.state !== 'stopped');
  const filtered = () =>
    wall.library.filter((w) => {
      const kind = w.kind === 'image' ? 1 : 2;
      return (
        (!paperFilter || paperFilter === kind) &&
        matchesText(query, w.title, w.kind === 'image' ? '静态壁纸' : '动态壁纸')
      );
    });
  const cancel = () => btn('取消', 'close');
  const send = (ok) => {
    if (ok) closeDialog();
    else toast('操作失败，请检查本地资源');
  };
  function tile(item, paper) {
    const id = item.id || item.workId,
      name = esc(item.title || item.name),
      kind = paper ? '壁纸' : '模板';
    const url = paper ? wallpaperLocalThumbnailUrl(item) : item.cover || defaultTemplateCover;
    const state = paper
      ? item.missing
        ? tag('资源缺失')
        : active(id)
          ? tag('当前壁纸', 'check')
          : btn('设为壁纸', 'applyPaper:' + id, 'mini')
      : !item.workId && templates.activeId === id
        ? tag('正在使用', 'check')
        : '';
    const action = (paper ? 'previewWall:' : item.workId ? 'hub:openLayout:' : 'load:') + id;
    const remove =
      (paper ? 'deletePaper:' : item.workId ? 'hub:deleteLayout:' : 'deleteTemplate:') + id;
    const sub = paper
      ? ''
      : `<small>${item.workId ? '云端布局文件' : item.details ? templateGroups(item.details).length + ' 个组件' : '本地模板'}</small>`;
    return `<article class="tile${item.workId ? ' hub-saved-layout' : ''}"><div class="native-image">${url ? `<img alt="" src="${esc(url)}">` : icon('desk')}</div>
      <div class="body">${row(`<h3>${btn(name, action)}</h3>` + act(state + btn('', remove, 'delete-local', 'trash').replace('aria-label="查看"', `aria-label="删除${kind}${name}"`)))}${sub}</div></article>`;
  }
  function results(paper) {
    const list = paper
      ? filtered()
      : templates.items
          .concat(hub.savedLayouts())
          .filter((t) => matchesText(query, t.name, t.id || t.workId));
    const layout = paper ? null : hub.layoutStatus?.();
    const pending = layout && ['restoring', 'loading'].includes(layout.state);
    const status = !layout
      ? ''
      : layout.state === 'error'
        ? `<div class="hub-layout-status" role="status">账号布局读取失败，请重试。${btn('重试', 'hub:retryLayouts', 'mini')}</div>`
        : pending
          ? `<div class="hub-layout-status" role="status">${layout.state === 'restoring' ? '正在恢复账号…' : '正在准备账号布局…'}${
              layout.visible
                ? '<div class="hub-layout-placeholders" aria-hidden="true"><span></span><span></span></div>'
                : ''
            }</div>`
          : '';
    const key = paper ? 'papers' : 'saved';
    const toolbar = paper
      ? row(
          choices(['全部', '静态壁纸', '动态壁纸'], paperFilter, 'paperFilter', 'switch') +
            (wall.libraryLoadStatus === 'failed' ? btn('重新读取', 'retryPaper', 'mini') : ''),
          'toolbar',
        )
      : templates.undo
        ? row(btn('撤销上次应用', 'undoTemplate', 'mini'), 'toolbar toolbar-end')
        : '';
    return (
      `<div class="stock-list">${toolbar}<section class="inventory">` +
      paged(
        key,
        list,
        (items) =>
          `<div class="grid ${key}">${
            items.map((item) => tile(item, paper)).join('') ||
            '<div class="blank">' +
              (query.trim() ? '没有匹配的内容' : paper ? '暂无本地壁纸' : '暂无本地模板') +
              '</div>'
          }</div>`,
      ) +
      status +
      `</section></div>`
    );
  }
  function load(item) {
    templateAction = openLocalTemplate(item, wall.library, packages());
  }
  dlg.addEventListener('close', () => {
    templateAction = null;
  });
  function save() {
    modal(
      '保存为本地模板',
      `<label>模板名称<input id="title" autofocus maxlength="60" value="我的桌面 ${templates.items.length + 1}"></label>
      <label>封面（选填）<input id="native-cover" type="file" accept="image/jpeg,image/png,image/webp"></label>
      <label><input id="native-todos" type="checkbox"> 包含待办事项</label>
      <small>保存本机的壁纸、组件与布局，不上传账号。</small><div class="error" id="err" role="alert"></div>`,
      cancel() + btn('保存到本地', 'store', 'primary'),
    );
  }
  async function store() {
    const name = $('#title').value.trim(),
      error = $('#err'),
      file = $('#native-cover').files[0],
      todos = $('#native-todos').checked;
    if (!name) {
      error.textContent = '请填写模板名称';
      return;
    }
    const submit = dlg.querySelector('[data-act="store"]');
    submit.disabled = true;
    try {
      const cover = file ? await readCover(file) : null;
      if (!dlg.open || !submit.isConnected) return;
      send(bridge.desktopTemplates('save', { name, todos, ...(cover ? { cover } : {}) }));
    } catch {
      error.textContent = '封面无法读取，请重新选择图片。';
    } finally {
      submit.disabled = false;
    }
  }
  function end() {
    if (!preview) return;
    preview = null;
    const video = dlg.querySelector('.native-preview');
    if (video?.tagName === 'VIDEO') {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
    bridge.wallpaper('endPreview');
  }
  dlg.addEventListener('close', end);
  function open(item) {
    end();
    const list = filtered(),
      i = list.findIndex((w) => w.id === item.id);
    const nav =
      list.length < 2
        ? ''
        : btn(
            '上一张',
            'previewWall:' + list[(i + list.length - 1) % list.length].id,
            'plain',
            'back',
          ) + btn('下一张', 'previewWall:' + list[(i + 1) % list.length].id, 'plain', 'go');
    modal(
      esc(item.title),
      '<div id="native-media">' +
        (item.missing ? '文件缺失，请重新导入' : '正在读取壁纸…') +
        '</div>',
      nav + (item.missing ? '' : btn('设为壁纸', 'applyPaper:' + item.id, 'primary')),
      true,
    );
    if (item.missing) return;
    preview = { id: item.id, revision: wall.revision };
    bridge.wallpaper('preview', { id: item.id });
  }
  document.addEventListener('keydown', (event) => {
    if (
      !preview ||
      !dlg.open ||
      event.target.tagName === 'VIDEO' ||
      !['ArrowLeft', 'ArrowRight'].includes(event.key)
    )
      return;
    const list = filtered(),
      i = list.findIndex((w) => w.id === preview.id);
    if (i >= 0 && list.length > 1) {
      event.preventDefault();
      open(list[(i + list.length + (event.key === 'ArrowLeft' ? -1 : 1)) % list.length]);
    }
  });
  function media() {
    const holder = $('#native-media');
    if (!holder || !preview || wall.revision <= preview.revision) return;
    const item = wall.library.find((w) => w.id === preview.id);
    if (!item || wall.error || item.missing) {
      holder.textContent = wall.error ? wallpaperError(wall.error) : '壁纸不可用';
      end();
      return;
    }
    if (!item.url || preview.url === item.url) return;
    const el = document.createElement(item.kind === 'video' ? 'video' : 'img');
    el.className = 'native-preview';
    if (item.kind === 'video') el.autoplay = el.controls = el.muted = el.loop = true;
    el.onerror = () => {
      if (el.isConnected) holder.textContent = '预览加载失败，请检查原始文件。';
    };
    el.src = preview.url = item.url;
    holder.replaceChildren(el);
  }
  const actions = {
    save,
    store,
    retryPaper: () => bridge.wallpaper('reloadLocal'),
    addWallpaper: () => bridge.wallpaper('import'),
    undoTemplate: () => send(bridge.desktopTemplates('undo')),
    load,
    previewWall: open,
    applyTemplate: ({ id }) => send(bridge.desktopTemplates('apply', { id })),
    applyPaper: ({ id }) => {
      end();
      if (wall.displays.length <= 1) return send(bridge.wallpaper('applyAll', { id }));
      modal(
        '选择显示器',
        wall.displays.map((d) => btn(esc(d.name), 'screenPaper:' + id + ':' + d.id)).join(''),
        cancel() + btn('全部显示器', 'screenPaper:' + id, 'primary'),
      );
    },
    screenPaper: ({ id }, display) =>
      send(
        display ? bridge.wallpaper('apply', { id, display }) : bridge.wallpaper('applyAll', { id }),
      ),
    deletePaper: (item) => confirm(item, true),
    deleteTemplate: (item) => confirm(item, false),
    removePaper: ({ id }) => send(bridge.wallpaper('remove', { id })),
    removeTemplate: ({ id }) => send(bridge.desktopTemplates('delete', { id })),
  };
  function confirm(item, paper) {
    modal(
      '删除本地' + (paper ? '壁纸' : '模板'),
      '确定从本地删除「' + esc(item.title || item.name) + '」吗？',
      cancel() +
        btn(
          '删除',
          (paper ? 'removePaper:' : 'removeTemplate:') + item.id,
          'remove-confirm',
          'trash',
        ),
    );
  }
  return {
    results,
    end,
    handle(k, id, extra) {
      if (k === 'paperFilter') {
        paperFilter = Number(id);
        refresh();
        return true;
      }
      if (dlg.open && templateAction?.(k, id, extra)) return true;
      if (!Object.hasOwn(actions, k)) return false;
      const list = k === 'previewWall' || k.endsWith('Paper') ? wall.library : templates.items;
      const item = id ? list.find((t) => t.id === id) : null;
      if (!id || item) actions[k](item, extra);
      return true;
    },
    receive(m) {
      if (m.type === 'desktop-templates') {
        templates = m;
        if (m.notice) toast(m.notice);
        if (m.createdId) {
          query = '';
          listPages.set(
            'saved',
            Math.floor(
              Math.max(
                0,
                m.items.findIndex((t) => t.id === m.createdId),
              ) / pageSize,
            ),
          );
        }
        if (m.reopen) {
          localTab = 0;
          go(0);
        } else if (localTab === 0) refresh();
      } else if (m.type === 'wallpaper-state' && m.revision >= wall.revision) {
        wall = { ...wall, ...m };
        if (m.error) toast(wallpaperError(m.error));
        media();
        if (localTab === 1) refresh();
      }
    },
  };
}
