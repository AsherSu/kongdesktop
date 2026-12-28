import {h, icon, heading} from './view.js';

const sdkDownload = 'https://github.com/AsherSu/kongdesktop/releases/download/v1.0.2/KongdesktopWidgetSDK-1.0.0.zip';
const fallbackGuide = {
  title: '如何使用 SDK',
  markdown: '## 开始使用\n\n下载 SDK 后解压，在 SDK 根目录安装依赖。\n\n```bash\nnpm ci\n```\n\n初始化组件项目，开发完成后检查并打包。\n\n```bash\nnode cli.mjs init ./my-widget dev.local.my-widget --template blank\nnode cli.mjs check ./my-widget --layout\nnode cli.mjs pack ./my-widget --out ./my-widget.kong\n```'
};

function guideHtml(value) {
  const guide = value && typeof value === 'object' ? value : fallbackGuide;
  const md = window.markdownit?.({html: false, breaks: true, linkify: false});
  const body = String(guide.markdown || fallbackGuide.markdown);
  const html = md ? md.render(body) : `<p>${h(body).replace(/\\n/g, '<br>')}</p>`;
  return `<section class="hb-generator-simple hb-scroll">
    <article class="hb-generator-intro"><span class="hb-kicker">KONGDESKTOP WIDGET SDK</span><h2>${h(guide.title || fallbackGuide.title)}</h2>
      <p>下载 SDK，按照使用说明创建并打包桌面组件。</p>
      <a class="hb-primary hb-button-link" href="${sdkDownload}" download="KongdesktopWidgetSDK-1.0.0.zip">${icon('down')}下载 Widget SDK</a>
    </article>
    <article class="hb-generator-guide hb-md">${html}</article>
  </section>`;
}

export function generatorPage(guide) {
  return heading('生成组件') + guideHtml(guide);
}
