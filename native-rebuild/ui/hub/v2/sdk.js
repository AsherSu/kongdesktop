function createHubSdk({ api, action, group, portrait, login, navigate, openWork, report, me }) {
  paths.reply = 'M9 14 4 9l5-5M4 9h10a7 7 0 0 1 7 7v4';
  const download =
    'https://github.com/AsherSu/kongdesktop/releases/download/v1.0.2/KongdesktopWidgetSDK-1.0.0.zip';
  const host = window.chrome?.webview;
  const official = 'Kongdesktop 官方团队';
  const defaultGuide = {
    title: '如何使用 SDK',
    markdown:
      '## 开始使用\n\n下载 SDK 后解压，在 SDK 根目录安装依赖。\n\n```bash\nnpm ci\n```\n\n初始化组件项目，完成开发后检查并打包。\n\n```bash\nnode cli.mjs init ./my-widget dev.local.my-widget --template blank\nnode cli.mjs check ./my-widget --layout\nnode cli.mjs pack ./my-widget --out ./my-widget.kong\n```',
  };

  const meId = () => me()?.userId;
  const since = (iso) => {
    if (!iso) return '';
    const t = Date.parse(iso);
    if (Number.isNaN(t)) return '';
    const minutes = Math.floor((Date.now() - t) / 60000);
    if (minutes < 1) return '刚刚';
    if (minutes < 60) return minutes + ' 分钟前';
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return hours + ' 小时前';
    return Math.floor(hours / 24) + ' 天前';
  };
  const formatCount = (n) =>
    n == null ? '0' : n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n);
  const glyphFor = (type) => ({ component: '◷', theme: '▰', interaction: '☷' })[type] || '◉';
  const kindLabel = (kind) =>
    kind === 'tips' ? '使用技巧' : kind === 'issues' ? '问题排查' : '案例分享';
  const workKindLabel = (kind) =>
    ({ TEMPLATE: '桌面模板', WALLPAPER: '桌面壁纸', WIDGET: '桌面组件', SKIN: '皮肤' })[kind] ||
    kind ||
    '';

  function md(text) {
    if (markdown === undefined) {
      markdown = window.markdownit?.({ html: false, breaks: true, linkify: false }) || null;
      if (markdown) {
        const open =
          markdown.renderer.rules.link_open ||
          ((tokens, i, options, env, self) => self.renderToken(tokens, i, options));
        markdown.renderer.rules.link_open = (tokens, i, options, env, self) => {
          tokens[i].attrSet('target', '_blank');
          tokens[i].attrSet('rel', 'noopener');
          return open(tokens, i, options, env, self);
        };
      }
    }
    return markdown
      ? markdown.render(String(text))
      : '<p>' + esc(text).replace(/\n/g, '<br>') + '</p>';
  }
  const excerpt = (body) =>
    (body || '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '[图片]')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/[#>*`_~]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 90);

  // Server-backed caches.
  let posts = [],
    examples = [],
    myPosts = [],
    myReplies = [],
    replyMe = [];
  const authors = new Map(),
    replies = new Map(),
    authorPosts = new Map(),
    authorWorks = new Map();
  let likes = new Set(),
    saves = new Set(),
    following = new Set();
  const loaded = { feed: false, examples: false, mine: false },
    busy = { post: new Set(), author: new Set() };
  let markdown,
    guide = null,
    guideLive = false,
    guideRequest = null;

  function authorOf(u) {
    if (!u) return null;
    const id = String(u.userId);
    authors.set(id, { ...u, userId: id });
    return id;
  }
  function postItem(p) {
    const id = authorOf(p.author);
    return {
      id: p.postId,
      kind: (p.category || '').toLowerCase(),
      title: p.title,
      desc: excerpt(p.bodyMd),
      body: p.bodyMd,
      author: p.author?.nickname || '',
      authorId: id,
      mine: id != null && id === meId(),
      private: p.visibility === 'PRIVATE',
      time: since(p.createdAt),
      replies: p.replyCount || 0,
      likes: p.likeCount || 0,
      saves: p.saveCount || 0,
      solved: !!p.solved,
      liked: !!p.liked,
      saved: !!p.saved,
    };
  }
  function exampleItem(e) {
    return {
      id: e.exampleId,
      type: (e.type || '').toLowerCase(),
      title: e.title,
      desc: e.description || '',
      glyph: glyphFor((e.type || '').toLowerCase()),
      meta: e.meta || '',
      saves: e.saveCount || 0,
      body: e.bodyMd,
      liked: !!e.liked,
      saved: !!e.saved,
    };
  }
  async function fetchAll(path, params = {}) {
    const out = [],
      size = 50;
    for (let page = 1; ; page++) {
      const data = await api.get(path, { ...params, pageNo: page, pageSize: size });
      out.push(...data.list);
      if (!data.list.length || out.length >= data.total) break;
    }
    return out;
  }

  async function loadFeed() {
    if (loaded.feed) return;
    try {
      const list = await fetchAll('/sdk/posts');
      posts = list.map(postItem);
      likes = new Set(posts.filter((p) => p.liked).map((p) => p.id));
      saves = new Set(posts.filter((p) => p.saved).map((p) => p.id));
      loaded.feed = true;
    } catch (e) {
      if (sdkTab === 1) hubToast(e.message);
    }
    if (sdkTab === 1) render();
  }
  async function loadExamples() {
    if (loaded.examples) return;
    try {
      examples = (await fetchAll('/sdk/examples')).map(exampleItem);
      examples.forEach((e) => {
        if (e.liked) likes.add(e.id);
        if (e.saved) saves.add(e.id);
      });
      loaded.examples = true;
    } catch (e) {
      if (sdkTab === 2) hubToast(e.message);
    }
    if (sdkTab === 2) render();
  }
  async function loadMine() {
    if (!me() || loaded.mine) return;
    try {
      const [p, r, rm, l, s] = await Promise.all([
        fetchAll('/sdk/me/posts', { visibility: 'ALL' }),
        fetchAll('/sdk/me/replies'),
        fetchAll('/sdk/me/replied'),
        fetchAll('/sdk/me/likes'),
        fetchAll('/sdk/me/saves'),
      ]);
      myPosts = p.map(postItem).map((item) => ({ ...item, mine: true, author: '我' }));
      myReplies = r.map((x) => ({
        id: 'my-' + x.replyId,
        replyId: x.replyId,
        postId: x.postId,
        title: x.postTitle,
        text: excerpt(x.bodyMd),
        time: since(x.createdAt),
      }));
      replyMe = rm.map((x) => ({
        id: x.replyId,
        postId: x.postId,
        title: x.postTitle,
        author: x.author?.nickname || '',
        text: '回复了你：' + excerpt(x.bodyMd),
        time: since(x.createdAt),
      }));
      likes = new Set(l.map((x) => x.targetId));
      saves = new Set(s.map((x) => x.targetId));
      loaded.mine = true;
    } catch (e) {
      if (sdkTab === 3) hubToast(e.message);
    }
    if (sdkTab === 3) render();
  }
  async function loadReplies(postId) {
    const flat = [];
    async function pull(parentId) {
      const list = await fetchAll(
        '/sdk/posts/' + postId + '/replies',
        parentId ? { parentId } : {},
      );
      for (const r of list) {
        const mine = r.author?.userId != null && String(r.author.userId) === meId();
        flat.push({
          id: r.replyId,
          author: r.author?.nickname || '',
          authorId: r.author?.userId != null ? String(r.author.userId) : null,
          mine,
          time: since(r.createdAt),
          text: r.bodyMd,
          replyTo: parentId || '',
          likes: r.likeCount || 0,
          liked: !!r.liked,
        });
        await pull(r.replyId);
      }
    }
    await pull(null);
    return flat;
  }
  async function loadFollowing(userId) {
    if (!me()) return;
    try {
      const u = await api.get('/sdk/users/' + userId);
      if (u) {
        authorOf(u);
        u.following ? following.add(String(userId)) : following.delete(String(userId));
      }
    } catch {
      /* Following state stays unknown until it loads. */
    }
  }
  async function loadPost(id) {
    if (busy.post.has(id)) return;
    busy.post.add(id);
    try {
      const p = await api.get('/sdk/posts/' + id);
      const item = postItem(p);
      if (item.mine) myPosts = [item, ...myPosts.filter((x) => x.id !== id)];
      else posts = [item, ...posts.filter((x) => x.id !== id)];
      if (item.authorId && item.authorId !== meId()) await loadFollowing(item.authorId);
      replies.set(id, await loadReplies(id));
    } catch (e) {
      if (sdkDetail === id) {
        hubToast(e.message);
        sdkDetail = '';
      }
    } finally {
      busy.post.delete(id);
      render();
    }
  }
  async function loadAuthor(id) {
    if (busy.author.has(id)) return;
    busy.author.add(id);
    try {
      const [u, ps, ws] = await Promise.all([
        api.get('/sdk/users/' + id),
        fetchAll('/sdk/users/' + id + '/posts'),
        fetchAll('/sdk/users/' + id + '/works'),
      ]);
      authorOf(u);
      u.following ? following.add(id) : following.delete(id);
      authorPosts.set(id, ps.map(postItem));
      authorWorks.set(id, ws);
    } catch (e) {
      hubToast(e.message);
    } finally {
      busy.author.delete(id);
      if (sdkProfile === id) render();
    }
  }

  let sdkTab = 0,
    sdkCategory = 0,
    sdkExample = 0,
    sdkQuery = '',
    sdkExampleQuery = '',
    sdkDetail = '',
    sdkProfile = '',
    sdkCompose = false,
    sdkReplyTo = '',
    sdkReplyDraft = '';
  let sdkPage = 0,
    sdkExamplePage = 0,
    sdkMyTab = 0,
    sdkMyPage = 0,
    sdkAuthorTab = 0,
    sdkAuthorWorkType = '';
  let trail = [],
    draft = { kind: 'tips', title: '', body: '' };
  let externalAuthorBack = null;

  const isMine = (item) => item.mine || item.authorId === meId();
  const nameOf = (item) => (item.mine ? '我' : item.author || item.nickname || official);
  const handleOf = (item) => {
    if (item.mine) return me()?.handle || '';
    const a = authors.get(item.authorId);
    return a?.handle || item.handle || '';
  };
  const findItem = (id) =>
    posts.find((p) => p.id === id) ||
    examples.find((e) => e.id === id) ||
    myPosts.find((p) => p.id === id);
  function paintReaction(kind, id, on, count) {
    const sel =
      kind === 'like' ? `[data-act="hub:sdkLike:${id}"]` : `[data-act="hub:sdkSave:${id}"]`;
    document.querySelectorAll(sel).forEach((btn) => {
      if (kind === 'like') {
        btn.classList.toggle('liked', on);
        btn.setAttribute('aria-pressed', String(on));
        btn.setAttribute('aria-label', on ? '取消点赞' : '点赞');
        btn.innerHTML = icon('heart') + ' <span>' + formatCount(count) + '</span>';
      } else {
        if (!btn.classList.contains('bookmark')) btn.classList.toggle('saved', on);
        btn.setAttribute('aria-pressed', String(on));
        btn.setAttribute('aria-label', on ? '取消收藏' : '收藏');
        btn.innerHTML = btn.classList.contains('bookmark')
          ? icon('book')
          : icon('book') + ' <span>' + formatCount(count) + '</span>';
      }
    });
  }
  function pager(id, key, total, size, current) {
    const pages = Math.max(1, Math.ceil(total / size)),
      page = Math.min(current, pages - 1);
    const turn = (n, label, off) =>
      off
        ? `<button disabled>${label}</button>`
        : `<button data-act="hub:${key}:${n}">${label}</button>`;
    const numbers = Array.from({ length: pages }, (_, i) =>
      i === page ? `<button aria-current="page" disabled>${i + 1}</button>` : turn(i, i + 1),
    ).join('');
    return `<nav class="pager" id="${id}">${turn(page - 1, '上一页', page === 0)}${numbers}${turn(page + 1, '下一页', page >= pages - 1)}</nav>`;
  }
  function slice(all, size, current) {
    const page = Math.min(current, Math.max(1, Math.ceil(all.length / size)) - 1);
    return all.slice(page * size, page * size + size);
  }
  function loadingSkeleton(type = 'topics', count) {
    const block = (className) =>
      `<span class="hub-skeleton-block ${className || ''}" aria-hidden="true"></span>`;
    if (type === 'guide')
      return `<div class="hub-skeleton hub-skeleton-guide" role="status" aria-label="正在加载">${block('hub-skeleton-heading')}${block('hub-skeleton-line wide')}${block('hub-skeleton-line')}${block('hub-skeleton-line')}${block('hub-skeleton-line short')}</div>`;
    if (type === 'detail')
      return `<div class="hub-skeleton hub-skeleton-detail" role="status" aria-label="正在加载">${block('hub-skeleton-heading')}${block('hub-skeleton-line wide')}${block('hub-skeleton-line')}${block('hub-skeleton-line short')}</div>`;
    if (type === 'examples')
      return `<div class="hub-skeleton hub-skeleton-cards" role="status" aria-label="正在加载">${Array.from({ length: count || 6 }, () => `<article>${block('hub-skeleton-card-cover')}${block('hub-skeleton-heading')}${block('hub-skeleton-line short')}</article>`).join('')}</div>`;
    return `<div class="hub-skeleton hub-skeleton-rows" role="status" aria-label="正在加载">${Array.from({ length: count || 5 }, () => `<div class="hub-skeleton-row">${block('hub-skeleton-avatar small')}<div>${block('hub-skeleton-heading')}${block('hub-skeleton-line wide')}${block('hub-skeleton-line short')}</div></div>`).join('')}</div>`;
  }
  function highlight(text, q) {
    if (!q) return esc(text);
    const lower = text.toLowerCase(),
      needle = q.toLowerCase();
    let html = '',
      last = 0,
      i = lower.indexOf(needle);
    while (i >= 0) {
      html += esc(text.slice(last, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>';
      last = i + q.length;
      i = lower.indexOf(needle, last);
    }
    return html + esc(text.slice(last));
  }
  function descExcerpt(text, q) {
    if (!q) return esc(text);
    const i = text.toLowerCase().indexOf(q.toLowerCase());
    if (i < 0) return esc(text);
    const start = Math.max(0, i - 12),
      end = Math.min(text.length, i + q.length + 24);
    return (
      (start > 0 ? '…' : '') + highlight(text.slice(start, end), q) + (end < text.length ? '…' : '')
    );
  }
  function filteredTopics() {
    const q = sdkQuery.trim().toLowerCase(),
      kind = ['tips', 'issues', 'cases'][sdkCategory - 1];
    return posts.filter(
      (item) =>
        (!kind || item.kind === kind) &&
        (!q ||
          [item.title, item.desc, item.body || '', item.author]
            .join(' ')
            .toLowerCase()
            .includes(q)),
    );
  }
  function topicRow(item, q = '') {
    const liked = likes.has(item.id),
      saved = saves.has(item.id);
    return `<article class="sdk-topic"><button class="sdk-topic-main" data-act="hub:sdkOpen:${item.id}"><div class="sdk-topic-heading"><h3>${highlight(item.title, q)}</h3></div><p>${descExcerpt(item.desc, q)}</p><div class="sdk-meta"><span class="sdk-tag sdk-${item.kind}">${kindLabel(item.kind)}</span><span>${esc(nameOf(item))}</span><span class="sdk-handle">${esc(handleOf(item))}</span><span>· ${item.time}</span></div></button><div class="sdk-topic-stats"><button class="sdk-like${liked ? ' liked' : ''}" data-act="hub:sdkLike:${item.id}" aria-pressed="${liked}">${icon('heart')} <span>${formatCount(item.likes)}</span></button><button class="bookmark" data-act="hub:sdkSave:${item.id}" aria-pressed="${saved}" aria-label="${saved ? '取消收藏' : '收藏'}">${icon('book')}</button><span><b>${item.replies}</b> 回复</span></div></article>`;
  }
  function topicList() {
    if (!loaded.feed) return loadingSkeleton('topics');
    const q = sdkQuery.trim(),
      list = slice(filteredTopics(), 5, sdkPage);
    if (!list.length) return `<div class="blank">${q ? '没有匹配的主题' : '暂时还没有主题'}</div>`;
    return `<div class="sdk-topic-list">${list.map((item) => topicRow(item, q)).join('')}</div>`;
  }
  const topicPager = () => pager('sdk-pager', 'sdkPage', filteredTopics().length, 5, sdkPage);
  const guideMarkup = () => md(guide.markdown || guide.content);
  function tutorial() {
    return `<div class="sdk-single-column"><section id="sdk-tutorial-scroll" class="sdk-panel sdk-tutorial" tabindex="0" aria-label="SDK 使用教程"><article id="sdk-markdown-content" class="sdk-markdown" aria-live="polite">${guide ? guideMarkup() : loadingSkeleton('guide')}</article></section><button class="sdk-tutorial-top" data-act="hub:sdkTutorialTop" aria-label="返回教程顶部" title="返回顶部" hidden>↑</button></div>`;
  }
  function creators() {
    const categories = group(
      ['全部', '使用技巧', '问题排查', '案例分享'],
      sdkCategory,
      'sdkCategory',
      'sdk-category-filters',
    );
    return `<div class="sdk-community-layout"><section class="sdk-panel"><div class="sdk-category-nav"><div class="sdk-category-toolbar">${categories}<div class="sdk-tools sdk-topic-tools">${search('搜索帖子', 'sdk-query', sdkQuery)}</div></div></div><div class="paged sdk-paged"><div class="page-content" id="sdk-results">${topicList()}</div>${topicPager()}</div></section></div>`;
  }
  function filteredExamples() {
    const type = ['component', 'theme', 'interaction'][sdkExample - 1],
      q = sdkExampleQuery.trim().toLowerCase();
    return examples.filter(
      (item) =>
        (!type || item.type === type) &&
        (!q || [item.title, item.desc, item.meta].join(' ').toLowerCase().includes(q)),
    );
  }
  function exampleList() {
    if (!loaded.examples) return loadingSkeleton('examples');
    const list = slice(filteredExamples(), 6, sdkExamplePage);
    if (!list.length)
      return `<div class="blank">${sdkExampleQuery.trim() ? '没有匹配的示例' : '暂时还没有示例'}</div>`;
    return list
      .map(
        (item) =>
          `<article class="sdk-example" data-act="hub:sdkOpen:${item.id}" role="button" tabindex="0" aria-label="查看 ${esc(item.title)}"><div class="sdk-example-cover"><strong>${item.glyph}</strong><span>官方维护</span></div><div class="sdk-example-copy"><h3>${item.title}</h3><p>${item.desc}</p><div><small>${item.meta}</small></div></div></article>`,
      )
      .join('');
  }
  const examplePager = () =>
    pager('sdk-example-pager', 'sdkExamplePage', filteredExamples().length, 6, sdkExamplePage);
  function practices() {
    return `<section class="sdk-panel sdk-official"><div class="sdk-practice-tabs"><div class="sdk-practice-toolbar">${group(['全部', '组件', '主题', '交互'], sdkExample, 'sdkExample', 'sdk-practice-filters')}<div class="sdk-tools sdk-topic-tools">${search('搜索示例', 'sdk-example-query', sdkExampleQuery)}</div></div></div><div class="paged sdk-paged"><div class="page-content"><div class="sdk-example-grid" id="sdk-example-grid">${exampleList()}</div></div>${examplePager()}</div></section>`;
  }

  function myPostRow(p) {
    return `<article class="sdk-topic"><button class="sdk-topic-main" data-act="hub:sdkOpen:${p.id}"><div class="sdk-topic-heading"><h3>${esc(p.title)}</h3>${p.private ? `<span class="sdk-tag sdk-private-tag">仅个人查看</span>` : ''}<span class="sdk-tag sdk-${p.kind}">${kindLabel(p.kind)}</span></div><p>${esc(p.desc)}</p><div class="sdk-meta"><span>我</span><span>· ${p.time}</span></div></button><div class="sdk-topic-stats sdk-my-stats"><button class="sdk-my-action" data-act="hub:sdkMyVisibility:${p.id}">${p.private ? '设为公开' : '仅个人查看'}</button><button class="sdk-my-action sdk-my-delete" data-act="hub:sdkMyDelete:${p.id}">删除</button><span><b>${p.replies}</b> 回复</span></div></article>`;
  }
  function myReplyRow(r) {
    return `<article class="sdk-topic"><button class="sdk-topic-main" data-act="hub:sdkOpen:${r.postId}"><div class="sdk-topic-heading"><h3>${esc(r.title)}</h3></div><p>我的回复：${esc(r.text)}</p><div class="sdk-meta"><span>我</span><span>· ${r.time}</span></div></button><div class="sdk-topic-stats sdk-my-stats"><button class="sdk-my-action sdk-my-delete" data-act="hub:sdkMyReplyDelete:${r.id}">删除</button></div></article>`;
  }
  function replyMeRow(r) {
    return `<article class="sdk-topic"><button class="sdk-topic-main" data-act="hub:sdkOpen:${r.postId}"><div class="sdk-topic-heading"><h3>${esc(r.title)}</h3></div><p>${esc(r.author)}${esc(r.text)}</p><div class="sdk-meta"><span>· ${r.time}</span></div></button></article>`;
  }
  function exampleRow(e) {
    return `<article class="sdk-topic"><button class="sdk-topic-main" data-act="hub:sdkOpen:${e.id}"><div class="sdk-topic-heading"><h3>${esc(e.title)}</h3><span class="sdk-tag">官方示例</span></div><p>${esc(e.desc)}</p><div class="sdk-meta"><span>${e.meta}</span></div></button></article>`;
  }
  function myItems() {
    if (sdkMyTab === 0) return myPosts;
    if (sdkMyTab === 1) return myReplies;
    if (sdkMyTab === 2) return replyMe;
    const marked = sdkMyTab === 3 ? likes : saves;
    return [...myPosts, ...posts, ...examples].filter((item) => marked.has(item.id));
  }
  function myRow(item) {
    if (sdkMyTab === 0) return myPostRow(item);
    if (sdkMyTab === 1) return myReplyRow(item);
    if (sdkMyTab === 2) return replyMeRow(item);
    return item.type ? exampleRow(item) : topicRow(item);
  }
  function myList() {
    if (!loaded.mine) return loadingSkeleton('topics');
    const list = slice(myItems(), 5, sdkMyPage);
    if (!list.length)
      return `<div class="blank">${['还没有发布帖子', '还没有回复', '还没有人回复我', '还没有点赞的内容', '还没有收藏的内容'][sdkMyTab]}${action('去逛逛', 'sdkTab:1', 'mini')}</div>`;
    return `<div class="sdk-topic-list">${list.map(myRow).join('')}</div>`;
  }
  function mine() {
    if (!me())
      return `<section class="sdk-my-page"><div class="blank">登录后查看我的帖子、回复、点赞和收藏${action('登录 Kongdesktop', 'login', 'primary')}</div></section>`;
    const tabs = group(
      ['我的帖子', '我的回复', '回复我的', '我的点赞', '我的收藏'],
      sdkMyTab,
      'sdkMyTab',
      'sdk-category-filters',
    );
    return `<section class="sdk-my-page"><div class="sdk-my-tabbar">${tabs}</div><div class="paged sdk-paged"><div class="page-content" id="sdk-my-results">${myList()}</div>${pager('sdk-my-pager', 'sdkMyPage', myItems().length, 5, sdkMyPage)}</div></section>`;
  }
  function community() {
    const tabs = group(
      ['使用教程', '创作者交流', '最佳实践', '我的'],
      sdkTab,
      'sdkTab',
      'tabs sdk-tabs',
    );
    const tool =
      sdkTab === 0
        ? action('下载 Widget SDK', 'sdkDownload', 'primary sdk-tab-action', 'down')
        : sdkTab === 1
          ? action('＋ 发布帖子', 'sdkPublish', 'primary sdk-tab-action')
          : '';
    return (
      row('<h1>SDK 社区</h1>', 'page-title') +
      `<div class="sdk-tabbar">${tabs}${tool}</div>` +
      `<div class="sdk-stage">` +
      (sdkTab === 0
        ? tutorial()
        : sdkTab === 1
          ? creators()
          : sdkTab === 2
            ? practices()
            : mine()) +
      `</div>`
    );
  }

  function composePage() {
    const option = (kind, label) =>
      `<option value="${kind}"${draft.kind === kind ? ' selected' : ''}>${label}</option>`;
    return `<section class="sdk-compose-page"><div class="sdk-detail-top">${action('返回', 'sdkBack', 'plain sdk-back', 'back')}</div><div class="sdk-compose-card"><label>帖子分类<select id="sdk-compose-kind">${option('tips', '使用技巧') + option('issues', '问题排查') + option('cases', '案例分享')}</select></label><label>标题<input id="sdk-compose-title" maxlength=80 placeholder="输入清晰的帖子标题" value="${esc(draft.title)}"></label><label>内容<textarea id="sdk-compose-text" placeholder="支持 Markdown，描述实现过程、问题现象或解决方式">${esc(draft.body)}</textarea><small class="sdk-reply-hint">支持 Markdown</small></label><div class="sdk-compose-actions">${action('取消', 'sdkBack', 'mini')}${action('发布帖子', 'sdkSubmit', 'primary')}</div></div></section>`;
  }
  function replyHead(r) {
    return `<div class="sdk-reply-head"><strong>${esc(nameOf(r))}</strong><small class="sdk-reply-handle">${esc(handleOf(r))}</small><small>${r.time}</small><button class="sdk-reply-like${r.liked ? ' liked' : ''}" data-act="hub:sdkReplyLike:${r.id}" aria-pressed="${r.liked}" aria-label="点赞">${icon('heart')} <span>${formatCount(r.likes)}</span></button>${r.mine ? `<button class="sdk-reply-action sdk-reply-delete" data-act="hub:sdkReplyDelete:${r.id}">删除</button>` : ''}<button class="sdk-reply-action" data-act="hub:sdkReplyTo:${r.id}">回复</button></div>`;
  }
  function repliesHTML(list) {
    return list
      .filter((r) => r.replyTo === '')
      .map((top) => {
        const chain = [];
        const walk = (parent) =>
          list
            .filter((r) => r.replyTo === parent)
            .forEach((r) => {
              chain.push(r);
              walk(r.id);
            });
        walk(top.id);
        const sub = chain
          .map((r) => {
            const parent = list.find((p) => p.id === r.replyTo);
            const prefix =
              parent && parent.replyTo !== ''
                ? `<span class="sdk-reply-to">${icon('reply')}回复 <b>@${esc(nameOf(parent))}</b></span> `
                : '';
            return `<div class="sdk-reply sdk-reply-sub">${replyHead(r)}<div class="sdk-reply-text">${prefix}${md(r.text)}</div></div>`;
          })
          .join('');
        return `<div class="sdk-reply">${replyHead(top)}<div class="sdk-reply-text">${md(top.text)}</div>${sub ? `<div class="sdk-reply-thread">${sub}</div>` : ''}</div>`;
      })
      .join('');
  }
  const followButton = (item) => {
    const id = item.authorId;
    if (!id || id === meId()) return '';
    const on = following.has(id);
    return action(
      on ? '已关注' : '关注',
      'sdkFollow:' + id,
      on ? 'mini quiet' : 'mini',
      on ? 'check' : 'plus',
    );
  };
  function detailPage() {
    const post = posts.find((p) => p.id === sdkDetail) || myPosts.find((p) => p.id === sdkDetail);
    const example = post ? null : examples.find((e) => e.id === sdkDetail);
    if (!post && !example)
      return `<section class="sdk-detail-page"><div class="sdk-detail-top">${action('返回', 'sdkBack', 'plain sdk-back', 'back')}</div>${loadingSkeleton('detail')}</section>`;
    const item = post || example,
      list = replies.get(sdkDetail) || [];
    const liked = likes.has(sdkDetail),
      saved = saves.has(sdkDetail);
    const likeCount = item.likes != null ? item.likes : liked ? 1 : 0;
    const saveCount = item.saves != null ? item.saves : saved ? 1 : 0;
    const likeText = formatCount(likeCount);
    const saveText = formatCount(saveCount);
    const target = sdkReplyTo ? list.find((r) => r.id === sdkReplyTo) : null;
    const targetName = target ? nameOf(target) : '';
    const body = item.body ? md(item.body) : `<p>${esc(item.desc)}</p>`;
    const author = post ? authors.get(item.authorId) : null;
    return `<section class="sdk-detail-page"><div class="sdk-detail-top">${action('返回', 'sdkBack', 'plain sdk-back', 'back')}<div class="sdk-detail-actions">${action('分享', 'sdkShare', 'plain', 'share')}${action('举报', 'sdkReport', 'plain', 'flag')}</div></div><article class="sdk-post-card"><div class="sdk-post-label"><span class="sdk-tag">${post ? kindLabel(post.kind) : '最佳实践'}</span>${post?.private ? '<span class="sdk-tag sdk-private-tag">仅个人查看</span>' : ''}</div><h1>${esc(item.title)}</h1><div class="sdk-post-author">${post ? `<button class="sdk-author-link" data-act="hub:sdkAuthor:${esc(item.authorId)}"><span class="sdk-author-dot"></span><span class="sdk-author-name"><strong>${esc(nameOf(item))}</strong><small class="sdk-author-handle">${esc(handleOf(item))}</small></span></button>` : `<span class="sdk-author-name"><strong>${esc(official)}</strong></span>`}<span class="sdk-author-time">· ${post ? post.time : '最佳实践'}</span>${post && author && !isMine(item) ? followButton(item) : ''}</div><div class="sdk-post-body">${body}</div><div class="sdk-post-footer"><span>${likeText} 个赞同</span><span>${list.length} 条回复</span><div class="sdk-post-actions"><button class="sdk-like${liked ? ' liked' : ''}" data-act="hub:sdkLike:${sdkDetail}" aria-pressed="${liked}" aria-label="点赞" title="点赞">${icon('heart')} ${likeText}</button><button class="sdk-like${saved ? ' saved' : ''}" data-act="hub:sdkSave:${sdkDetail}" aria-pressed="${saved}" aria-label="收藏" title="收藏">${icon('book')} ${saveText}</button></div></div></article><section class="sdk-replies"><div class="sdk-replies-head"><h2>回复 ${list.length}</h2><span>按最新回复排序</span></div>${repliesHTML(list)}<div class="sdk-reply-box">${target ? `<div class="sdk-reply-target"><span>回复 @${esc(targetName)}</span><button class="sdk-reply-cancel" data-act="hub:sdkReplyTo:">取消</button></div>` : ''}<textarea id="sdk-reply-text" placeholder="${target ? '回复 ' + esc(targetName) + '…' : me() ? '回复这个主题' : '登录后回复这个主题'}">${esc(sdkReplyDraft)}</textarea><small class="sdk-reply-hint">支持 Markdown</small><div>${me() ? action('发布回复', 'sdkSubmitReply', 'primary') : action('登录后参与', 'login', 'primary')}</div></div></section></section>`;
  }

  function authorWorkCard(item) {
    const cover = item.coverUrl || '';
    return `<article><button class="artwork" data-act="hub:sdkShowWork:${item.workId}" aria-label="查看${esc(item.title)}">${cover ? `<img class="cover" src="${esc(cover)}" alt="">` : `<span class="cover package-icon">${icon('box')}</span>`}</button><div class="work-heading"><button class="work-title">${esc(item.title)}</button></div><div class="work-meta"><small>${esc(item.author?.nickname || '')} · ${esc(workKindLabel(item.kind))}</small><div class="stats"><span title="下载量">${icon('down')}${item.downloads || 0}</span><span title="点赞">${icon('heart')}${item.likeCount || 0}</span></div></div></article>`;
  }
  function authorPostsPage(id) {
    const all = authorPosts.get(id) || [],
      draw = (item) => (item.mine ? myPostRow(item) : topicRow(item));
    return all.length
      ? `<div class="sdk-topic-list">${all.map(draw).join('')}</div>`
      : '<div class="blank">暂无帖子</div>';
  }
  function authorWorksPage(id) {
    const all = authorWorks.get(id) || [];
    const options = [
      ['', '全部'],
      ['TEMPLATE', '模板'],
      ['WALLPAPER', '壁纸'],
      ['WIDGET', '组件'],
      ['SKIN', '皮肤'],
    ]
      .map(
        ([v, label]) =>
          `<button data-act="hub:sdkAuthorWorkType:${v}" aria-pressed="${sdkAuthorWorkType === v}">${label}</button>`,
      )
      .join('');
    const filtered = all.filter((item) => !sdkAuthorWorkType || item.kind === sdkAuthorWorkType);
    return (
      `<nav class="subfilters" aria-label="作品类型">${options}</nav>` +
      (filtered.length
        ? `<div class="works">${filtered.map(authorWorkCard).join('')}</div>`
        : '<div class="blank">暂无公开作品</div>')
    );
  }
  function authorPage() {
    const id = sdkProfile,
      u = authors.get(id);
    const name = u?.nickname || '作者',
      self = id === meId();
    const bio = u?.bio || (self ? me()?.bio || '我的个人主页' : '桌面创作者 · 分享 SDK 使用心得');
    const facts = [
      u?.postCount != null ? u.postCount + ' 帖子' : '',
      u?.workCount != null ? u.workCount + ' 作品' : '',
      u?.followingCount != null ? u.followingCount + ' 关注' : '',
      u?.followerCount != null ? u.followerCount + ' 粉丝' : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const handleLine = [u?.handle ? '@' + u.handle : '', facts].filter(Boolean).join(' · ');
    const tabs = group(
      ['他的帖子', '他的创作'],
      sdkAuthorTab,
      'sdkAuthorTab',
      'sdk-category-filters',
    );
    return `<section class="sdk-author-page"><div class="sdk-detail-top">${action('返回', 'sdkAuthorBack', 'plain sdk-back', 'back')}</div><div class="sdk-author-profile">${portrait(u || { nickname: name })}<div class="sdk-author-profile-id"><h1>${esc(name)}</h1><small>${esc(handleLine)}</small><p>${esc(bio)}</p></div>${self ? '' : `<div class="sdk-author-follow">${followButton({ authorId: id })}${action('举报', 'sdkReportUser', 'mini', 'flag')}</div>`}</div><div class="sdk-author-tabbar">${tabs}</div>${sdkAuthorTab === 0 ? authorPostsPage(id) : authorWorksPage(id)}</section>`;
  }

  function content() {
    if (sdkCompose) return composePage();
    if (sdkProfile) return me() ? authorPage() : community();
    return sdkDetail ? detailPage() : community();
  }
  function mount() {
    const scroll = $('#sdk-tutorial-scroll'),
      top = $('.sdk-tutorial-top');
    if (scroll && top && !scroll.dataset.scrollReady) {
      scroll.dataset.scrollReady = '1';
      scroll.addEventListener(
        'scroll',
        () => {
          top.hidden = scroll.scrollTop <= 0;
        },
        { passive: true },
      );
    }
    if (!$('#sdk-markdown-content') || guideLive || guideRequest) return;
    guideRequest = api
      .get('/sdk-guide')
      .then(
        (data) => {
          if (data?.markdown || data?.content) {
            guide = data;
            guideLive = true;
          } else guide = defaultGuide;
        },
        () => {
          guide ||= defaultGuide;
        },
      )
      .finally(() => {
        guideRequest = null;
        const node = $('#sdk-markdown-content');
        if (node) node.innerHTML = guideMarkup();
      });
    if (!loaded.feed && (sdkTab === 1 || sdkDetail)) loadFeed();
    if (!loaded.examples && (sdkTab === 2 || sdkDetail)) loadExamples();
    if (me() && !loaded.mine && sdkTab === 3) loadMine();
  }
  const view = () =>
    sdkCompose
      ? 'sdk-compose'
      : sdkProfile
        ? 'sdk-author:' + sdkProfile + ':' + sdkAuthorTab + ':' + sdkAuthorWorkType
        : sdkDetail
          ? 'sdk-post:' + sdkDetail
          : 'sdk:' + sdkTab + ':' + sdkCategory + ':' + sdkExample + ':' + sdkMyTab;
  function show(y = 0) {
    render();
    window.scrollTo(0, y);
  }
  function enter(next) {
    trail.push({ detail: sdkDetail, profile: sdkProfile, y: scrollY });
    sdkCompose = false;
    sdkReplyTo = '';
    sdkReplyDraft = '';
    ({ detail: sdkDetail = sdkDetail, profile: sdkProfile = '' } = next);
    show();
  }
  function leave() {
    const prev = trail.pop() || { detail: '', profile: '', y: 0 };
    sdkDetail = prev.detail;
    sdkProfile = prev.profile;
    sdkCompose = false;
    sdkReplyTo = '';
    sdkReplyDraft = '';
    show(prev.y);
  }
  function home() {
    trail = [];
    sdkDetail = sdkProfile = '';
    sdkCompose = false;
    sdkReplyTo = '';
    sdkReplyDraft = '';
    externalAuthorBack = null;
  }
  function downloadSdk() {
    if (host) host.postMessage('hub-link:sdk');
    else window.open(download, '_blank', 'noopener');
  }
  function open(id) {
    if (id === 'official') return;
    closeDialog();
    enter({ detail: id });
    if (examples.some((e) => e.id === id)) return;
    if (posts.some((p) => p.id === id) || myPosts.some((p) => p.id === id)) {
      loadPost(id);
      return;
    }
    loadPost(id);
  }
  const confirmDelete = (title, body, key) =>
    modal(
      title,
      `<p>${body}</p>`,
      btn('取消', 'close', 'mini') + action('删除', key, 'remove-confirm', 'trash'),
    );

  function handle(key, arg) {
    const n = Number(arg);
    switch (key) {
      case 'sdkDownload':
        return downloadSdk();
      case 'sdkTutorialTop':
        return $('#sdk-tutorial-scroll')?.scrollTo({ top: 0 });
      case 'sdkTab':
        home();
        sdkTab = n;
        sdkCategory = sdkExample = sdkPage = sdkExamplePage = sdkMyTab = sdkMyPage = 0;
        if (n === 1 && !loaded.feed) loadFeed();
        if (n === 2 && !loaded.examples) loadExamples();
        if (n === 3 && me() && !loaded.mine) loadMine();
        return render();
      case 'sdkCategory':
        sdkCategory = n;
        sdkPage = 0;
        return render();
      case 'sdkPage':
        sdkPage = n;
        return render();
      case 'sdkExample':
        sdkExample = n;
        sdkExamplePage = 0;
        return render();
      case 'sdkExamplePage':
        sdkExamplePage = n;
        return render();
      case 'sdkMyTab':
        sdkMyTab = n;
        sdkMyPage = 0;
        if (!loaded.mine) loadMine();
        return render();
      case 'sdkMyPage':
        sdkMyPage = n;
        return render();
      case 'sdkOpen':
        return open(arg);
      case 'sdkOpenFromMessage':
        if (!/^[0-9a-fA-F-]{36}$/.test(arg)) return hubToast('内容不存在或已删除');
        navigate(2);
        sdkTab = 1;
        sdkCategory = sdkMyTab = sdkPage = sdkMyPage = 0;
        return open(arg);
      case 'sdkBack':
        return leave();
      case 'sdkAuthorBack':
        if (externalAuthorBack) {
          const back = externalAuthorBack;
          externalAuthorBack = null;
          back();
          return;
        }
        return leave();
      case 'sdkShare':
        return hubToast('详情链接已复制');
      case 'sdkReport':
        if (!me()) return login();
        return report('POST', sdkDetail);
      case 'sdkReportUser':
        if (!me()) return login();
        return report('USER', sdkProfile);
      case 'sdkReplyTo':
        sdkReplyTo = arg || '';
        return render();
      case 'sdkAuthorTab':
        sdkAuthorTab = n;
        sdkAuthorWorkType = '';
        return render();
      case 'sdkAuthorWorkType':
        sdkAuthorWorkType = arg;
        return render();
      case 'sdkShowWork':
        return openWork(arg);
    }
    if (!me()) return login();
    switch (key) {
      case 'sdkPublish':
        trail.push({ detail: sdkDetail, profile: sdkProfile, y: scrollY });
        sdkCompose = true;
        return show();
      case 'sdkSubmit':
        return submitPost();
      case 'sdkLike':
        return toggleReaction('like', arg);
      case 'sdkSave':
        return toggleReaction('save', arg);
      case 'sdkFollow':
        return followUser(arg);
      case 'sdkAuthor': {
        if (!arg) return;
        sdkAuthorTab = 0;
        sdkAuthorWorkType = '';
        externalAuthorBack = null;
        enter({ profile: arg });
        if (!authorPosts.has(arg) || !authors.has(arg)) loadAuthor(arg);
        return;
      }
      case 'sdkSubmitReply':
        return submitReply();
      case 'sdkReplyLike':
        return toggleReplyLike(arg);
      case 'sdkReplyDelete':
        return confirmDelete(
          '删除这条回复？',
          '确定删除这条回复吗？删除后无法恢复。',
          'sdkReplyDeleteConfirm:' + arg,
        );
      case 'sdkReplyDeleteConfirm':
        return deleteReply(arg);
      case 'sdkMyVisibility':
        return myVisibility(arg);
      case 'sdkMyDelete':
        return confirmDelete(
          '删除这条帖子？',
          `确定删除「${esc(myPosts.find((item) => item.id === arg)?.title || '')}」吗？删除后无法恢复。`,
          'sdkMyDeleteConfirm:' + arg,
        );
      case 'sdkMyDeleteConfirm':
        return myDelete(arg);
      case 'sdkMyReplyDelete':
        return confirmDelete(
          '删除这条回复？',
          '确定删除这条回复吗？删除后无法恢复。',
          'sdkMyReplyDeleteConfirm:' + arg,
        );
      case 'sdkMyReplyDeleteConfirm':
        return deleteMyReply(arg);
    }
  }

  async function submitPost() {
    const title = draft.title.trim(),
      body = draft.body.trim();
    if (!title || !body) return hubToast('请填写标题和内容');
    const kind = { tips: 'TIPS', issues: 'ISSUES', cases: 'CASES' }[draft.kind];
    await api.post('/sdk/posts', { category: kind, title, bodyMd: body, visibility: 'PUBLIC' });
    draft = { kind: 'tips', title: '', body: '' };
    home();
    sdkTab = 1;
    sdkCategory = sdkPage = 0;
    sdkQuery = '';
    loaded.feed = false;
    await loadFeed();
    show();
    hubToast('帖子已发布');
  }
  async function toggleReaction(kind, id) {
    const marked = kind === 'like' ? likes : saves;
    const base = examples.some((e) => e.id === id) ? '/sdk/examples' : '/sdk/posts';
    const on = marked.has(id);
    if (on) await api.del(base + '/' + id + '/' + kind);
    else await api.put(base + '/' + id + '/' + kind);
    const item = findItem(id);
    if (kind === 'like') {
      on ? likes.delete(id) : likes.add(id);
      if (item && item.likes != null) item.likes = Math.max(0, item.likes + (on ? -1 : 1));
    } else {
      on ? saves.delete(id) : saves.add(id);
      if (item && item.saves != null) item.saves = Math.max(0, item.saves + (on ? -1 : 1));
    }
    const nowOn = kind === 'like' ? likes.has(id) : saves.has(id);
    const count =
      kind === 'like' ? (item?.likes ?? (nowOn ? 1 : 0)) : (item?.saves ?? (nowOn ? 1 : 0));
    paintReaction(kind, id, nowOn, count);
  }
  async function toggleReplyLike(replyId) {
    const postId = [...replies.entries()].find(([, list]) =>
      list.some((r) => r.id === replyId),
    )?.[0];
    if (!postId) return;
    const node = replies.get(postId).find((r) => r.id === replyId);
    if (!node) return;
    if (node.liked) await api.del('/sdk/replies/' + replyId + '/like');
    else await api.put('/sdk/replies/' + replyId + '/like');
    node.liked = !node.liked;
    node.likes = Math.max(0, node.likes + (node.liked ? 1 : -1));
    document.querySelectorAll(`[data-act="hub:sdkReplyLike:${replyId}"]`).forEach((btn) => {
      btn.classList.toggle('liked', node.liked);
      btn.setAttribute('aria-pressed', String(node.liked));
      btn.innerHTML = icon('heart') + ' <span>' + formatCount(node.likes) + '</span>';
    });
  }
  async function followUser(id) {
    if (following.has(id)) await api.del('/sdk/users/' + id + '/follow');
    else await api.put('/sdk/users/' + id + '/follow');
    following.has(id) ? following.delete(id) : following.add(id);
    if (authors.has(id)) {
      const u = authors.get(id);
      u.following = following.has(id);
    }
    render();
  }
  async function submitReply() {
    const text = sdkReplyDraft.trim();
    if (!text) return hubToast('请输入回复内容');
    await api.post('/sdk/posts/' + sdkDetail + '/replies', {
      bodyMd: text,
      parentId: sdkReplyTo || undefined,
    });
    sdkReplyDraft = sdkReplyTo = '';
    busy.post.delete(sdkDetail);
    await loadPost(sdkDetail);
    render();
    hubToast('回复已发布');
  }
  async function deleteReply(replyId) {
    await api.del('/sdk/replies/' + replyId);
    const postId = [...replies.entries()].find(([, list]) =>
      list.some((r) => r.id === replyId),
    )?.[0];
    if (postId) {
      replies.delete(postId);
      busy.post.delete(postId);
      await loadPost(postId);
    }
    closeDialog();
    render();
    hubToast('回复已删除');
  }
  async function deleteMyReply(id) {
    const reply = myReplies.find((item) => item.id === id);
    if (reply?.replyId) await api.del('/sdk/replies/' + reply.replyId);
    loaded.mine = false;
    await loadMine();
    closeDialog();
    render();
    hubToast('回复已删除');
  }
  async function myVisibility(id) {
    const p = myPosts.find((item) => item.id === id);
    if (!p) return;
    await api.put('/sdk/posts/' + id + '/visibility', {
      visibility: p.private ? 'PUBLIC' : 'PRIVATE',
    });
    loaded.mine = false;
    await loadMine();
    loaded.feed = false;
    await loadFeed();
    render();
    hubToast(p.private ? '已设为公开' : '已设为仅个人查看');
  }
  async function myDelete(id) {
    await api.del('/sdk/posts/' + id);
    loaded.mine = false;
    await loadMine();
    loaded.feed = false;
    await loadFeed();
    if (sdkDetail === id) sdkDetail = '';
    closeDialog();
    render();
    hubToast('帖子已删除');
  }

  main.addEventListener('input', (event) => {
    const field = event.target;
    if (field.id === 'sdk-query') {
      sdkQuery = field.value;
      sdkPage = 0;
      const results = $('#sdk-results'),
        nav = $('#sdk-pager');
      if (results) results.innerHTML = topicList();
      if (nav) nav.outerHTML = topicPager();
    } else if (field.id === 'sdk-example-query') {
      sdkExampleQuery = field.value;
      sdkExamplePage = 0;
      const grid = $('#sdk-example-grid'),
        nav = $('#sdk-example-pager');
      if (grid) grid.innerHTML = exampleList();
      if (nav) nav.outerHTML = examplePager();
    } else if (field.id === 'sdk-reply-text') sdkReplyDraft = field.value;
    else if (field.id === 'sdk-compose-kind') draft.kind = field.value;
    else if (field.id === 'sdk-compose-title') draft.title = field.value;
    else if (field.id === 'sdk-compose-text') draft.body = field.value;
  });
  main.addEventListener('keydown', (event) => {
    if ((event.key === 'Enter' || event.key === ' ') && event.target.matches?.('.sdk-example')) {
      event.preventDefault();
      event.target.click();
    }
  });
  function openAuthorView(id) {
    sdkCompose = false;
    sdkReplyTo = '';
    sdkReplyDraft = '';
    sdkDetail = '';
    sdkProfile = id;
    sdkAuthorTab = 0;
    sdkAuthorWorkType = '';
    if (!authors.has(id)) loadAuthor(id);
    render();
  }
  return {
    content,
    mount,
    handle,
    view,
    home,
    viewState: () => ({
      sdkTab,
      sdkCategory,
      sdkExample,
      sdkMyTab,
      sdkAuthorTab,
      sdkAuthorWorkType,
      sdkDetail,
      sdkProfile,
      sdkCompose,
    }),
    profile: () => sdkProfile,
    openAuthor: openAuthorView,
    openAuthorExternal: (id, onBack) => {
      externalAuthorBack = onBack;
      openAuthorView(id);
    },
  };
}
