function createCommunity() {
  Object.assign(paths, {
    film: 'M3 6h12v12H3zM15 10l6-3v10l-6-3',
    signout: 'M10 4H4v16h6M9 12h12m-5-5 5 5-5 5',
    compass: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M16.5 7.5l-3 6-6 3 3-6z',
    pen: 'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4M12 21h9',
    book: 'M5 4q0-2 2-2h10q2 0 2 2v17l-7-4-7 4z',
    bell: 'M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 3 4 0M12 2V1',
    back: 'M15 5l-7 7 7 7',
    people:
      'M2 20v-2q0-5 7-5t7 5v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4a4 4 0 0 1 0 7m1 3q4 0 4 6',
    picture: 'M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M16 8h.1',
    flag: 'M5 22V3c6-4 9 5 15 0v11c-6 4-9-5-15 0',
  });
  const formatCount = (n) =>
    n == null ? '0' : n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n);
  const settings = createPreferences();

  const api = createHubApi(() => {
    endSession();
    hubToast('登录已过期，请重新登录');
  });
  let session = null,
    work = '',
    author = '',
    shareCode = '',
    versionId = '',
    scope = 0,
    category = 0,
    libraryType = 0,
    studioTab = 0;
  let sessionState = window.chrome?.webview ? 'restoring' : 'guest',
    sessionEpoch = 0,
    sessionDelay,
    sessionPendingVisible = false;
  let sdkReturnProfile = null;
  let history = [],
    screen = null,
    key = '',
    ticket = 0,
    searchTimer,
    requestBusy = false,
    profileEditing = false;
  const canPublish = () => session?.creatorStatus === 'ACTIVE';
  const creatorEmail = 'suhuilong922@gmail.com';
  const unread = () => session.unreadCount;
  const handleFor = () => '@' + session.handle;
  const kindNames = {
    TEMPLATE: '桌面模板',
    WALLPAPER: '桌面壁纸',
    WIDGET: '桌面组件',
    SKIN: '皮肤',
  };
  const kinds = { 1: 'TEMPLATE', 2: 'WIDGET', 3: 'WALLPAPER', 10: 'SKIN' };
  const types = { 4: 'DYNAMIC', 5: 'STATIC', 6: 'DOCK', 7: 'ISLAND' };
  let widgetCategories = new Map();
  const apiKinds = (id) => ({
    kind: kinds[parentOf(id)],
    subtype: typeof id === 'string' ? id : types[id],
  });
  const typeLabel = (e) =>
    e.kind === 'WIDGET'
      ? esc(widgetCategories.get(e.subtype) || kindNames.WIDGET)
      : categories[Object.keys(types).find((k) => types[k] === e.subtype)] || kindNames[e.kind];
  const configuredOrigin = document.querySelector('meta[name=hub-api]')?.content || '';
  let configuredHost = '';
  try {
    configuredHost = new URL(configuredOrigin).host;
  } catch {
    /* The API origin is optional in local previews. */
  }
  const safeUrl = (url) => {
    if (url && typeof url === 'object')
      url = url.url || url.previewUrl || url.thumbnailUrl || url.src || '';
    if (typeof url !== 'string' || !url) return '';
    if (/^(?:data:image\/|blob:)/i.test(url)) return url;
    try {
      const parsed = new URL(url, location.href);
      if (
        parsed.origin === location.origin ||
        parsed.protocol === 'https:' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname === 'localhost' ||
        (configuredHost && parsed.host === configuredHost)
      )
        return parsed.href;
    } catch {
      /* Ignore malformed media URLs. */
    }
    return '';
  };
  const picture = (url, css = 'cover submitted-cover') =>
    safeUrl(url)
      ? `<img class="${css}" alt="" loading="lazy" src="${esc(safeUrl(url))}">`
      : `<span class="${css} package-icon">${icon('box')}</span>`;
  const defaultAvatar = 'hub/v2/default-avatar.svg';
  function avatarError(event) {
    const image = event.target;
    if (!image.matches?.('img.portrait') || image.getAttribute('src') === defaultAvatar) return;
    console.warn('用户头像加载失败，显示默认头像');
    image.src = defaultAvatar;
  }
  main.addEventListener('error', avatarError, true);
  $('.top').addEventListener('error', avatarError, true);
  main.addEventListener(
    'error',
    (event) => {
      const image = event.target;
      if (
        !image.matches?.('img.cover,img.submitted-cover,.review-image') ||
        image.dataset.coverFallback
      )
        return;
      image.dataset.coverFallback = 'true';
      const fallback = document.createElement('span');
      fallback.className = image.className + ' package-icon';
      fallback.setAttribute('aria-label', '封面暂时无法加载');
      fallback.innerHTML = icon('box');
      image.replaceWith(fallback);
    },
    true,
  );
  function portrait(person) {
    const u = person === '我' ? session : person;
    return `<img class="portrait" alt="" src="${esc(safeUrl(u.avatarUrl) || defaultAvatar)}">`;
  }
  const categories = {
    0: '全部',
    1: '桌面模板',
    2: '桌面组件',
    3: '桌面壁纸',
    4: '动态壁纸',
    5: '静态壁纸',
    6: 'Dock 皮肤',
    7: '灵动岛皮肤',
    10: '皮肤',
  };
  const sections = new Map([
    [0, []],
    [1, []],
    [3, [4, 5]],
    [2, []],
    [10, [6, 7]],
  ]);
  const parentOf = (id) =>
    typeof id === 'string'
      ? 2
      : sections.has(id)
        ? id
        : [...sections].find(([, children]) => children.includes(id))?.[0];
  const myTabs = ['已获取', '收藏', '关注', '粉丝', '消息'];
  const action = (label, key, cls = '', glyph = '') => btn(label, 'hub:' + key, cls, glyph);
  const empty = (s, link = '') => `<div class="blank">${s}${link}</div>`;
  function loadingSkeleton(type = 'cards', count) {
    const block = (className) =>
      `<span class="hub-skeleton-block ${className || ''}" aria-hidden="true"></span>`;
    if (type === 'detail')
      return `<div class="hub-skeleton hub-skeleton-detail" role="status" aria-label="正在加载">${block('hub-skeleton-detail-cover')}<div class="hub-skeleton-detail-copy">${block('hub-skeleton-heading')}${block('hub-skeleton-line wide')}${block('hub-skeleton-line')}${block('hub-skeleton-line short')}</div></div>`;
    if (type === 'profile')
      return `<div class="hub-skeleton hub-skeleton-profile" role="status" aria-label="正在加载">${block('hub-skeleton-avatar')}<div>${block('hub-skeleton-heading')}${block('hub-skeleton-line')}${block('hub-skeleton-line short')}</div></div>`;
    if (type === 'rows')
      return `<div class="hub-skeleton hub-skeleton-rows" role="status" aria-label="正在加载">${Array.from({ length: count || 5 }, () => `<div class="hub-skeleton-row">${block('hub-skeleton-avatar small')}<div>${block('hub-skeleton-line wide')}${block('hub-skeleton-line short')}</div></div>`).join('')}</div>`;
    return `<div class="hub-skeleton hub-skeleton-cards" role="status" aria-label="正在加载">${Array.from({ length: count || 6 }, () => `<article>${block('hub-skeleton-card-cover')}${block('hub-skeleton-heading')}${block('hub-skeleton-line short')}</article>`).join('')}</div>`;
  }
  const group = (labels, n, key, css = 'switch') => choices(labels, n, 'hub:' + key, css);
  const countedTabs = (labels, counts, current, key) =>
    group(
      labels.map((label, i) => `${label} <span class="tab-count">${counts[i]}</span>`),
      current,
      key,
      'tabs counted-tabs ' + key + '-tabs',
    );
  function guestPage() {
    const explore = page === 1;
    const illustration = explore
      ? '<div class="guest-scenes"><i></i><i></i><i><b>09:41</b></i></div>'
      : `<div class="guest-profile"><i>${icon('user')}</i><span></span><span></span></div>`;
    return (
      row('<h1>' + (explore ? '探索' : '个人中心') + '</h1>', 'page-title') +
      `<section class="guest-page">
        <div aria-hidden="true">${illustration}</div>
        <h2>未登录</h2>
        <p>${explore ? '登录后即可探索桌面模板、壁纸、组件和皮肤。' : '登录后即可查看已获取的作品、收藏和消息。'}</p>
        ${action('登录 Kongdesktop', 'login', 'primary')}
      </section>`
    );
  }
  function sessionPage() {
    if (sessionState === 'restoring')
      return (
        row('<h1>' + (page === 1 ? '探索' : '个人中心') + '</h1>', 'page-title') +
        '<div class="hub-session-message" role="status">正在恢复账号…</div>'
      );
    if (sessionState === 'error')
      return (
        row('<h1>' + (page === 1 ? '探索' : '个人中心') + '</h1>', 'page-title') +
        '<div class="hub-session-message" role="status">账号恢复未完成，请检查网络或重新登录。' +
        action('登录', 'login', 'mini') +
        '</div>'
      );
    return guestPage();
  }
  function sidebar() {
    const link = (label, glyph, dest, selected, badge) =>
      `<button data-act="${dest}" ${selected ? 'aria-current="page"' : ''}>${icon(glyph)}<span>${label}</span>${badge > 0 ? `<small class="unread-count" title="${badge} 条未读消息" aria-label="${badge} 条未读消息">${badge}</small>` : ''}</button>`;
    return `<div class="brand"><i class="mark"></i><span>Kongdesktop</span></div>
      <nav aria-label="主导航">
      ${link('本地', 'desk', 'page:0', page === 0)}
      ${link('探索', 'compass', 'page:1', page === 1)}
      ${link('SDK 社区', 'book', 'page:2', page === 2)}
      ${canPublish() ? link('创作者中心', 'pen', 'page:3', page === 3) : ''}
      ${link('个人中心', 'user', 'page:4', page === 4, session ? unread() : undefined)}
      </nav>
      <footer>${canPublish() ? '' : action('申请创作者资格', 'creator', 'plain', 'pen')}${btn('兑换分享码', 'redeem', 'plain', 'code')}
        <button class="plain open-settings" data-act="hub:settings" title="设置 (Ctrl+,)" aria-label="设置">${icon('gear')}<span>设置</span></button>
        <div class="identity">${
          session
            ? `<button popovertarget="account-menu" aria-label="${esc(session.nickname)}，账号菜单">${portrait('我')}<span>${esc(session.nickname)}</span></button>
          <div id="account-menu" popover aria-label="账号操作">
            <small>${esc(handleFor('我'))}</small>
            ${action('个人中心', 'my:0', '', 'user') + action('编辑资料', 'edit', '', 'pen') + action('退出登录', 'logout', '', 'signout')}
          </div>`
            : sessionState === 'restoring'
              ? `<div class="hub-identity-status" role="status"><i class="guest-avatar">${icon('user')}</i><span>正在恢复账号…</span></div>`
              : `<button data-act="hub:login" aria-label="${sessionState === 'error' ? '账号恢复未完成，点击登录' : '未登录，点击登录'}"><i class="guest-avatar">${icon('user')}</i><span>${sessionState === 'error' ? '恢复未完成，登录' : '未登录'}</span></button>`
        }
          ${btn('', 'info', 'plain', 'info')}</div>
      </footer>`;
  }
  $('.top').addEventListener('click', (event) => {
    if (event.target.closest('#account-menu button')) $('#account-menu').hidePopover();
  });
  function filters() {
    const parent = parentOf(category),
      children = sections.get(parent);
    const option = (id, selected, label = categories[id].replace(/^桌面/, ''), kind = 'category') =>
      `<button aria-pressed="${selected}" data-act="hub:${kind}:${id}">${label}</button>`;
    const main = `<nav class="filters" aria-label="作品类型">${[...sections.keys()].map((id) => option(id, id === parent)).join('')}</nav>`;
    if (parent !== 2 && !children.length) return main;
    const options =
      parent === 2
        ? Array.from(widgetCategories, ([code, name]) =>
            option(esc(code), category === code, esc(name), 'widgetCategory'),
          )
        : children.map((id) => option(id, id === category));
    return (
      main +
      `<nav class="subfilters" aria-label="${categories[parent]}分类">${option(parent, category === parent, '全部', 'allChildren') + options.join('')}</nav>`
    );
  }

  const account = createHubAccount(api, acceptSession, updateMe, portrait);
  const studio = createHubStudio({
    api,
    action,
    countedTabs,
    kindNames,
    picture,
    reload,
    remote,
    perform,
    safeUrl,
  });
  const sdk = createHubSdk({
    api,
    action,
    group,
    portrait,
    navigate,
    openWork: (id) => {
      sdkReturnProfile = sdk.profile();
      navigate(1);
      push(id);
    },
    report: (type, id) => report(type, id),
    login: () => account.login(),
    me: () => session,
  });
  const draftReviews = new Map();
  let downloads = new Map(),
    updates = new Map();
  let installedMap = new Map();
  function loadInstalledMap() {
    try {
      return new Map(
        JSON.parse(
          localStorage.getItem('kong.hub.installed.' + (session?.userId || 'guest')) || '[]',
        ),
      );
    } catch {
      return new Map();
    }
  }
  function saveInstalledMap() {
    try {
      localStorage.setItem(
        'kong.hub.installed.' + (session?.userId || 'guest'),
        JSON.stringify([...installedMap]),
      );
    } catch {}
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
  function showInstallProgress(text, loaded = 0, total = 0) {
    let overlay = document.querySelector('#hub-install-progress');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'hub-install-progress';
      overlay.setAttribute(
        'style',
        'position:fixed;inset:0;z-index:2000;display:grid;place-items:center;background:rgba(10,12,16,.55)',
      );
      overlay.innerHTML = `<section class="hub-install-progress-card"><div class="hub-install-progress-title"><p data-progress-text></p><b data-progress-percent>0%</b></div><progress max="1" value="0"></progress><small data-progress-detail>已完成 0 B</small></section>`;
      document.body.append(overlay);
    }
    const bar = overlay.querySelector('progress'),
      percent = overlay.querySelector('[data-progress-percent]'),
      detail = overlay.querySelector('[data-progress-detail]');
    if (bar) bar.value = total > 0 ? Math.max(0, Math.min(1, loaded / total)) : 0;
    if (percent) percent.textContent = total > 0 ? Math.round(bar.value * 100) + '%' : '处理中';
    if (detail)
      detail.textContent =
        total > 0 ? `已完成 ${formatBytes(loaded)} / ${formatBytes(total)}` : '正在校验文件完整性';
    overlay.querySelector('[data-progress-text]').textContent = text;
  }
  function hideInstallProgress() {
    document.querySelector('#hub-install-progress')?.remove();
  }
  let savedLayouts = [],
    layoutState = 'idle',
    layoutDelay,
    layoutPendingVisible = false,
    layoutEpoch = 0;
  async function readTemplates() {
    const owner = session;
    const items = await api.savedTemplates();
    if (owner === session) savedLayouts = items;
  }
  function disposeImages() {
    for (const d of draftReviews.values())
      for (const image of d.photos) URL.revokeObjectURL(image.url);
    draftReviews.clear();
  }
  function invalidate() {
    screen = null;
    key = '';
    ticket++;
    clearTimeout(searchTimer);
  }
  function reload() {
    invalidate();
    render();
  }
  function endSession() {
    sessionEpoch++;
    layoutEpoch++;
    clearTimeout(sessionDelay);
    clearTimeout(layoutDelay);
    layoutState = 'idle';
    layoutPendingVisible = false;
    sessionState = 'guest';
    invalidate();
    disposeImages();
    downloads.clear();
    updates.clear();
    savedLayouts = [];
    session = null;
    history = [];
    work = author = shareCode = versionId = '';
    studio.clear();
    sdk.home();
    go(4);
  }
  function refreshLayouts() {
    if (page !== 0 || localTab !== 0 || !window.nativeLocal) return;
    const root = $('#local-results');
    if (root) root.innerHTML = localResults();
  }
  function loadTemplates() {
    const epoch = ++layoutEpoch;
    const owner = session;
    clearTimeout(layoutDelay);
    layoutState = 'loading';
    layoutPendingVisible = false;
    layoutDelay = setTimeout(() => {
      if (epoch !== layoutEpoch) return;
      layoutPendingVisible = true;
      refreshLayouts();
    }, 200);
    api
      .savedTemplates()
      .then((items) => {
        if (epoch !== layoutEpoch || owner?.userId !== session?.userId) return;
        savedLayouts = items;
        clearTimeout(layoutDelay);
        layoutState = 'ready';
        layoutPendingVisible = false;
        refreshLayouts();
        if (page === 0 && localTab === 0)
          main
            .querySelectorAll('.hub-saved-layout')
            .forEach((node) => enterView(node, 0, { duration: 180, distance: 6 }));
      })
      .catch(() => {
        if (epoch !== layoutEpoch) return;
        clearTimeout(layoutDelay);
        layoutState = 'error';
        layoutPendingVisible = false;
        refreshLayouts();
      });
  }
  function acceptSession(me, restored) {
    sessionEpoch++;
    clearTimeout(sessionDelay);
    sessionState = 'ready';
    if (session?.userId !== me.userId) savedLayouts = [];
    session = me;
    loadTemplates();
    if (!restored || $('#login-form')) closeDialog();
    invalidate();
    renderKeepingInput();
    enterView(document.querySelector('.identity [popovertarget="account-menu"]'), 0, {
      duration: 180,
      distance: 6,
    });
  }
  const restoreEpoch = sessionEpoch;
  if (sessionState === 'restoring')
    sessionDelay = setTimeout(() => {
      if (restoreEpoch !== sessionEpoch || sessionState !== 'restoring') return;
      sessionPendingVisible = true;
      refreshLayouts();
    }, 200);
  api
    .restore()
    .then((me) => {
      if (restoreEpoch !== sessionEpoch) return;
      clearTimeout(sessionDelay);
      if (me) return acceptSession(me, true);
      sessionState = 'guest';
      renderKeepingInput();
    })
    .catch(() => {
      if (restoreEpoch !== sessionEpoch) return;
      clearTimeout(sessionDelay);
      sessionState = 'error';
      renderKeepingInput();
    });
  function updateMe(me) {
    session = me;
    reload();
  }
  async function syncUnread() {
    const owner = session;
    if (!owner || document.hidden) return;
    const before = owner.unreadCount;
    try {
      const { unreadCount } = await api.get('/me/messages/unread-count');
      if (session !== owner || owner.unreadCount !== before || before === unreadCount) return;
      owner.unreadCount = unreadCount;
      const button = $('.top [data-act="page:4"]');
      button?.querySelector('.unread-count')?.remove();
      if (unreadCount > 0 && button) {
        const badge = document.createElement('small');
        badge.className = 'unread-count';
        badge.textContent = unreadCount;
        badge.title = badge.ariaLabel = unreadCount + ' 条未读消息';
        button.append(badge);
      }
      if (page === 4 && !work && !author) tab === 4 ? reload() : renderKeepingInput();
    } catch {
      /* Keep the last known count when the service is unreachable. */
    }
  }
  window.addEventListener('focus', syncUnread);
  setInterval(syncUnread, 60000);
  async function refreshMe() {
    const me = await api.get('/me');
    if (!session) return;
    session = me;
    if (!canPublish() && page === 3) {
      studio.clear();
      navigate(4);
      return;
    }
    reload();
  }
  async function perform(fn) {
    if (requestBusy) return;
    requestBusy = true;
    try {
      await fn();
    } catch (e) {
      if (e.name !== 'AbortError') {
        $('#publish-error')?.replaceChildren();
        closeDialog();
        hubToast(e.message);
      }
    } finally {
      requestBusy = false;
    }
  }
  function navigate(p, t = 0, cat = 0) {
    if (studio.editing()) return studio.leave(() => navigate(p, t, cat));
    if (p === 3 && !canPublish())
      return session ? hubToast('仅创作者可访问创作者中心') : account.login();
    profileEditing = false;
    invalidate();
    history = [];
    work = author = shareCode = versionId = '';
    sdk.home();
    cloudFilter = libraryType = scope = studioTab = 0;
    category = cat;
    go(p, t);
  }
  function explore(cat = 0) {
    navigate(1, 0, cat);
  }
  function push(nextWork, nextAuthor = '', code = '', version = '') {
    closeDialog();
    history.push({
      work,
      author,
      query,
      shareCode,
      versionId,
      y: scrollY,
      pages: new Map(listPages),
    });
    listPages.clear();
    query = '';
    work = nextWork;
    author = nextAuthor;
    shareCode = code;
    versionId = version;
    reload();
    window.scrollTo(0, 0);
  }
  let restoreY = 0;
  function back() {
    if (sdkReturnProfile) {
      const id = sdkReturnProfile;
      sdkReturnProfile = null;
      navigate(2);
      sdk.openAuthor(id);
      return;
    }
    const prev = history.pop();
    if (!prev) return explore();
    ({ work, author, query, shareCode, versionId } = prev);
    restoreY = prev.y;
    listPages.clear();
    prev.pages.forEach((n, k) => listPages.set(k, n));
    reload();
  }
  function remote(name, data, draw, size = pageSize) {
    return paged(name, data.list, draw, size, undefined, data.total);
  }
  const paging = (name, size = pageSize) => ({
    pageNo: 1 + (listPages.get(name) || 0),
    pageSize: size,
  });
  const route = () =>
    JSON.stringify([
      session?.userId,
      page,
      tab,
      work,
      author,
      query,
      scope,
      category,
      libraryType,
      cloudFilter,
      studioTab,
      versionId,
      [...listPages].filter(
        ([k, n]) =>
          n > 0 &&
          ['works', 'reviews', 'bundle', 'people', 'messages', 'studio', 'library'].includes(k),
      ),
    ]);
  async function fetchPage() {
    const q = query.trim();
    if (work) {
      const [item, reviews] = await Promise.all([
        shareCode
          ? api.get('/codes/' + encodeURIComponent(shareCode))
          : api.get('/works/' + work, { versionId }),
        api.get('/works/' + work + '/reviews', paging('reviews')),
      ]);
      if (item.kind === 'TEMPLATE') {
        const [parts, versions] = await Promise.all([bundle(item), api.localVersions()]);
        return { item, reviews, bundle: parts, versions, upgrades: [] };
      }
      if (item.kind === 'WIDGET' || item.kind === 'SKIN') {
        installedMap = loadInstalledMap();
        const packageId = item.manifest?.id || installedMap.get(item.workId);
        if (packageId) {
          try {
            const assets = await api.localAssets(item.kind);
            item.installed = assets.some((a) => a.id === packageId);
          } catch {
            item.installed = false;
          }
        } else item.installed = false;
      }
      return { item, reviews };
    }
    if (author) {
      const [person, items] = await Promise.all([
        api.get('/authors/' + author),
        api.get('/works', { ...paging('works'), authorId: author, q }),
      ]);
      return { person, items };
    }
    if (page === 1)
      return {
        items: await api.get('/works', {
          ...paging('works'),
          ...apiKinds(category),
          q,
          feed: scope ? 'FOLLOWING' : 'HOT',
        }),
      };
    if (page === 3) return studio.fetchPage(studioTab, paging('studio'), q);
    if (tab === 0) {
      // Download state is local. Filter before slicing, including matches on later server pages.
      const params = { ...apiKinds(libraryType), q, pageSize: 50 };
      const items = await api.get('/me/library', { ...params, pageNo: 1 });
      for (let n = 2; items.list.length < items.total; n++) {
        const more = await api.get('/me/library', { ...params, pageNo: n });
        if (!more.list.length) break;
        items.list.push(...more.list);
      }
      const versions = await api.localVersions();
      const ids = items.list.map((i) => versions.get(i.workId)).filter(Boolean);
      const upgrades = await api.checkVersions(ids);
      return { items, versions, upgrades };
    }
    const list = ['', 'works', 'people', 'people', 'messages'][tab];
    const path = ['', 'favorites', 'following', 'followers', 'messages'][tab];
    return { items: await api.get('/me/' + path, { ...paging(list), q }) };
  }
  function renderKeepingInput() {
    const input = document.activeElement;
    const focus = input?.id,
      range = input?.selectionStart;
    render();
    if (focus && range != null) {
      const field = document.getElementById(focus);
      field?.focus({ preventScroll: true });
      field?.setSelectionRange(range, range);
    }
  }
  function mountEditor() {
    if (page === 0 || page === 2) return;
    if (profileEditing && session) {
      account.mount(
        session,
        main,
        () => {
          profileEditing = false;
          navigate(4);
        },
        (me) => {
          profileEditing = false;
          updateMe(me);
        },
      );
      return;
    }
    if (studio.editing()) return studio.mount();
    const next = route();
    if (next === key) return;
    screen = null;
    key = next;
    const id = ++ticket;
    const current = () => ticket === id && route() === next;
    const filtersNeeded = page === 1 && !work && !author && category === 2;
    const labelsNeeded =
      !widgetCategories.size || (page === 1 && !work && !author && category === 0);
    const labels = filtersNeeded
      ? api.widgetCategories()
      : labelsNeeded && page !== 3
        ? api.widgetCategories().catch(() => null)
        : null;
    Promise.all([fetchPage(), labels])
      .then(([data, options]) => {
        if (!current()) return;
        if (options) widgetCategories = options;
        screen = data;
        if (data.versions) {
          downloads = data.versions;
          updates = new Map(data.upgrades.filter((i) => i.available).map((i) => [i.workId, i]));
        }
        const dataList = data.items;
        const list =
          page === 3
            ? 'studio'
            : author || page === 1
              ? 'works'
              : ['library', 'works', 'people', 'people', 'messages'][tab];
        if (dataList && !dataList.list.length && (listPages.get(list) || 0) > 0) {
          listPages.delete(list);
          reload();
          return;
        }
        renderKeepingInput();
        enterView(main.querySelector('.page-content,.detail-layout'));
        if (restoreY) {
          window.scrollTo(0, restoreY);
          restoreY = 0;
        }
      })
      .catch((e) => {
        if (!current() || e.name === 'AbortError') return;
        screen = { error: e.message };
        renderKeepingInput();
      });
  }
  const results = () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      listPages.delete('works');
      renderKeepingInput();
    }, 260);
  };
  function openMatch() {
    clearTimeout(searchTimer);
    if (/^[0-9a-f]{32}$/i.test(query.trim())) return perform(() => resolveCode(query.trim()));
    if (screen?.items?.total === 1 && route() === key) return push(screen.items.list[0].workId);
    listPages.delete('works');
    renderKeepingInput();
  }
  main.addEventListener('input', (e) => {
    if (['personal-query', 'library-query', 'author-query', 'studio-query'].includes(e.target.id)) {
      query = e.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        listPages.clear();
        renderKeepingInput();
      }, 260);
    }
    if (e.target.id === 'comment') {
      reviewDraft().text = e.target.value;
      $('#review-count').textContent = e.target.value.length + '/300';
    }
  });
  const own = (u) => u.userId === session.userId;
  function creator(u, handle = false) {
    const name = esc(u.nickname);
    return action(
      portrait(u) +
        (handle
          ? ' <span class="person-label">' + name + '<small>@' + esc(u.handle) + '</small></span>'
          : name),
      'author:' + u.userId,
      'person',
    );
  }
  const profileUser = (u) =>
    action(
      portrait(u) +
        ` <span class="person-label">${esc(u.nickname)}<small>@${esc(u.handle)}</small></span>`,
      'userProfile:' + u.userId,
      'person',
    );
  const follow = (u) =>
    own(u)
      ? ''
      : action(
          u.following ? '已关注' : u.followsMe ? '回关' : '关注',
          'follow:' + u.userId,
          u.following ? 'mini quiet' : 'mini',
          u.following ? 'check' : 'plus',
        );
  function profileHeader(u) {
    const mine = own(u);
    const facts = u.workCount != null ? ` · ${u.workCount} 件作品 · ${u.followerCount} 位粉丝` : '';
    return `<section class="profile"><div>${portrait(u)}<div><div class="profile-heading"><h2>${esc(u.nickname)}</h2>
      <small>@${esc(u.handle)}${facts}</small></div><p>${esc(u.bio)}</p></div></div>
      ${mine ? act(action('编辑资料', 'edit', 'quiet', 'pen') + action('退出登录', 'logout', 'quiet profile-exit')) : act(follow(u) + action('举报', 'reportUser:' + u.userId, 'plain', 'flag'))}</section>`;
  }
  const bookmark = (e) =>
    `<button class="bookmark" data-act="hub:save:${e.workId}" aria-label="${e.favorite ? '取消收藏' : '收藏'}" aria-pressed="${e.favorite}">${icon('book')}</button>`;
  function metrics(e) {
    return `<div class="stats"><span title="下载量">${icon('down')}${e.downloads}</span>
      <button data-act="hub:like:${e.workId}" aria-pressed="${e.liked}" aria-label="${e.liked ? '取消点赞' : '点赞'}">${icon('heart')}<span>${formatCount(e.likeCount)}</span></button></div>`;
  }
  function downloaded(e) {
    return !!e && downloads.has(e.workId);
  }
  function cards(items, library = false) {
    if (!items.length) return empty('没有符合条件的作品');
    return `<div class="works${library ? ' library-grid' : ''}">${items
      .map((item) => {
        const e = item.card || item;
        if (item.available === false)
          return (
            '<article><h3>' +
            esc(e.title) +
            '</h3><small>作品已下架</small>' +
            (tab === 1 ? action('取消收藏', 'save:' + e.workId, 'mini') : '') +
            '</article>'
          );
        const target =
          item.versionId && item.card && !library
            ? 'dependency:' + item.versionId
            : 'show:' + e.workId;
        if (item.loadFailed)
          return (
            '<article><h3>' +
            esc(item.title) +
            '</h3>' +
            action('查看详情', 'dependency:' + item.versionId, 'mini') +
            '</article>'
          );
        const dest = 'hub:' + target;
        return `<article${library ? ' data-act="' + dest + '"' : ''}><button class="artwork" data-act="${dest}" aria-label="查看${esc(e.title)}">${picture(e.coverUrl)}
        ${library && updates.has(e.workId) ? '<span class="download-needed">可更新</span>' : library && !downloaded(e) ? '<span class="download-needed">未下载</span>' : ''}</button>
        <div class="work-heading">${action(esc(e.title), target, 'work-title')}${bookmark(e)}</div>
        <div class="work-meta"><small>${esc(e.author.nickname)} · ${typeLabel(e)}</small>${metrics(e)}</div></article>`;
      })
      .join('')}</div>`;
  }
  function personalHeader() {
    const m = session;
    const tabs = countedTabs(
      myTabs,
      [m.libraryCount, m.favoriteCount, m.followingCount, m.followerCount, m.unreadCount],
      tab,
      'my',
    );
    const tools = !tab
      ? btn('管理本机组件', 'local:2', '', 'desk')
      : tab === 4
        ? action('全部已读', 'read', 'mini')
        : '';
    const hint = [
      '搜索名称或作者',
      '搜索收藏的作品或作者',
      '搜索昵称或 @账号',
      '搜索昵称或 @账号',
      '搜索消息内容',
    ][tab];
    return (
      row('<h1>个人中心</h1>' + tools, 'page-title') +
      profileHeader(m) +
      searchTabs(tabs, search(hint, tab ? 'personal-query' : 'library-query', query))
    );
  }
  function personalList(items, loading = '') {
    if (!tab) {
      const ready = !!items;
      const pending = ready ? items.list.filter((i) => !downloaded(i.card)).length : 0;
      const list = ready
        ? items.list.filter((i) => !cloudFilter || downloaded(i.card) === (cloudFilter === 2))
        : null;
      const options = [...sections.keys()]
        .map(
          (id) =>
            `<button data-act="hub:library:${id}" aria-pressed="${libraryType === id}">${categories[id].replace(/^桌面/, '')}</button>`,
        )
        .join('');
      return (
        `<div id="library-results"><div class="library-header"><nav class="subfilters" aria-label="资源类型">${options}</nav>
        <div class="library-status"><small>${ready ? pending + ' 项未下载到本机' : '正在加载…'}</small>${choices(['全部资源', '未下载', '已下载'], cloudFilter, 'cloud')}</div></div>` +
        (ready ? paged('library', list, (rows) => cards(rows, true)) : loading) +
        '</div>'
      );
    }
    if (tab === 1) return remote('works', items, (rows) => cards(rows));
    if (tab !== 4)
      return remote(
        'people',
        items,
        (rows) =>
          rows.map((u) => row(profileUser(u) + follow(u), 'hub-row')).join('') || empty('暂无用户'),
      );
    return remote(
      'messages',
      items,
      (rows) =>
        rows
          .map((m) =>
            row(
              `<span class="${m.isRead ? 'muted' : 'unread'}">${esc(m.title)}</span>` +
                act(
                  action('查看', 'message:' + m.id, 'mini') +
                    action('删除', 'deleteMessage:' + m.id, 'remove-action', 'trash'),
                ),
              'hub-row message-row',
            ),
          )
          .join('') || empty('暂无消息'),
    );
  }
  function content() {
    if (page === 2) return sdk.content();
    if (!session) return sessionPage();
    if (studio.editing()) return studio.editor();
    if (profileEditing) return account.content(session);
    const data = key === route() ? screen : null;
    const loading = data?.error
      ? empty(esc(data.error), action('重试', 'retry', 'mini'))
      : loadingSkeleton(
          work ? 'detail' : author ? 'profile' : page === 3 || page === 4 ? 'rows' : 'cards',
        );
    const ready = data && !data.error;
    const backLink = row(action('返回', 'back', 'plain', 'back'), 'page-title');
    if (work) return ready ? detail(data.item, data.reviews) : backLink + loading;
    if (author)
      return (
        backLink +
        (ready ? profileHeader(data.person) : '') +
        row('<h2>公开作品</h2>' + search('搜索公开作品', 'author-query', query), 'subheading') +
        '<div id="author-results">' +
        (ready ? remote('works', data.items, (rows) => cards(rows)) : loading) +
        '</div>'
      );
    if (page === 3) return studio.content(ready ? data : null, studioTab, loading);
    if (page === 4) {
      const body = ready
        ? personalList(data.items)
        : tab === 0
          ? personalList(null, loading)
          : loading;
      return personalHeader() + '<div class="personal-list">' + body + '</div>';
    }
    return (
      row('<h1>探索</h1>' + search('搜索作品、作者或分享码'), 'page-title') +
      `<div id="feed"><div class="browse-head">${filters()}
      <div class="feed-scope"><small>${ready ? data.items.total + ' 件作品' : ''}</small>${group(['热门', '关注'], scope, 'scope')}</div></div>` +
      (ready ? remote('works', data.items, (rows) => cards(rows)) : loading) +
      '</div>'
    );
  }

  function reviewDraft() {
    if (!draftReviews.has(work)) draftReviews.set(work, { text: '', photos: [] });
    return draftReviews.get(work);
  }
  function photos(images, editing = false) {
    return images
      .map(
        (
          img,
          i,
        ) => `<div class="photo-item"><button data-photo="${i}" aria-label="查看图片">${picture(img.url || img, 'review-image')}</button>
      ${editing ? action('', 'removePhoto:' + i, 'photo-remove', 'close') : ''}</div>`,
      )
      .join('');
  }
  function addPhotos(files) {
    const d = reviewDraft();
    for (const file of files) {
      if (d.photos.length >= 9) {
        hubToast('最多添加 9 张图片');
        break;
      }
      if (
        !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
        file.size > 10 * 1024 * 1024
      ) {
        hubToast('请选择 10 MB 以内的 PNG、JPG 或 WebP 图片');
        continue;
      }
      d.photos.push({ file, url: URL.createObjectURL(file) });
    }
    $('#review-photos').innerHTML = photos(d.photos, true);
  }
  let screenshotSelection = null;
  async function captureScreenshot(target, monitor) {
    const blob = await api.screenshotMonitor(monitor);
    if (target !== work || !$('#review-photos')) return;
    addPhotos([blob]);
    hubToast('截图已添加，请检查是否包含其他窗口', { close: false });
  }
  async function screenshot() {
    const target = work;
    if (reviewDraft().photos.length >= 9) throw Error('最多添加 9 张图片');
    const monitors = await api.screenshotMonitors();
    if (target !== work || !$('#review-photos')) return;
    if (!Array.isArray(monitors) || !monitors.length) throw Error('没有可用的显示器');
    if (monitors.length === 1) return captureScreenshot(target, monitors[0].id);
    screenshotSelection = { target, monitors };
    const options = monitors
      .map(
        (m, i) =>
          `<option value="${i}" ${m.current ? 'selected' : ''}>显示器 ${i + 1} · ${esc(m.width)} × ${esc(m.height)}${m.primary ? ' · 主屏' : ''}</option>`,
      )
      .join('');
    modal(
      '选择显示器',
      `<label>截图显示器<select id="screenshot-monitor">${options}</select></label><small>截图时会隐藏客户端，其他可见窗口仍会被截入。</small>`,
      btn('取消', 'close') + action('截图', 'captureMonitor', 'primary'),
    );
  }
  main.addEventListener('change', (e) => {
    if (e.target.id === 'review-files') {
      addPhotos(e.target.files);
      e.target.value = '';
    }
  });
  for (const event of ['paste', 'drop', 'dragover'])
    main.addEventListener(event, (e) => {
      if (!e.target.closest('.review-editor')) return;
      const files = (e.clipboardData || e.dataTransfer)?.files;
      if (event === 'dragover' || files?.length) e.preventDefault();
      if (files?.length) addPhotos(files);
    });
  main.addEventListener('click', (e) => {
    const img = e.target.closest('[data-photo] img');
    if (img)
      modal(
        '查看图片',
        `<img class="native-preview" src="${esc(img.src)}" alt="评价图片">`,
        '',
        true,
      );
  });
  function reviewRow(r, child = false) {
    const controls =
      (own(r.author)
        ? action('删除', 'removeReview:' + r.reviewId, 'remove-action', 'trash')
        : action('举报', 'reportReview:' + r.reviewId, 'plain')) +
      (!child && r.replyCount
        ? action(r.replyCount + ' 条回复', 'replies:' + r.reviewId, 'plain')
        : '') +
      (!child && own(screen.item.author) ? action('回复', 'reply:' + r.reviewId, 'mini') : '');
    return `<section class="comment">${row(creator(r.author) + act(controls))}<p>${esc(r.body)}</p>
      <div class="review-photos">${photos(r.images)}</div></section>`;
  }
  const bundleItems = (e) => e.dependencies.filter((r) => r.kind === 'WIDGET' || r.kind === 'SKIN');
  async function bundle(e) {
    const all = bundleItems(e);
    const start = (paging('bundle').pageNo - 1) * pageSize;
    const list = await Promise.all(
      all.slice(start, start + pageSize).map(async (ref) => {
        if (!ref.available) return ref;
        try {
          const card = await api.get('/works/' + ref.workId, { versionId: ref.versionId });
          return { ...ref, card };
        } catch {
          return { ...ref, loadFailed: true };
        }
      }),
    );
    return { list, total: all.length };
  }
  function templatePanel(e, description) {
    const added = downloads.get(e.workId) === e.versionId;
    const controls =
      action('检查并应用', 'inspectTemplate', 'primary', 'desk') +
      (added ? tag('已在本地', 'check') : action('添加到本地', 'keepTemplate', '', 'plus'));
    return `<small>桌面模板</small><h1>${esc(e.title)}</h1>
      ${row(creator(e.author) + follow(e.author))}
      <div class="work-prose template-intro">${description}</div>
      <small>包含 ${screen.bundle.total} 个组件 · 应用前检查依赖并备份桌面</small>
      ${act(controls)}${row(metrics(e) + bookmark(e), 'sep')}`;
  }
  function inspectTemplate() {
    const e = screen.item,
      deps = e.dependencies;
    const blocked = deps.some((d) => d.required && !d.available);
    const needed = deps.filter((d) => d.required && !d.acquired).length;
    const added = downloads.get(e.workId) === e.versionId;
    const head = blocked
      ? '必需资源已下架'
      : needed
        ? '需要获取 ' + needed + ' 项资源'
        : deps.length
          ? '已检查套装资源'
          : '此模板未引用其他资源';
    const note = blocked
      ? '暂时无法应用，原桌面已保留。'
      : '云端布局与本机快照格式不同，暂不支持直接应用。可将布局文件保存到本地。';
    const resources = deps
      .map((r) => {
        const status = !r.available
          ? '已下架'
          : downloads.get(r.workId) === r.versionId
            ? '已缓存'
            : r.acquired
              ? '已获取'
              : '需获取';
        return `<div class="resource"><div class="rtype">${icon({ WIDGET: 'box', SKIN: 'skin' }[r.kind] || 'desk')}${kindNames[r.kind].replace('桌面', '')}</div>
        <div><b>${esc(r.title)}</b><small>${r.required ? '必需' : '可选'} · @${esc(r.author.handle)}</small></div>
        <div class="rstatus">${status} ${r.available ? action('查看详情', 'dependency:' + r.versionId, 'mini') : ''}</div></div>`;
      })
      .join('');
    modal(
      '桌面模板详情',
      `<div class="split asset-view"><div class="stack"><h2>${esc(e.title)}</h2>
      <div class="hub-image-frame">${picture(e.coverUrl)}</div></div><div class="stack check-assets">${row('<h3>模板资源</h3><small>共 ' + deps.length + ' 项</small>')}
      <div role="status" class="plan-note attention"><b>${head}</b><p>${note}</p></div>
      <div class="resources">${resources}</div></div></div>`,
      btn('取消', 'close') +
        (added
          ? action('导出布局文件', 'download', '', 'down')
          : blocked
            ? ''
            : action('添加到本地', 'keepTemplate', '', 'plus')) +
        '<button class="primary" disabled>暂时无法应用</button>',
      true,
    );
  }
  async function keepTemplate(item) {
    const updateProgress = (value) =>
      showInstallProgress('正在下载模板…', item.byteCount * value, item.byteCount);
    showInstallProgress('正在添加到本地模板…', 0, item.byteCount);
    try {
      if (item.dependencies.some((d) => d.required && !d.available))
        throw Error('必需资源已下架，无法添加此模板');
      if (!item.acquired || item.dependencies.some((d) => d.required && !d.acquired))
        await api.put('/me/library/' + item.workId, {
          versionId: item.versionId,
          includeRequired: true,
          shareCode: shareCode || undefined,
        });
      await api.download(item, false, updateProgress);
      showInstallProgress('正在保存模板…', item.byteCount, item.byteCount);
      if (screen?.item === item) {
        downloads.set(item.workId, item.versionId);
        await readTemplates();
        closeDialog();
      }
      hideInstallProgress();
      await refreshMe();
      hubToast('已添加到本地模板，尚未应用');
    } catch (error) {
      hideInstallProgress();
      hubToast(error.message);
    }
  }
  function detail(e, reviews) {
    const draft = reviewDraft();
    const meta = e.manifest || {};
    const specs = [
      meta.packageVersion && 'v' + meta.packageVersion,
      meta.width && meta.height && meta.width + ' × ' + meta.height,
      (e.byteCount / 1024 / 1024).toFixed(2) + ' MB',
      ...(meta.permissions || []),
    ]
      .filter(Boolean)
      .join(' · ');
    const changes = updates.get(e.workId);
    const extra = changes?.latestVersionId === e.versionId ? changes.addedPermissions : [];
    const cover = safeUrl(e.demoUrl)
      ? `<video class="cover submitted-video" src="${esc(e.demoUrl)}" poster="${esc(safeUrl(e.coverUrl))}" autoplay muted controls loop playsinline></video>`
      : picture(e.coverUrl);
    const description = workDescription.render({
      desc: e.bodyMd,
      images: e.images.map((i) => ({ ...i, url: safeUrl(i.url) })),
    });
    const isTemplate = e.kind === 'TEMPLATE';
    const bundleSection = isTemplate
      ? '<h2 class="subheading">套装内的组件</h2>' +
        remote('bundle', screen.bundle, (rows) =>
          rows.length ? cards(rows) : empty('此模板未包含组件或皮肤'),
        )
      : '';
    const isPackage = e.kind === 'WIDGET' || e.kind === 'SKIN';
    const installed = isPackage && !!e.installed;
    const acquire = e.acquired
      ? action(
          installed
            ? '已安装'
            : isPackage
              ? '安装到本地'
              : downloads.get(e.workId) === e.versionId
                ? '另存文件'
                : '下载到本机',
          'download',
          'primary',
          'down',
        ) + tag('已获取', 'check')
      : action('获取作品', 'acquire', 'primary', 'plus');
    const info = isTemplate
      ? templatePanel(e, description)
      : `<small>${typeLabel(e)} · 第 ${e.versionNo} 版</small><h1>${esc(e.title)}</h1>
      ${row(creator(e.author) + follow(e.author))}<small>${esc(specs)}</small>
      ${extra.length ? '<p>更新新增权限 · ' + esc(extra.join('、')) + '</p>' : ''}
      ${act(acquire)}${row(metrics(e) + bookmark(e), 'sep')}`;
    return (
      row(
        action('返回', 'back', 'plain', 'back') +
          act(
            action('分享', 'share', 'plain', 'share') + action('举报', 'report', 'plain', 'flag'),
          ),
        'page-title',
      ) +
      `<div class="detail-layout"><div class="wall-detail">${cover}</div><section class="stack">${info}</section></div>` +
      (isTemplate
        ? bundleSection
        : `<section class="published-description"><h2 class="subheading">作品介绍</h2><div class="work-prose">${description}</div></section>`) +
      row(
        `<h2>评价 <small>${reviews.total} · ${e.ratingCount ? e.avgStars + ' 星' : '暂无评分'}</small></h2>` +
          action(e.myStars ? e.myStars + ' 星' : '评分', 'rate', 'plain', 'star'),
        'subheading',
      ) +
      `<section class="review-editor"><textarea id="comment" rows="3" placeholder="写下你的使用感受，支持粘贴或拖入图片" maxlength="300">${esc(draft.text)}</textarea>
       <div id="review-photos" class="review-photos">${photos(draft.photos, true)}</div>
       <input id="review-files" type="file" accept="image/png,image/jpeg,image/webp" multiple hidden>
       ${row(
         act(
           action('上传图片', 'attach', 'plain', 'picture') +
             action('晒桌面', 'snapshot', 'plain', 'desk'),
         ) +
           act(
             `<small id="review-count">${draft.text.length}/300</small>` +
               action('发布', 'comment', 'primary'),
           ),
         'review-tools',
       )}</section>` +
      remote(
        'reviews',
        reviews,
        (rows) => rows.map((r) => reviewRow(r)).join('') || empty('还没有评价'),
      )
    );
  }
  async function comment(parentId) {
    const d = reviewDraft(),
      item = screen.item;
    const body = parentId ? $('#reply-text').value.trim() : d.text.trim();
    if (!body && (parentId || !d.photos.length)) throw Error('请填写评价或添加图片');
    const imageIds = [];
    if (!parentId)
      for (const image of d.photos)
        imageIds.push((image.assetId ??= await api.upload(image.file, 'REVIEW')));
    await api.post('/works/' + item.workId + '/reviews', {
      versionId: item.versionId,
      body,
      parentId,
      imageIds,
    });
    if (!parentId) {
      for (const image of d.photos) URL.revokeObjectURL(image.url);
      draftReviews.delete(item.workId);
    }
    closeDialog();
    listPages.delete('reviews');
    reload();
    hubToast('已发布');
  }
  async function replies(id, n = 0) {
    const replies = await api.get('/works/' + work + '/reviews', {
      parentId: id,
      pageSize,
      pageNo: n + 1,
    });
    listPages.set('replies', n);
    modal(
      '作者回复',
      remote('replies', replies, (rows) => rows.map((r) => reviewRow(r, true)).join('')),
    );
    dlg.dataset.parent = id;
  }
  function applyCreator() {
    modal(
      '申请创作者资格',
      `<p>创作者可以发布模板、壁纸、组件和皮肤。请发送邮件申请，并在邮件中说明：</p>
      <ol><li>申请理由</li><li>成为创作者后要做的事情</li>
      <li>你的账号${session ? ' <b translate="no">' + esc(handleFor()) + '</b>' : ''}</li></ol>
      <label>申请邮箱<input id="permalink" readonly value="${creatorEmail}"></label>`,
      btn('关闭', 'close') + action('复制邮箱', 'copyEmail', 'primary', 'copy'),
    );
  }
  async function redeem() {
    if (!session) return account.login();
    listPages.delete('codes');
    modal(
      '兑换分享码',
      '<label>粘贴分享码<input autofocus id="redeem" maxlength="64" autocomplete="off"></label><div class="error" role="alert"></div><small>查看详情后再决定是否获取。</small><div class="stack info"><b>分享码历史</b><div id="code-history"></div></div>',
      btn('取消', 'close') + btn('查看内容', 'resolve', 'primary'),
    );
    await codes(0);
  }
  async function codes(n) {
    const root = $('#code-history');
    if (!root) return;
    const data = await api.get('/me/codes', { pageNo: n + 1, pageSize: 4 });
    listPages.set('codes', n);
    root.innerHTML = remote(
      'codes',
      data,
      (rows) =>
        rows
          .map((c) =>
            row(
              c.revoked
                ? '<small>' + esc(c.code) + ' · 已撤销</small>'
                : action(esc(c.code), 'recall:' + esc(c.code), 'mini') +
                    action('撤销', 'revoke:' + esc(c.code), 'plain'),
            ),
          )
          .join('') || '<small>暂无分享记录</small>',
      4,
    );
  }
  async function resolveCode(input) {
    const code = input || $('#redeem')?.value.trim();
    if (!code || !/^[A-Za-z0-9_-]{4,64}$/.test(code)) throw Error('请输入有效的分享码');
    const item = await api.get('/codes/' + encodeURIComponent(code));
    if (page === 0 || page === 2) navigate(1);
    push(item.workId, '', code, item.versionId);
  }
  function report(type, id) {
    modal(
      '举报',
      '<label>原因<select id="reason"><option value="COPYRIGHT">侵权</option><option value="PRIVACY">侵犯隐私</option><option value="ABUSE">骚扰</option><option value="UNSAFE">不安全内容</option><option value="OTHER">其他</option></select></label><textarea id="report-detail" placeholder="补充说明" maxlength="2000"></textarea>',
      btn('取消', 'close') + action('提交举报', 'confirmReport', 'primary'),
    );
    dlg.dataset.reportType = type;
    dlg.dataset.reportId = id;
  }
  async function checkUpdate(button, result) {
    result.textContent = '正在检查更新…';
    button.disabled = true;
    try {
      const update = await api.release();
      result.textContent = update.available
        ? (update.mandatory ? '需要更新到 ' : '发现新版本 ') +
          update.versionName +
          ' ' +
          (update.notes || '')
        : '当前已是最新版本';
    } catch (e) {
      result.textContent = e.message;
    } finally {
      button.disabled = false;
      result.insertAdjacentHTML(
        'beforeend',
        ' <a href="https://github.com/AsherSu/kongdesktop/releases" target="_blank" rel="noopener">查看官方发布记录</a>',
      );
    }
  }
  async function message(id) {
    const m = await api.get('/me/messages/' + id);
    if (!m.isRead) {
      const state = await api.put('/me/messages/' + id + '/read');
      session.unreadCount = state.unreadCount;
      reload();
    }
    const link =
      m.targetType === 'WORK'
        ? action('查看作品', 'show:' + m.targetId)
        : m.targetType === 'USER'
          ? action('查看用户', 'author:' + m.targetId)
          : m.targetType === 'SDK_POST'
            ? action('查看帖子', 'sdkOpenFromMessage:' + m.targetId)
            : '';
    modal(
      '消息详情',
      `<div class="message-body"><h3>${esc(m.title)}</h3><p>${esc(m.body)}</p></div>`,
      action('删除消息', 'deleteMessage:' + id, 'remove-action', 'trash') +
        act(link + btn('完成', 'close', 'primary')),
    );
  }
  async function toggle(key, id) {
    const items = screen.items?.list || [];
    const card =
      screen.item?.workId === id
        ? screen.item
        : [...(screen.bundle?.list || []), ...items]
            .map((i) => i.card || i)
            .find((i) => i.workId === id);
    const person = screen.person || screen.item?.author || items.find((u) => u.userId === id);
    const [path, on] =
      key === 'follow'
        ? ['following', person?.following]
        : key === 'save'
          ? ['favorites', card?.available === false || card?.favorite]
          : ['likes', card?.liked];
    await (on ? api.del : api.put)('/me/' + path + '/' + id);
    if (key === 'follow') {
      await refreshMe();
      return;
    }
    if (key === 'like' && card) {
      card.liked = !card.liked;
      card.likeCount = Math.max(0, (card.likeCount || 0) + (card.liked ? 1 : -1));
      document.querySelectorAll(`[data-act="hub:like:${id}"]`).forEach((btn) => {
        btn.setAttribute('aria-pressed', String(card.liked));
        btn.setAttribute('aria-label', card.liked ? '取消点赞' : '点赞');
        const span = btn.querySelector('span');
        if (span) span.textContent = formatCount(card.likeCount);
      });
    } else if (key === 'save' && card) {
      card.favorite = !card.favorite;
      if (session && typeof session.favoriteCount === 'number')
        session.favoriteCount = Math.max(0, session.favoriteCount + (card.favorite ? 1 : -1));
      document.querySelectorAll(`[data-act="hub:save:${id}"]`).forEach((btn) => {
        btn.setAttribute('aria-pressed', String(card.favorite));
        btn.setAttribute('aria-label', card.favorite ? '取消收藏' : '收藏');
      });
    }
  }
  async function handle(key, arg) {
    if (key === 'settings') return settings();
    if (key === 'creator') return applyCreator();
    if (key === 'copyEmail') {
      $('#permalink').select();
      if (document.execCommand('copy'))
        dlg.querySelector('[data-act="hub:copyEmail"]').textContent = '已复制';
      return;
    }
    if (key.startsWith('sdk')) return sdk.handle(key, arg);
    if (!session) return account.login();
    const n = Number(arg);
    if (await studio.handle(key, arg)) return;
    switch (key) {
      case 'retry':
        return reload();
      case 'retryLayouts':
        loadTemplates();
        refreshLayouts();
        return;
      case 'logout':
        if (studio.editing()) return studio.leave(() => perform(() => handle('logout')));
        try {
          await api.logout();
        } finally {
          endSession();
        }
        return;
      case 'my':
        return navigate(4, n);
      case 'edit':
        if (page !== 4 || work || author) {
          await navigate(4);
          if (page !== 4 || work || author) return;
        }
        profileEditing = true;
        return account.edit(session, renderKeepingInput).catch((e) => {
          profileEditing = false;
          throw e;
        });
      case 'profileBack':
        profileEditing = false;
        return navigate(4);
      case 'show':
        return push(arg);
      case 'inspectTemplate':
        return inspectTemplate();
      case 'keepTemplate':
        return keepTemplate(screen.item);
      case 'openLayout': {
        const layout = savedLayouts.find((l) => l.workId === arg);
        if (layout) {
          navigate(1);
          push(layout.workId, '', '', layout.versionId);
        }
        return;
      }
      case 'deleteLayout':
        return modal(
          '删除本地模板',
          '确定移除已保存的云端布局文件吗？',
          btn('取消', 'close') + action('删除', 'removeLayout:' + arg, 'danger'),
        );
      case 'removeLayout':
        await api.removeTemplate(arg);
        await readTemplates();
        downloads.delete(arg);
        closeDialog();
        break;
      case 'dependency':
        return push(screen.item.dependencies.find((d) => d.versionId === arg).workId, '', '', arg);
      case 'author':
        return push('', arg);
      case 'userProfile': {
        const backTab = tab;
        navigate(2);
        sdk.openAuthorExternal(arg, () => navigate(4, backTab));
        return;
      }
      case 'back':
        return back();
      case 'library':
        libraryType = n;
        listPages.delete('library');
        break;
      case 'widgetCategory':
        category = arg;
        listPages.delete('works');
        break;
      case 'category':
      case 'allChildren':
        category = n;
        listPages.delete('works');
        break;
      case 'scope':
        scope = n;
        listPages.delete('works');
        break;
      case 'studio':
        query = '';
        studioTab = n;
        listPages.delete('studio');
        break;
      case 'save':
      case 'like':
      case 'follow':
        return toggle(key, arg);
      case 'read':
        session.unreadCount = (await api.put('/me/messages/read')).unreadCount;
        break;
      case 'message':
        return message(arg);
      case 'deleteMessage':
        return modal(
          '删除消息',
          '删除后无法恢复。',
          btn('取消', 'close') + action('确认删除', 'confirmDelete:' + arg, 'danger'),
        );
      case 'confirmDelete':
        session.unreadCount = (await api.del('/me/messages/' + arg)).unreadCount;
        closeDialog();
        break;
      case 'acquire':
        if (screen.item.dependencies.some((d) => d.required && !d.acquired))
          return modal(
            '获取模板',
            '同时获取此模板所需的必需资源？',
            btn('取消', 'close') + action('一起获取', 'grant', 'primary'),
          );
      case 'grant':
        await api.put('/me/library/' + work, {
          versionId: screen.item.versionId,
          includeRequired: true,
          shareCode: shareCode || undefined,
        });
        closeDialog();
        await refreshMe();
        hubToast('已加入已获取');
        return;
      case 'download': {
        const item = screen.item;
        if (item.kind === 'WIDGET' || item.kind === 'SKIN') {
          const updateProgress = (value) =>
            showInstallProgress('正在下载组件包…', item.byteCount * value, item.byteCount);
          showInstallProgress('正在下载组件包…', 0, item.byteCount);
          try {
            const file = await api.download(item, false, updateProgress);
            showInstallProgress('正在安装到本地…', item.byteCount, item.byteCount);
            const packageId = await api.installLocalAsset(item.kind, item.workId, file);
            if (packageId) {
              installedMap.set(item.workId, packageId);
              saveInstalledMap();
            }
            downloads.set(item.workId, item.versionId);
            updates.delete(item.workId);
            hideInstallProgress();
            reload();
            hubToast('已安装到本地组件');
            return;
          } catch (error) {
            hideInstallProgress();
            hubToast(error.message);
            return;
          }
        }
        if (item.kind === 'WALLPAPER') {
          const updateProgress = (value) =>
            showInstallProgress('正在下载壁纸…', item.byteCount * value, item.byteCount);
          showInstallProgress('正在下载壁纸…', 0, item.byteCount);
          try {
            const file = await api.download(item, false, updateProgress);
            showInstallProgress('正在导入壁纸…', item.byteCount, item.byteCount);
            await api.installLocalWallpaper(file, file.type, item.title);
            downloads.set(item.workId, item.versionId);
            updates.delete(item.workId);
            hideInstallProgress();
            reload();
            hubToast('已加入本地壁纸');
            return;
          } catch (error) {
            hideInstallProgress();
            hubToast(error.message);
            return;
          }
        }
        await api.download(item);
        if (item.kind === 'TEMPLATE') closeDialog();
        downloads.set(item.workId, item.versionId);
        updates.delete(item.workId);
        reload();
        hubToast('文件已校验并缓存，可从本地页面导入');
        return;
      }
      case 'rate':
        return modal(
          '为作品评分',
          act([1, 2, 3, 4, 5].map((x) => action(x + ' 星', 'stars:' + x, 'mini')).join('')),
          screen.item.myStars ? action('清除评分', 'stars:0', 'plain') : '',
        );
      case 'stars':
        await (n ? api.put('/me/ratings/' + work, { stars: n }) : api.del('/me/ratings/' + work));
        closeDialog();
        break;
      case 'attach':
        return $('#review-files').click();
      case 'snapshot':
        return screenshot();
      case 'captureMonitor': {
        const index = Number($('#screenshot-monitor')?.value),
          selection = screenshotSelection;
        if (
          !selection ||
          !Number.isInteger(index) ||
          !selection.monitors[index] ||
          selection.target !== work
        )
          throw Error('显示器选择已失效，请重新截图');
        screenshotSelection = null;
        closeDialog();
        return captureScreenshot(selection.target, selection.monitors[index].id);
      }
      case 'removePhoto':
        URL.revokeObjectURL(reviewDraft().photos.splice(n, 1)[0].url);
        return addPhotos([]);
      case 'comment':
        return comment();
      case 'reply':
        return modal(
          '回复评价',
          '<textarea id="reply-text" maxlength="2000" autofocus></textarea>',
          action('发布回复', 'postReply:' + arg, 'primary'),
        );
      case 'postReply':
        return comment(arg);
      case 'replies':
        return replies(arg);
      case 'removeReview':
        return modal(
          '删除评价',
          '确认删除这条评价？',
          btn('取消', 'close') + action('确认删除', 'deleteReview:' + arg, 'danger'),
        );
      case 'deleteReview':
        await api.del('/reviews/' + arg);
        closeDialog();
        break;
      case 'report':
        return report('VERSION', screen.item.versionId);
      case 'reportReview':
        return report('REVIEW', arg);
      case 'reportUser':
        return report('USER', arg);
      case 'confirmReport':
        await api.post('/reports', {
          targetType: dlg.dataset.reportType,
          targetId: dlg.dataset.reportId,
          reason: $('#reason').value,
          detail: $('#report-detail').value,
        });
        closeDialog();
        hubToast('举报已提交');
        return;
      case 'share': {
        const s = await api.post('/versions/' + screen.item.versionId + '/codes');
        return modal(
          '分享作品',
          `<label>分享码<input id="permalink" readonly value="${esc(s.code)}"></label>`,
          action('复制分享码', 'clipboard', 'primary', 'copy'),
        );
      }
      case 'clipboard':
        $('#permalink').select();
        if (document.execCommand('copy')) {
          closeDialog();
          hubToast('分享码已复制');
        }
        return;
      case 'recall':
        $('#redeem').value = arg;
        return;
      case 'revoke':
        await api.del('/codes/' + encodeURIComponent(arg));
        return codes(listPages.get('codes') || 0);
      default:
        return;
    }
    reload();
  }
  function turn(k, n) {
    if (k === 'codes') {
      perform(() => codes(n));
      return true;
    }
    if (k === 'replies') {
      perform(() => replies(dlg.dataset.parent, n));
      return true;
    }
    if (k === 'versions') {
      perform(() => studio.history(dlg.dataset.work, n));
      return true;
    }
    return false;
  }
  return {
    owner: () => session?.userId,
    savedLayouts: () => savedLayouts,
    layoutStatus: () => ({
      state: sessionState === 'restoring' ? 'restoring' : layoutState,
      visible: sessionState === 'restoring' ? sessionPendingVisible : layoutPendingVisible,
    }),
    sidebar,
    content,
    mountEditor,
    mountSdk: sdk.mount,
    navigate,
    explore,
    results,
    openMatch,
    settings,
    action: (k, arg) => perform(() => handle(k, arg)),
    turn,
    redeem: () => perform(redeem),
    resolveCode: () => perform(() => resolveCode()),
    checkUpdate,
    start: () => render(),
    viewState: () => ({
      detail:
        page === 0
          ? 'local'
          : page === 2
            ? sdk.view()
            : session
              ? studio.editing()
                ? 'publish'
                : profileEditing
                  ? 'profile'
                  : work || author
              : 'guest',
      scope,
      category,
      studioTab,
      libraryType,
      ...sdk.viewState(),
    }),
  };
}
