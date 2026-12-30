// Covers are self-contained thumbnails. The original file and its path never
// cross the WebView bridge.
export const defaultTemplateCover = 'assets/desktop-cover.svg';
const webp = 'data:image/webp;base64,';
export const validCover = (value) =>
  typeof value === 'string' &&
  value.length <= webp.length + 1024 * 1024 &&
  (value.length - webp.length) % 4 === 0 &&
  /^data:image\/webp;base64,UklGR[A-Za-z0-9+/]+={0,2}$/.test(value);

export async function readCover(file) {
  if (
    !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
    !file.size ||
    file.size > 100 * 1024 * 1024
  )
    throw new Error();
  const bmp = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 405;
  try {
    const scale = Math.max(canvas.width / bmp.width, canvas.height / bmp.height);
    const w = bmp.width * scale,
      h = bmp.height * scale;
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(bmp, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
  } finally {
    bmp.close();
  }
  const cover = canvas.toDataURL('image/webp', 0.83);
  if (!validCover(cover)) throw new Error();
  return cover;
}
