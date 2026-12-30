import { validDetails } from './template-details.js';
import { defaultTemplateCover, readCover, validCover } from './cover-image.js';
import { validEdits } from './editor/parameters.js';
import { t } from './localization.js';
import { escapeHTML as h } from './dom.js';
import { animateDialog, closeDialog } from './page-motion.js';

const validId = (id) => typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id);
export const localWallpaperId = (id) =>
  typeof id === 'string' && /^custom-[a-zA-Z0-9_-]{1,89}$/.test(id);
export function validTemplateCommand(action, fields) {
  const keys = Object.keys(fields);
  if (action === 'customize')
    return (
      keys.length === 5 &&
      validId(fields.id) &&
      typeof fields.apply === 'boolean' &&
      typeof fields.name === 'string' &&
      fields.name.trim().length > 0 &&
      fields.name.length <= 60 &&
      validEdits(fields.changes, fields.papers)
    );
  if (action === 'save')
    return (
      keys.length ===
        2 +
          Number(Object.hasOwn(fields, 'cover')) +
          Number(Object.hasOwn(fields, 'systemWallpaper')) &&
      (!Object.hasOwn(fields, 'systemWallpaper') || typeof fields.systemWallpaper === 'boolean') &&
      (!Object.hasOwn(fields, 'cover') || validCover(fields.cover)) &&
      typeof fields.name === 'string' &&
      fields.name.trim().length > 0 &&
      fields.name.length <= 60 &&
      typeof fields.todos === 'boolean'
    );
  if (['delete', 'apply'].includes(action)) return keys.length === 1 && validId(fields.id);
  return keys.length === 0 && ['list', 'undo'].includes(action);
}
export function validTemplateState(m) {
  return (
    Object.keys(m).every((key) =>
      ['version', 'type', 'items', 'activeId', 'createdId', 'notice', 'reopen', 'undo'].includes(
        key,
      ),
    ) &&
    (m.activeId === undefined || m.activeId === '' || validId(m.activeId)) &&
    (m.createdId === undefined || m.createdId === '' || validId(m.createdId)) &&
    typeof m.notice === 'string' &&
    typeof m.reopen === 'boolean' &&
    typeof m.undo === 'boolean' &&
    Array.isArray(m.items) &&
    m.items.every(
      (item) =>
        item &&
        validId(item.id) &&
        typeof item.name === 'string' &&
        typeof item.todos === 'boolean' &&
        Number.isSafeInteger(item.count) &&
        item.count >= 0 &&
        (item.cover === undefined || validCover(item.cover)) &&
        (item.details === undefined || validDetails(item.details)),
    )
  );
}
export function templatePanel({ items = [], undo = false } = {}) {
  const button = (action, label) =>
    `<button type="button" data-template-action="${action}">${label}</button>`;
  return `<div class="desktop-templates" data-template-panel>
    <div class="template-bar">
      ${undo ? button('undo', t('撤销上次应用', 'Undo last apply')) : ''}
      ${button('save', t('＋ 保存当前桌面', '＋ Save desktop'))}
    </div>
  </div>`;
}

export function deleteTemplateDialog(item, send, { active = false } = {}) {
  if (!item || document.querySelector('[data-template-delete-dialog]')) return;
  const opener = document.activeElement;
  const dialog = document.createElement('dialog');
  dialog.className = 'template-dialog template-delete-dialog';
  dialog.dataset.templateDeleteDialog = '';
  dialog.setAttribute('aria-labelledby', 'template-delete-title');
  dialog.setAttribute('aria-describedby', 'template-delete-description');
  dialog.innerHTML = `<form>
    <h2 id="template-delete-title">${t('删除桌面模板', 'Delete desktop template')}</h2>
    <p class="template-delete-name">${h(item.name)}</p>
    <p id="template-delete-description">${
      active
        ? t(
            '此模板正在使用。删除只会移除本地模板，当前桌面、组件和壁纸会保持不变。',
            'This template is in use. Deleting it removes the local template. Your current desktop, widgets and wallpaper stay unchanged.',
          )
        : t(
            '删除后将从本地模板库移除，当前桌面、组件和壁纸不受影响。',
            'The template will be removed from your local library. Your current desktop, widgets and wallpaper stay unchanged.',
          )
    }</p>
    <div class="template-bar"><button type="button" autofocus>${t('取消', 'Cancel')}</button>
      <button type="submit" class="template-delete-confirm">${t('删除模板', 'Delete template')}</button></div>
  </form>`;
  dialog.querySelector('[type=button]').onclick = () => closeDialog(dialog);
  dialog.querySelector('form').onsubmit = (event) => {
    event.preventDefault();
    if (send('delete', { id: item.id })) closeDialog(dialog, { immediate: true });
  };
  dialog.addEventListener(
    'close',
    () => {
      dialog.remove();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
      else
        document
          .querySelector('.kd-my-templates .template-card,[data-template-action=save]')
          ?.focus({ preventScroll: true });
    },
    { once: true },
  );
  document.body.append(dialog);
  dialog.showModal();
  animateDialog(dialog);
}

function coverField() {
  return `<div class="template-cover-field" role="group" aria-label="${t('模板封面', 'Template cover')}">
    <img width="160" height="90" src="${defaultTemplateCover}" alt="${t('默认封面', 'Default cover')}" draggable="false">
    <div>
      <input type="file" name="cover" hidden accept="image/jpeg,image/png,image/webp">
      <div class="template-cover-actions">
        <button type="button" data-choose-cover>${t('添加封面', 'Add cover')}</button>
        <button type="button" data-clear-cover hidden>${t('恢复默认', 'Restore default')}</button>
      </div>
      <small>${t('仅保存在本机，自动裁剪为 16:9', 'Saved locally and cropped to 16:9')}</small>
      <small>${t('JPG / PNG / WebP · 100 MB 以内', 'JPG / PNG / WebP · Up to 100 MB')}</small>
    </div>
    <small role="status" aria-live="polite"></small>
  </div>`;
}

// Keep the draft outside the library so a host refresh cannot reset the form.
export function saveTemplateDialog(send) {
  const dialog = document.createElement('dialog');
  dialog.className = 'template-dialog template-save';
  dialog.setAttribute('aria-labelledby', 'template-title');
  dialog.innerHTML = `<form>
    <h2 id="template-title">${t('保存当前桌面', 'Save desktop')}</h2>
    <p>${t('保存壁纸、组件和插件的位置与配置，以及 Dock 和灵动岛布局。应用前会检查所需插件。', 'Save wallpapers, widget and plugin positions and settings, and Dock and Island layouts. Required plugins are checked before applying.')}</p>
    <label>${t('模板名称', 'Template name')}<input name="title" type="text" required maxlength="60" autocomplete="off" autofocus placeholder="${t('例如，工作桌面', 'e.g. Work')}"></label>
    <label><input name="systemWallpaper" type="checkbox" checked>${t('自动获取 Windows 壁纸', 'Include Windows wallpaper automatically')}</label>
    <p>${t('未使用 Kongdesktop 壁纸的屏幕会保存当前系统壁纸图片。', 'For screens without a Kongdesktop wallpaper, the current Windows background image is saved locally.')}</p>
    ${coverField()}
      <label><input name="todos" type="checkbox">${t('包含本地待办内容', 'Include local tasks')}</label>
      <p>${t('勾选后，模板会包含任务和提醒，应用时会替换本地待办。', 'If selected, the template includes tasks and reminders. Applying it replaces local tasks.')}</p>
    <div class="template-bar"><button type="button">${t('取消', 'Cancel')}</button><button type="submit">${t('保存', 'Save')}</button></div>
  </form>`;
  const form = dialog.querySelector('form');
  const submit = form.querySelector('[type=submit]');
  let cover = '';
  {
    const field = form.querySelector('.template-cover-field');
    const input = form.elements.cover,
      image = field.querySelector('img'),
      status = field.querySelector('[role=status]');
    const choose = field.querySelector('[data-choose-cover]'),
      clear = field.querySelector('[data-clear-cover]');
    const preview = (value) => {
      cover = value;
      image.src = cover || defaultTemplateCover;
      image.alt = cover ? t('自选封面', 'Custom cover') : t('默认封面', 'Default cover');
      choose.textContent = cover ? t('更换封面', 'Change cover') : t('添加封面', 'Add cover');
      clear.hidden = !cover;
      status.textContent = '';
    };
    choose.onclick = () => input.click();
    clear.onclick = () => {
      preview('');
      choose.focus();
    };
    input.onchange = async () => {
      const file = input.files[0];
      if (!file || submit.disabled) return;
      input.value = '';
      submit.disabled = choose.disabled = clear.disabled = true;
      status.textContent = t('正在读取封面…', 'Reading cover…');
      try {
        const value = await readCover(file);
        if (dialog.open) preview(value);
      } catch {
        status.textContent = t(
          '无法读取封面，请选择 100 MB 以内的 JPG、PNG 或 WebP 图片。',
          'Cannot read this cover. Choose a JPG, PNG or WebP image up to 100 MB.',
        );
      } finally {
        submit.disabled = choose.disabled = clear.disabled = false;
      }
    };
  }
  form.querySelector('.template-bar [type=button]').onclick = () => closeDialog(dialog);
  form.onsubmit = (event) => {
    event.preventDefault();
    if (submit.disabled || !dialog.open) return;
    const name = form.elements.title.value.trim();
    if (!name) {
      form.elements.title.value = '';
      form.reportValidity();
      return;
    }
    if (
      send('save', {
        name,
        todos: form.elements.todos.checked,
        ...(cover ? { cover } : {}),
        ...(form.elements.systemWallpaper.checked ? {} : { systemWallpaper: false }),
      })
    )
      dialog.close();
  };
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  animateDialog(dialog);
  return dialog;
}
