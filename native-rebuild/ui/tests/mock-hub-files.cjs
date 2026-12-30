const fs = require('node:fs'),
  path = require('node:path');

// Disposable local files, including a real, short, silent WebM.
module.exports = async (kind, page, design) => {
  if (kind === 'png')
    return {
      name: 'cover.png',
      mimeType: 'image/png',
      buffer: fs.readFileSync(path.join(design, 'components.png')),
    };
  if (kind === 'video') {
    const bytes = await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 180;
      const context = canvas.getContext('2d'),
        stream = canvas.captureStream(10);
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' });
      const result = new Promise(
        (resolve) =>
          (recorder.ondataavailable = async (e) =>
            resolve([...new Uint8Array(await e.data.arrayBuffer())])),
      );
      recorder.start();
      for (let i = 0; i < 10; i++) {
        context.fillStyle = '#476589';
        context.fillRect(0, 0, 320, 180);
        context.fillStyle = 'white';
        context.font = '24px sans-serif';
        context.fillText('Kongdesktop', 85, 98);
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      recorder.stop();
      stream.getTracks().forEach((track) => track.stop());
      return result;
    });
    return { name: 'demo.webm', mimeType: 'video/webm', buffer: Buffer.from(bytes) };
  }
  const manifest = {
    apiVersion: 2,
    id: 'test.hub',
    name: '离线测试组件',
    version: '1.0.0',
    kind: 'widget',
    entry: 'widget.tsx',
    permissions: ['weather.read'],
  };
  const pack = {
    manifest,
    script: '// mock',
    settings: {
      version: 1,
      groups: [
        {
          title: '外观',
          fields: [
            { key: 'enabled', type: 'boolean', label: '显示标题', default: true },
            { key: 'title', type: 'string', label: '标题', default: '计时', maxLength: 20 },
          ],
        },
      ],
    },
  };
  if (kind === 'skin') {
    Object.assign(manifest, {
      kind: 'theme',
      entry: 'theme.json',
      slot: 'dock.theme@1',
      permissions: [],
      name: '浅湾',
    });
    pack.theme = { background: '#152337', accent: '#65E6CE', opacity: 85, radius: 24 };
    delete pack.script;
    delete pack.settings;
  }
  return {
    name: 'test.kong',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(kind === 'invalid' ? {} : pack)),
  };
};
