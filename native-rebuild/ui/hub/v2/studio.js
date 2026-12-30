function hubToast(message, options = {}) {
  const close = Boolean(options.close || options.closeDialog);
  document.querySelector('dialog[open]')?.close();
  if (typeof window.showHubToast === 'function') return window.showHubToast(message, { close });
  if (close && typeof closeDialog === 'function') closeDialog();
  if (typeof window.toast === 'function') return window.toast(message);
  const node = document.querySelector('#toast');
  if (node) {
    node.textContent = message || '';
    node.classList.toggle('is-visible', Boolean(message));
  }
}

function createHubStudio({
  api,
  action,
  countedTabs,
  kindNames,
  picture,
  reload,
  remote,
  perform,
  safeUrl,
}) {
  const tabs = ['ALL', 'DRAFT', 'PENDING', 'PUBLISHED', 'REJECTED', 'OFFLINE'];
  const labels = ['我的作品', '草稿箱', '审核中', '已发布', '已驳回', '已下架'];
  const states = {
    DRAFT: '草稿',
    PENDING: '审核中',
    APPROVED: '已发布',
    REJECTED: '已驳回',
    REVOKED: '已撤销',
    DISCARDED: '已删除草稿',
  };
  const subtypes = {
    TEMPLATE: {},
    WALLPAPER: { STATIC: '静态壁纸', DYNAMIC: '动态壁纸' },
    SKIN: { DOCK: 'Dock', ISLAND: '灵动岛' },
  };
  const localDraftStorageKey = 'kongdesktop.studio.local-artifact.v1';
  function readLocalDrafts() {
    try {
      return JSON.parse(localStorage.getItem(localDraftStorageKey) || '{}') || {};
    } catch {
      return {};
    }
  }
  function rememberLocalDraft(version = draft) {
    if (!version?.versionId || !version.localArtifactId) return;
    try {
      const all = readLocalDrafts();
      all[version.versionId] = {
        kind: version.kind,
        id: version.localArtifactId,
        name: version.artifactName || '',
      };
      localStorage.setItem(localDraftStorageKey, JSON.stringify(all));
    } catch {
      /* localStorage can be unavailable in a restricted profile */
    }
  }
  function forgetLocalDraft(id) {
    if (!id) return;
    try {
      const all = readLocalDrafts();
      if (!all[id]) return;
      delete all[id];
      localStorage.setItem(localDraftStorageKey, JSON.stringify(all));
    } catch {
      /* ignore storage cleanup failures */
    }
  }
  const media = createWorkMedia([], {
    upload: (file, purpose, onProgress) => {
      const label =
        purpose === 'COVER'
          ? '正在上传作品封面'
          : purpose === 'INLINE'
            ? '正在上传介绍图片'
            : '正在上传媒体文件';
      return uploadFile(file, purpose, label, onProgress);
    },
  });
  let draft,
    dirty = false,
    saving = false,
    counts = {},
    items = [],
    leaveAction,
    activeUploads = new Set();
  function removeUploadProgress() {
    document.querySelector('#upload-progress-backdrop')?.remove();
  }
  function cancelUploads() {
    for (const controller of activeUploads) controller.abort();
    removeUploadProgress();
  }
  const formatBytes = (bytes) => {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${Math.round(bytes)} B`;
    const units = ['KB', 'MB', 'GB'];
    let size = bytes / 1024,
      index = 0;
    while (size >= 1024 && index < units.length - 1) {
      size /= 1024;
      index++;
    }
    return `${size.toFixed(size >= 10 ? 0 : 1)} ${units[index]}`;
  };
  function uploadProgress(value, label = '正在上传文件', loaded = 0, total = 0) {
    let panel = $('#upload-progress-modal');
    if (!panel) {
      const overlay = document.createElement('div');
      overlay.id = 'upload-progress-backdrop';
      overlay.className = 'upload-progress-backdrop';
      overlay.innerHTML = `<section id="upload-progress-modal" class="upload-progress-dialog" role="dialog" aria-modal="true" aria-labelledby="upload-progress-title"><header><h2 id="upload-progress-title">正在上传</h2><button type="button" class="upload-progress-close" aria-label="关闭上传弹窗">×</button></header><div class="upload-progress-body"><div class="upload-progress-title"><span data-progress-label>${label}</span><span data-progress-percent>0%</span></div><progress max="100" value="0"></progress><small data-progress-detail>已上传 0 B</small><small>上传完成前可以取消，取消后可重新选择文件。</small></div><footer><button type="button" class="upload-cancel">取消上传</button></footer></section>`;
      document.body.append(overlay);
      overlay.querySelector('.upload-cancel').onclick = cancelUploads;
      overlay.querySelector('.upload-progress-close').onclick = cancelUploads;
      panel = $('#upload-progress-modal');
    }
    const bar = panel?.querySelector('progress'),
      text = panel?.querySelector('[data-progress-label]'),
      percent = panel?.querySelector('[data-progress-percent]'),
      detail = panel?.querySelector('[data-progress-detail]');
    if (!bar) return;
    bar.value = Math.round(value * 100);
    if (text) text.textContent = label;
    if (percent) percent.textContent = bar.value + '%';
    if (detail)
      detail.textContent =
        total > 0
          ? `已上传 ${formatBytes(loaded)} / ${formatBytes(total)}`
          : `已上传 ${formatBytes(loaded)}`;
  }
  async function uploadFile(file, purpose, label, onProgress = () => {}) {
    const controller = new AbortController();
    activeUploads.add(controller);
    uploadProgress(0, label, 0, file.size);
    try {
      return await api.upload(
        file,
        purpose,
        (value) => {
          uploadProgress(value, label, Math.round(file.size * value), file.size);
          onProgress(value);
        },
        controller.signal,
      );
    } finally {
      activeUploads.delete(controller);
      if (!activeUploads.size) removeUploadProgress();
    }
  }
  async function fetchPage(index, paging, q) {
    const [counts, items] = await Promise.all([
      api.get('/studio/counts'),
      api.get('/studio/works', { ...paging, tab: tabs[index], q }),
    ]);
    return { counts, items };
  }
  const stateLabel = (d) =>
    d.visibility === 'OFFLINE' && d.state === 'APPROVED' ? '已下架' : states[d.state];
  function content(data, index, loading) {
    if (data) {
      counts = data.counts;
      items = data.items.list;
    }
    const nav = countedTabs(
      labels,
      tabs.map((k) => counts[k.toLowerCase()] ?? '–'),
      index,
      'studio',
    );
    return (
      row('<h1>创作者中心</h1>' + action('发布作品', 'new', 'primary', 'plus'), 'page-title') +
      searchTabs(nav, search('搜索作品名称、类型或来源', 'studio-query')) +
      '<div class="studio-list">' +
      (!data
        ? `<div class="paged"><div class="page-content">${loading}</div></div>`
        : remote(
            'studio',
            data.items,
            (list) =>
              list
                .map((d) => {
                  const stage = ['DRAFT', 'PENDING', 'APPROVED', 'REJECTED'].indexOf(d.state);
                  const coverAsset = d.assets?.find(
                    (a) => a.assetId === d.coverId || a.purpose === 'COVER',
                  );
                  const cover =
                    d.coverUrl ||
                    d.coverThumbnailUrl ||
                    d.thumbnailUrl ||
                    d.cover?.url ||
                    d.cover?.previewUrl ||
                    d.coverAsset?.previewUrl ||
                    coverAsset?.previewUrl ||
                    coverAsset?.thumbnailUrl ||
                    coverAsset?.url;
                  return row(
                    `<div class="preview-small">${picture(cover)}</div><div class="grow">
          <div class="submission-title"><h3>${esc(d.title)}</h3><span class="stage stage-${stage}">${stateLabel(d)}</span></div>
          <small>${kindNames[d.kind]} · 第 ${d.versionNo} 版</small>${d.reason ? '<p class="error">' + esc(d.reason) + '</p>' : ''}</div>` +
                      act(
                        action('版本记录', 'versions:' + d.workId, 'plain') +
                          action(
                            ['继续编辑', '审核进度', '更新版本', '修改投稿'][stage] || '详情',
                            'draft:' + d.versionId,
                            'mini',
                          ) +
                          action('删除作品', 'deleteWork:' + d.workId, 'remove-action', 'trash'),
                      ),
                    'hub-row submission',
                  );
                })
                .join('') || '<div class="blank">暂无匹配的作品</div>',
          )) +
      '</div>'
    );
  }
  async function history(id, n = 0) {
    const data = await api.get('/studio/works/' + id + '/versions', { pageNo: n + 1, pageSize });
    listPages.set('versions', n);
    modal(
      '版本记录',
      remote('versions', data, (list) =>
        list
          .map((d) =>
            row(
              `<span>第 ${d.versionNo} 版 · ${esc(d.title)}</span>` +
                action(stateLabel(d), 'draft:' + d.versionId, 'mini'),
            ),
          )
          .join(''),
      ),
    );
    dlg.dataset.work = id;
  }
  function clear() {
    if (activeUploads.size) cancelUploads();
    draft = null;
    dirty = saving = false;
    leaveAction = null;
    counts = {};
    items = [];
    media.collect();
  }
  function start(version = {}) {
    const asset = (id) => version.assets?.find((a) => a.assetId === id);
    const file = (id, name, fallback) =>
      id
        ? {
            assetId: id,
            name,
            url: safeUrl(
              asset(id)?.previewUrl || asset(id)?.thumbnailUrl || asset(id)?.url || fallback,
            ),
          }
        : null;
    draft = {
      ...version,
      kind: version.kind || 'TEMPLATE',
      title: version.title || '',
      desc: version.bodyMd || '',
      cover: file(version.coverId, '当前封面', version.coverUrl),
      video: file(version.demoId, '演示视频', version.demoUrl),
      images: (version.images || []).map((i) => ({
        ...i,
        url: safeUrl(asset(i.assetId)?.previewUrl),
      })),
    };
    dirty = false;
    closeDialog();
    reload();
    window.scrollTo(0, 0);
  }
  function editor() {
    const d = draft;
    const radio = Object.entries(kindNames)
      .map(
        ([k, label]) => `<label><input name="publish-kind" type="radio" value="${k}"
      ${d.kind === k ? 'checked' : ''} ${d.versionId ? 'disabled' : ''}><span>${icon({ TEMPLATE: 'desk', WIDGET: 'box', SKIN: 'skin', WALLPAPER: 'picture' }[k])}${label.replace(/^桌面/, '')}</span></label>`,
      )
      .join('');
    return `<section class="publish-page">${action('返回创作者中心', 'editorBack', 'plain publish-back', 'back')}
      <h1 id="publish-heading">${d.versionId ? '编辑作品 · 第 ' + d.versionNo + ' 版' : '发布作品'}</h1>
      <div class="publish-body"><div class="stack"><fieldset class="publish-kind"><legend>作品类型</legend><div>${radio}</div></fieldset>
      <label id="kind-options">作品分类<select id="subtype"></select></label>
      <button type="button" class="mini" id="retry-categories" hidden>重试</button>
      <label id="local-artifact-field" hidden>本地资源
        <div class="local-artifact-combobox">
          <input type="search" id="local-artifact-search" role="combobox" aria-label="搜索并选择本地资源"
            aria-autocomplete="list" aria-controls="local-artifact-options" aria-expanded="false"
            placeholder="搜索并选择本地资源" autocomplete="off">
          <div id="local-artifact-options" class="local-artifact-options" role="listbox" hidden></div>
        </div>
        <small id="local-artifact-name"></small>
      </label>
      <label id="file-artifact-field">作品文件<input type="file" id="artifact"><small id="artifact-name"></small></label>
      <label>作品名称<input id="submission-name" maxlength="32" value="${esc(d.title)}" placeholder="为作品起个名字"></label>
      <div id="work-media"><div data-upload="cover"></div><div data-upload="video"></div></div>
      <small>选择文件后会立即上传并显示进度。草稿可以稍后补充文件。</small></div>
      ${workDescription.editor(d)}</div>
      <div class="publish-footer"><label class="check"><input type="checkbox" id="rights">我拥有发布权限，已确认内容可以公开</label>
      ${act((d.versionId ? action('删除草稿', 'deleteDraft:' + d.versionId, 'remove-action', 'trash') : '') + action('保存草稿', 'stash') + action('提交审核', 'submit', 'primary'))}</div>
      <div class="error" id="publish-error" role="alert"></div></section><div id="publish-status" role="status" aria-live="polite"></div>`;
  }
  function mount() {
    const root = $('.publish-page');
    if (!root || !draft) return;
    const d = draft,
      sub = $('#subtype'),
      file = $('#artifact'),
      localField = $('#local-artifact-field'),
      fileField = $('#file-artifact-field'),
      localSearch = $('#local-artifact-search'),
      localOptions = $('#local-artifact-options'),
      localName = $('#local-artifact-name');
    let categoryRequest = 0;
    let localItems = [],
      localRequest = 0;
    const localKinds = new Set(['TEMPLATE', 'WIDGET', 'SKIN']);
    const localMode = () => localKinds.has(d.kind);
    let localOpen = false,
      localHighlight = -1;
    const localVisible = () => {
      const query = localSearch.value.trim().toLocaleLowerCase();
      return localItems.filter((item) =>
        `${item.name} ${item.id} ${item.version}`.toLocaleLowerCase().includes(query),
      );
    };
    function setLocalOpen(open) {
      localOpen = Boolean(open && localMode() && !localSearch.disabled);
      localOptions.hidden = !localOpen;
      localSearch.setAttribute('aria-expanded', String(localOpen));
      if (!localOpen) localHighlight = -1;
    }
    function paintLocalOptions() {
      const visible = localVisible();
      localOptions.replaceChildren();
      if (!visible.length) {
        const empty = document.createElement('div');
        empty.className = 'local-artifact-empty';
        empty.textContent = localItems.length ? '没有匹配的本地资源' : '没有可发布的本地资源';
        localOptions.append(empty);
        return visible;
      }
      for (const [index, item] of visible.entries()) {
        const option = document.createElement('button');
        option.type = 'button';
        option.className = 'local-artifact-option';
        option.dataset.localId = item.id;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', String(item.id === d.localArtifactId));
        const version =
          item.version && item.version !== 'local' ? `版本 ${item.version}` : '本地资源';
        const size = item.size ? formatBytes(Number(item.size)) : '';
        option.setAttribute('aria-label', `${item.name}，${version}${size ? '，' + size : ''}`);
        option.innerHTML = `<span class="local-artifact-option-main"><strong>${esc(item.name)}</strong><small>${version}${size ? ' · ' + size : ''}</small></span><span class="local-artifact-option-check" aria-hidden="true">${item.id === d.localArtifactId ? '✓' : ''}</span>`;
        option.onmouseenter = () => {
          localHighlight = index;
          paintLocalHighlight();
        };
        option.onclick = () => chooseLocalAsset(item.id);
        localOptions.append(option);
      }
      localHighlight = Math.min(localHighlight, visible.length - 1);
      paintLocalHighlight();
      return visible;
    }
    function paintLocalHighlight() {
      localOptions.querySelectorAll('.local-artifact-option').forEach((option, index) => {
        option.classList.toggle('is-highlighted', index === localHighlight);
      });
    }
    function restoreLocalDraft() {
      if (!d.versionId || !d.artifactId || d.localArtifactId) return false;
      const saved = readLocalDrafts()[d.versionId];
      if (!saved || saved.kind !== d.kind || !saved.id) return false;
      const item = localItems.find((entry) => entry.id === saved.id);
      if (!item) return false;
      d.localArtifactId = item.id;
      d.artifactName = item.name || saved.name || d.artifactName;
      return true;
    }
    async function refreshLocalAssets() {
      const request = ++localRequest;
      localField.hidden = !localMode();
      fileField.hidden = localMode();
      if (!localMode()) return;
      setLocalOpen(false);
      localSearch.value = '';
      localName.textContent = '正在读取本地资源…';
      localSearch.disabled = true;
      try {
        localItems = await api.localAssets(d.kind);
        if (request !== localRequest || !root.isConnected) return;
        const restored = restoreLocalDraft();
        refresh();
        paintLocalOptions();
        localName.textContent = restored
          ? `已关联本地资源：${d.artifactName}，草稿文件无需重新上传`
          : localItems.length
            ? '点击输入框搜索并选择'
            : '没有可发布的本地资源';
      } catch (error) {
        if (request !== localRequest || !root.isConnected) return;
        localItems = [];
        localOptions.replaceChildren();
        localName.textContent = error.message;
        hubToast(error.message);
      } finally {
        if (request === localRequest) localSearch.disabled = false;
      }
    }
    async function refreshCategories() {
      const request = ++categoryRequest;
      $('#kind-options').hidden = d.kind === 'TEMPLATE';
      $('#retry-categories').hidden = true;
      let options;
      if (d.kind === 'WIDGET') {
        sub.disabled = true;
        sub.replaceChildren(new Option('正在加载…', ''));
        try {
          options = await api.widgetCategories();
        } catch {
          if (request !== categoryRequest || !root.isConnected) return;
          sub.replaceChildren(new Option('加载失败', ''));
          $('#retry-categories').hidden = false;
          return;
        }
        if (request !== categoryRequest || !root.isConnected) return;
      } else options = new Map(Object.entries(subtypes[d.kind]));
      sub.disabled = !options.size;
      sub.replaceChildren(
        ...Array.from(options, ([k, title]) => new Option(title, k, false, d.subtype === k)),
      );
      if (d.kind === 'WIDGET' && (!options.size || (d.subtype && !options.has(d.subtype)))) {
        sub.prepend(new Option(options.size ? '请选择作品分类' : '暂无可用分类', '', true, true));
        sub.value = '';
        $('#retry-categories').hidden = !!options.size;
      } else d.subtype = sub.value || undefined;
    }
    $('#retry-categories').onclick = refreshCategories;
    const refresh = () => {
      file.accept =
        d.kind === 'TEMPLATE'
          ? '.kongtemplate,.json'
          : d.kind === 'WALLPAPER'
            ? 'image/png,image/jpeg,image/webp,video/mp4,video/webm'
            : '.kong';
      $('#artifact-name').textContent =
        d.file?.name ||
        (d.artifactName
          ? `已上传：${d.artifactName}`
          : d.artifactId
            ? '已上传当前版本文件'
            : file.accept);
      localField.hidden = !localMode();
      fileField.hidden = localMode();
      if (localMode()) {
        if (!localOpen) localSearch.value = d.artifactName || '';
        localName.textContent = d.artifactId
          ? d.artifactName
            ? `已上传：${d.artifactName}`
            : '已上传当前版本文件'
          : '点击输入框搜索并选择';
      }
    };
    refresh();
    refreshCategories();
    refreshLocalAssets();
    $('.publish-kind').onchange = (e) => {
      d.kind = e.target.value;
      d.subtype = undefined;
      d.file = null;
      d.dependencies = [];
      delete d.artifactId;
      file.value = '';
      d.localArtifactId = '';
      d.artifactName = '';
      localItems = [];
      refresh();
      refreshCategories();
      refreshLocalAssets();
    };
    sub.onchange = () => {
      d.subtype = sub.value;
    };
    localSearch.onfocus = () => {
      if (d.localArtifactId) localSearch.value = '';
      paintLocalOptions();
      setLocalOpen(true);
    };
    localSearch.onclick = () => setLocalOpen(true);
    localSearch.oninput = () => {
      paintLocalOptions();
      setLocalOpen(true);
    };
    localSearch.onkeydown = (e) => {
      const visible = localVisible();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setLocalOpen(true);
        if (visible.length)
          localHighlight =
            (localHighlight + (e.key === 'ArrowDown' ? 1 : -1) + visible.length) % visible.length;
        paintLocalHighlight();
        return;
      }
      if (e.key === 'Enter') {
        const option = visible[localHighlight] || (visible.length === 1 && visible[0]);
        if (option) {
          e.preventDefault();
          chooseLocalAsset(option.id);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setLocalOpen(false);
        refresh();
      }
    };
    async function chooseLocalAsset(id) {
      if (!id || !localMode()) return;
      const selected = localItems.find((item) => item.id === id);
      if (!selected) return;
      const previous = {
        localArtifactId: d.localArtifactId,
        artifactId: d.artifactId,
        artifactName: d.artifactName,
      };
      setLocalOpen(false);
      localSearch.disabled = true;
      root.setAttribute('aria-busy', 'true');
      try {
        const asset = await api.localAsset(d.kind, id);
        d.localArtifactId = id;
        d.artifactName = asset.name;
        d.artifactId = await uploadFile(asset.blob, 'ARTIFACT', '正在上传作品文件');
        localName.textContent = `已关联本地资源：${asset.name}`;
        dirty = true;
        rememberLocalDraft();
      } catch (error) {
        d.localArtifactId = previous.localArtifactId;
        d.artifactId = previous.artifactId;
        d.artifactName = previous.artifactName;
        if (error.name !== 'AbortError') hubToast(error.message);
      } finally {
        localSearch.disabled = false;
        root.removeAttribute('aria-busy');
        refresh();
        paintLocalOptions();
      }
    }
    file.onchange = async () => {
      const picked = file.files[0];
      if (!picked) return;
      d.file = picked;
      refresh();
      dirty = true;
      file.disabled = true;
      root.setAttribute('aria-busy', 'true');
      try {
        uploadProgress(0, '正在读取作品文件');
        if (d.kind === 'TEMPLATE') {
          const { templateDependencies } = await import('../shared/template-layout.js');
          d.dependencies = await templateDependencies(picked, d.dependencies);
        }
        d.artifactId = await uploadFile(picked, 'ARTIFACT', '正在上传作品文件');
        d.artifactName = picked.name;
        d.file = null;
        file.value = '';
        refresh();
      } catch (error) {
        if (error.name === 'AbortError') {
          d.file = null;
          file.value = '';
        } else hubToast(error.message);
        refresh();
      } finally {
        file.disabled = false;
        if (!root.querySelector('.media-progress:not([hidden])')) root.removeAttribute('aria-busy');
      }
    };
    $('#submission-name').oninput = (e) => {
      d.title = e.target.value;
    };
    root.oninput = (e) => {
      if (e.target === localSearch) return;
      dirty = true;
      $('#publish-error').textContent = '';
    };
    root.addEventListener(
      'click',
      (e) => {
        if (localOpen && !e.target.closest('.local-artifact-combobox')) {
          setLocalOpen(false);
          refresh();
        }
        if (e.target.closest('.remove-action')) dirty = true;
      },
      true,
    );
    media.mount(d);
    workDescription.mount(d, media);
    $('#introduction').maxLength = 20000;
    $('#intro-images').accept = 'image/jpeg,image/png,image/webp';
    root.querySelector('[data-md="link"]')?.remove();
  }
  function leave(done) {
    if (saving) {
      hubToast('正在保存，请稍候');
      return;
    }
    if (!dirty) {
      clear();
      done();
      return;
    }
    leaveAction = done;
    modal(
      '离开编辑页',
      '尚有未保存的内容。',
      btn('取消', 'close') +
        action('放弃更改', 'discard') +
        action('保存草稿', 'saveLeave', 'primary'),
    );
  }
  async function save(submit, after) {
    const d = draft,
      root = $('.publish-page');
    if (!d || saving) return;
    if (!d.title.trim()) throw Error('请填写作品名称');
    if (d.kind === 'WIDGET' && !$('#subtype').value) throw Error('请选择作品分类');
    if (root.querySelector('[aria-busy=true]')) throw Error('请等待素材读取完成');
    if (
      submit &&
      (!$('#rights').checked || !d.cover || !(d.file || d.artifactId) || !d.desc.trim())
    )
      throw Error('提交前请补充作品文件、封面和介绍，并确认发布权限');
    const status = $('#publish-status');
    $('#publish-error').textContent = '';
    status.textContent = submit ? '正在保存并提交审核…' : '正在保存草稿…';
    saving = true;
    root.inert = true;
    try {
      workDescription.prune(d);
      const upload = async (item, purpose, label) => {
        if (!item) return;
        if (!item.assetId) {
          const blob = item.file || (await (await fetch(item.url)).blob());
          item.assetId = await uploadFile(blob, purpose, label);
          delete item.file;
        }
        return item.assetId;
      };
      if (d.images.length > 32 || d.desc.length > 20000)
        throw Error('介绍最多包含 2 万字和 32 张图片');
      if (d.file) {
        if (d.kind === 'TEMPLATE') {
          const { templateDependencies } = await import('../shared/template-layout.js');
          d.dependencies = await templateDependencies(d.file, d.dependencies);
        }
        d.artifactId = await uploadFile(d.file, 'ARTIFACT', '正在上传作品文件');
        d.file = null;
      }
      const images = [];
      for (const img of d.images)
        images.push({ key: img.key, assetId: await upload(img, 'INLINE', '正在上传介绍图片') });
      const payload = {
        title: d.title.trim(),
        subtype: d.subtype,
        bodyMd: d.desc,
        artifactId: d.artifactId,
        images,
        coverId: await upload(d.cover, 'COVER', '正在上传作品封面'),
        demoId: await upload(d.video, 'DEMO', '正在上传演示视频'),
        dependencies: (d.dependencies || []).map(({ versionId, required }) => ({
          versionId,
          required,
        })),
      };
      if (draft !== d) return;
      const saved = d.versionId
        ? await api.put('/studio/versions/' + d.versionId, { ...payload, revision: d.revision })
        : await api.post('/studio/works', { ...payload, kind: d.kind });
      if (draft !== d) return;
      d.versionId = saved.versionId;
      d.revision = saved.revision;
      rememberLocalDraft();
      if (submit)
        await api.post('/studio/versions/' + d.versionId + '/submissions', {
          revision: d.revision,
          rightsConfirmed: true,
        });
      clear();
      closeDialog();
      query = '';
      listPages.delete('studio');
      if (after) setTimeout(after, 0);
      else reload();
      hubToast(submit ? '作品已提交审核' : '草稿已保存', { close: true });
    } finally {
      saving = false;
      root.inert = false;
      status.textContent = '';
    }
  }
  async function handle(k, id) {
    if (
      ![
        'new',
        'draft',
        'versions',
        'createVersion',
        'deleteDraft',
        'removeDraft',
        'deleteWork',
        'removeWork',
        'editorBack',
        'discard',
        'stash',
        'submit',
        'saveLeave',
        'cancelUpload',
      ].includes(k)
    )
      return false;
    if (page !== 3) throw Error('请在创作者中心操作');
    switch (k) {
      case 'cancelUpload':
        cancelUploads();
        break;
      case 'new':
        start();
        break;
      case 'versions':
        await history(id);
        break;
      case 'draft': {
        const d = await api.get('/studio/versions/' + id);
        if (d.state === 'DRAFT') {
          start(d);
          break;
        }
        const based = ['APPROVED', 'REJECTED'].includes(d.state);
        modal(
          '作品详情',
          `<h3>${esc(d.title)}</h3><small>第 ${d.versionNo} 版 · ${stateLabel(d)}</small>
          ${d.reason ? '<p class="error">' + esc(d.reason) + '</p>' : ''}<p>${esc(d.bodyMd)}</p>`,
          btn('关闭', 'close') +
            (based ? action('创建新版本', 'createVersion:' + id, 'primary') : ''),
        );
        dlg.dataset.work = d.workId;
        break;
      }
      case 'createVersion':
        start(await api.post('/studio/works/' + dlg.dataset.work + '/versions', { basedOnId: id }));
        break;
      case 'deleteDraft':
        modal(
          '删除草稿',
          '只删除当前草稿，作品记录和已发布版本保留；如需删除整个作品，请在作品列表操作。',
          btn('取消', 'close') + action('确认删除', 'removeDraft:' + id, 'danger'),
        );
        break;
      case 'removeDraft':
        await api.del('/studio/versions/' + id, { revision: draft.revision });
        forgetLocalDraft(id);
        clear();
        closeDialog();
        reload();
        break;
      case 'deleteWork': {
        const work = items.find((item) => item.workId === id);
        if (!work) throw Error('作品列表已变化，请刷新后重试');
        modal(
          '删除作品',
          `确定删除「${esc(work.title)}」及其所有版本吗？删除后不可恢复，作品将下架，其他用户将无法再获取或下载；已获取记录和审核记录会保留。`,
          btn('取消', 'close') + action('确认删除', 'removeWork:' + id, 'danger'),
        );
        break;
      }
      case 'removeWork': {
        const work = items.find((item) => item.workId === id);
        if (!work) throw Error('作品列表已变化，请刷新后重试');
        if (!(await api.del('/studio/works/' + encodeURIComponent(id))))
          throw Error('作品删除未完成，请重试');
        forgetLocalDraft(work.versionId);
        clear();
        closeDialog();
        listPages.delete('studio');
        reload();
        hubToast('作品已删除');
        break;
      }
      case 'editorBack':
        leave(reload);
        break;
      case 'discard': {
        const next = leaveAction;
        clear();
        closeDialog();
        if (next) setTimeout(next, 0);
        break;
      }
      case 'saveLeave':
        closeDialog();
        await save(false, leaveAction);
        break;
      default:
        await save(k === 'submit');
    }
    return true;
  }
  return {
    fetchPage,
    editor,
    mount,
    history,
    clear,
    editing: () => !!draft,
    leave,
    content,
    handle,
  };
}

// Only the creator's draft and accepted editions keep session-local media URLs.
function createWorkMedia(submissions, { upload } = {}) {
  const urls = new Set();
  const release = (url) => {
    if (urls.delete(url)) URL.revokeObjectURL(url);
  };
  function collect(editing) {
    const keep = new Set();
    for (const item of [...submissions, editing]) {
      if (item?.cover) keep.add(item.cover.url);
      if (item?.video) keep.add(item.video.url);
      for (const img of item?.images || []) keep.add(img.url);
    }
    for (const url of urls) if (!keep.has(url)) release(url);
  }
  async function readImage(file, root) {
    const url = URL.createObjectURL(file);
    try {
      await verify('cover', url);
      if (root.isConnected) {
        urls.add(url);
        return url;
      }
    } catch {
      /* The editor reports unreadable images together. */
    }
    URL.revokeObjectURL(url);
  }
  function artwork(item, play = false) {
    const cover = item.cover?.url || '';
    const image = cover
      ? `<img class="cover submitted-cover" src="${esc(cover)}" alt="${esc(item.title)}">`
      : `<span class="cover submitted-cover package-icon" aria-label="封面暂时无法加载">${icon('box')}</span>`;
    if (!play || !item.video) return image;
    return `<video class="cover submitted-video" controls muted autoplay loop playsinline
      ${cover ? `poster="${esc(cover)}"` : ''} src="${esc(item.video.url)}" aria-label="${esc(item.title)}演示视频"></video>`;
  }
  main.addEventListener(
    'error',
    ({ target }) => {
      if (!target.matches?.('.submitted-video,.submitted-cover') || target.dataset.coverFallback)
        return;
      target.dataset.coverFallback = 'true';
      if (target.matches('.submitted-video')) {
        const img = new Image();
        img.className = 'cover submitted-cover';
        img.alt = '演示视频暂时无法播放，已显示封面';
        img.src = target.poster;
        target.replaceWith(img);
      } else {
        const fallback = document.createElement('span');
        fallback.className = 'cover submitted-cover package-icon';
        fallback.setAttribute('aria-label', '封面暂时无法加载');
        fallback.innerHTML = icon('box');
        target.replaceWith(fallback);
      }
    },
    true,
  );
  function verify(key, url) {
    if (key === 'cover') {
      const img = new Image();
      img.src = url;
      return img.decode();
    }
    return new Promise((resolve, reject) => {
      const video = document.createElement('video');
      video.preload = 'auto';
      video.muted = true;
      const finish = (ok) => {
        clearTimeout(timer);
        video.onloadeddata = video.onerror = null;
        video.removeAttribute('src');
        video.load();
        ok ? resolve() : reject();
      };
      const timer = setTimeout(() => finish(false), 15000);
      video.onloadeddata = () => finish(video.videoWidth > 0 && video.videoHeight > 0);
      video.onerror = () => finish(false);
      video.src = url;
    });
  }
  function mount(d) {
    const root = $('#work-media');
    const types = {
      cover: ['作品封面', 'image/jpeg,image/png,image/webp', 'JPG、PNG、WebP'],
      video: ['演示视频', 'video/mp4,video/webm', 'MP4、WebM'],
    };
    const pending = new Set();
    function paint(key) {
      const [name, accept, formats] = types[key],
        file = d[key];
      const node = root.querySelector('[data-upload="' + key + '"]');
      const preview = file
        ? key === 'cover'
          ? artwork(d)
          : `<video src="${file.url}" preload="metadata" muted playsinline></video>`
        : icon(key === 'cover' ? 'picture' : 'film');
      node.innerHTML = `<div class="upload-caption">${name}<small>${key === 'cover' ? '必传' : '可选'}</small></div>
        <input type="file" id="upload-${key}" accept="${accept}" aria-label="${name}" hidden>
        <button type="button" class="media-picker" aria-label="${file ? '更换' : '上传'}${name}" title="${file ? esc(file.name) : formats}">
        ${preview}${file ? '' : `<span>上传${name}</span>`}</button>
        <div class="upload-meta"><small>${file ? esc(file.name) : formats}</small>
        ${file ? `<button type="button" aria-label="移除${name}" class="remove-action">${icon('trash')}</button>` : ''}</div>
        <progress class="media-progress" hidden max="100" value="0"></progress>`;
      const input = node.querySelector('input');
      node.querySelector('.media-picker').onclick = () => input.click();
      if (file)
        node.querySelector('.remove-action').onclick = () => {
          delete d[key];
          paint(key);
          collect(d);
        };
      input.onchange = async () => {
        const picked = input.files[0];
        input.value = '';
        if (!picked || pending.has(key)) return;
        const err = $('#publish-error');
        if (!accept.split(',').includes(picked.type)) {
          err.textContent = name + '支持 ' + formats;
          return;
        }
        pending.add(key);
        root.setAttribute('aria-busy', 'true');
        node.querySelectorAll('button').forEach((b) => (b.disabled = true));
        node.querySelector('.upload-meta small').textContent = '正在读取…';
        err.textContent = '';
        const url = URL.createObjectURL(picked);
        try {
          await verify(key, url);
          if (!root.isConnected) {
            URL.revokeObjectURL(url);
            return;
          }
          const assetId = upload
            ? await upload(picked, key === 'cover' ? 'COVER' : 'DEMO', (value) => {
                const progress = node.querySelector('.media-progress'),
                  percent = node.querySelector('.upload-meta small');
                if (progress) {
                  progress.hidden = false;
                  progress.value = Math.round(value * 100);
                }
                if (percent) percent.textContent = '正在上传 ' + Math.round(value * 100) + '%';
              })
            : undefined;
          urls.add(url);
          d[key] = { name: picked.name, url, assetId, file: assetId ? undefined : picked };
          collect(d);
        } catch (error) {
          URL.revokeObjectURL(url);
          if (error.name !== 'AbortError') hubToast(error.message);
        } finally {
          pending.delete(key);
          if (!pending.size) root.removeAttribute('aria-busy');
          if (root.isConnected) paint(key);
        }
      };
    }
    paint('cover');
    paint('video');
  }
  return { artwork, mount, collect, readImage, upload };
}
