// WebView2 blocks secondary windows. Keep local notices readable without
// navigating away from the current draft, settings page or signed-in account.
(() => {
  const bridge = window.chrome?.webview;
  if (!bridge) return;
  bridge.addEventListener('message', ({ data }) => {
    if (data?.type === 'hub-system-frame' && data.version === 1) {
      document.documentElement.setAttribute('data-system-frame', '');
      return;
    }
  });
  const links = new Map([
    ['https://github.com/AsherSu', 'author'],
    ['https://github.com/AsherSu/kongdesktop/releases', 'releases'],
    ['https://www.lumedesktop.com/bugs.html', 'help'],
  ]);
  const documents = new Set(['LICENSE', 'THIRD-PARTY.md', 'README.md']);
  document.addEventListener('click', async (event) => {
    const a = event.target.closest('a[target="_blank"]');
    if (!a) return;
    const url = new URL(a.href);
    const name = url.pathname.slice(1);
    if (url.origin !== location.origin || !documents.has(name)) {
      event.preventDefault();
      const id = links.get(url.href);
      if (id && event.isTrusted) bridge.postMessage('hub-link:' + id);
      return;
    }
    event.preventDefault();
    const panel = document.createElement('dialog');
    panel.setAttribute('aria-label', name);
    panel.innerHTML =
      '<button type="button" autofocus>关闭</button><pre style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:65vh;overflow:auto"></pre>';
    panel.querySelector('button').onclick = () => panel.close();
    panel.addEventListener('close', () => panel.remove(), { once: true });
    document.body.append(panel);
    panel.showModal();
    const text = panel.querySelector('pre');
    try {
      const response = await fetch('mock-hub/' + name + '.txt');
      if (!response.ok) throw new Error();
      text.textContent = await response.text();
    } catch {
      text.textContent = '文档加载失败，请检查本地资源。';
    }
  });
  import('../hub/native-local.js')
    .then(({ attach }) => {
      attach(bridge);
      bridge.postMessage('v1|ready');
    })
    .catch((error) => {
      console.error(error);
      document.querySelector('main').textContent = '本地管理模块加载失败，请检查客户端文件。';
      bridge.postMessage('v1|ready');
    });
})();
