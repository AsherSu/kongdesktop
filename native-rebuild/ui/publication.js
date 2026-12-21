import {escapeHTML as h} from './dom.js';
import {t} from './localization.js';
import {showDesktopTemplates} from './main-navigation.js';
import {showOrders} from './commerce.js';
import {templatePreview} from './editor/template-editor.js';
import {componentName} from './editor/preview.js';
import {widgetPreview,widgetKind,widgetFacts} from './store-widgets.js';
import {wallpaperAssetPreferredUrl,wallpaperThumbnailUrl,wallpaperBytes} from './wallpapers.js';
import {animateDialog,closeDialog} from './page-motion.js';
import {publicationImage} from './store-publications-protocol.js';

export const reviewStatus=p=>({
  PENDING:t('待审核','Pending review'),APPROVED:t('已通过','Approved'),REJECTED:t('已拒绝','Rejected')
})[p.status];
// The store and publish form share this switch. Past publications keep their labels.
export const storeWidgetsEnabled=false;
const categoryLabels=()=>({
  template:t('桌面模板','Desktop templates'),
  wallpaper:t('桌面壁纸','Desktop wallpapers'),
  widget:t('桌面组件','Desktop widgets')
});
export function categories(){
  const labels=categoryLabels();
  if(!showDesktopTemplates)delete labels.template;
  if(!storeWidgetsEnabled)delete labels.widget;
  return labels;
}
export const category=p=>categoryLabels()[p.kind==='wallpaper'?'wallpaper':p.kind?'widget':'template'];
const paperFor=(p,wallpaper)=>!p.id&&wallpaper?.library.find(item=>item.id===p.source&&!item.missing&&!item.official);

const previewableImage=p=>p.mediaKind==='image'&&p.bytes<10*1024*1024&&publicationImage(p.assetUrl);
export function publicationPreview(p,details,wallpaper) {
  const image=p.coverUrl||(previewableImage(p)?p.assetUrl:'');
  if(publicationImage(image))return `<span class="store-preview"><img data-publication-cover loading="lazy" referrerpolicy="no-referrer" src="${h(image)}" alt=""></span>`;
  if(!p.id&&p.cover?.startsWith('data:image/webp;base64,'))return `<span class="store-preview"><img src="${h(p.cover)}" alt=""></span>`;
  if(p.kind && p.kind!=='wallpaper')return widgetPreview(p);
  if(details)return templatePreview(details,wallpaper);
  if(p.kind==='wallpaper'){
    const paper=paperFor(p,wallpaper);
    const url=wallpaperAssetPreferredUrl(wallpaperThumbnailUrl(paper));
    if(url)return `<span class="store-preview"><img loading="lazy" src="${h(url)}" alt=""></span>`;
    const video=paper?.kind==='video'&&wallpaperAssetPreferredUrl(paper.url);
    if(video)return `<span class="store-preview publish-art"><video muted playsinline preload="metadata" src="${h(video)}#t=0.1"></video></span>`;
  }
  return defaultPublicationPreview();
}

export function fallbackPublicationCover(event) {
  const image=event.target;
  if(image.matches?.('.store-preview > img[data-publication-cover]'))
    image.parentElement.outerHTML=defaultPublicationPreview();
}

function defaultPublicationPreview() {
  return `<span class="store-preview publish-art" aria-hidden="true"><svg viewBox="0 0 480 270" fill="white">
    <path fill="#c8d9b6" opacity=".34" d="M0 219Q95 60 252 155T480 90V270H0Z"/>
    <path fill="#1e3d31" opacity=".36" d="M0 168Q115 265 284 157T480 150V270H0Z"/>
    <g transform="translate(186 88)" stroke="white" stroke-width="5" fill="none" stroke-linecap="round"><rect width="108" height="75" rx="11"/><path d="M54 75V94M32 94H76"/><rect x="13" y="14" width="32" height="19" rx="4" stroke-width="3"/><path d="M14 45H44M14 55H34" stroke-width="3"/></g>
  </svg></span>`;
}

export function publicationCaption(p,history=false) {
  return `<span class="store-caption"><span><strong>${h(p.name||t('作品名称','Your title'))}</strong>
    <small>${history?category(p)+' · ':''}${h(p.author||t('作者昵称','Creator'))}</small></span>
    ${history?`<b class="review-status ${h(p.status)}">${h(reviewStatus(p))}</b>`:
      `<b class="get">${t('获取','Get')}</b>`}</span>`;
}

// Published records are snapshots. Never mount a template editor or widget controls here.
export function publicationDetails(p,details,wallpaper) {
  const facts=[[t('发布类型','Category'),category(p)]];
  if(p.status)facts.unshift([t('审核状态','Review'),reviewStatus(p)]);
  if(p.publishedAt)facts.push([t('提交时间','Submitted'),new Date(p.publishedAt).toLocaleString()]);
  if(p.kind==='wallpaper'){
    facts.push([t('壁纸类型','Wallpaper type'),p.mediaKind==='video'?t('动态壁纸','Video'):t('静态壁纸','Image')]);
    if(p.width&&p.height)facts.push([t('分辨率','Resolution'),`${p.width} × ${p.height}`]);
    facts.push([t('文件大小','File size'),wallpaperBytes(p.bytes)]);
  }else if(p.kind){
    facts.push([t('组件类型','Widget type'),widgetKind(p)],...widgetFacts(p));
  }else{
    facts.push([t('显示器','Displays'),p.screens],[t('壁纸','Wallpapers'),p.wallpapers],
      [t('桌面组件','Widgets'),p.components.map(kind=>componentName({kind})).join(' · ')||'—']);
  }
  // Show the file the user will get when it is small enough to preview.
  const preview=p.kind==='wallpaper'&&previewableImage(p)?{...p,coverUrl:undefined}:p;
  if(p.kind==='wallpaper'&&preview.coverUrl)facts.push([t('预览','Preview'),t('作者封面','Creator cover')]);
  return `<div class="publication-detail">${publicationPreview(preview,details,wallpaper)}
    <div><h2>${h(p.name)}</h2><small>${t('作者','By')} · ${h(p.author)}</small><p>${h(p.intro)}</p>
    <dl>${facts.map(([key,value])=>`<div><dt>${key}</dt><dd>${h(value)}</dd></div>`).join('')}</dl></div></div>`;
}

export function wallpaperStoreEntry(preview,name,meta,action) {
  return `<div class="wallpaper-library-card store-entry">${preview}
    <div class="store-caption"><span><strong title="${h(name)}">${h(name)}</strong><small title="${h(meta)}">${h(meta)}</small></span>
      ${action}</div></div>`;
}

export function wallpaperListingCard(p,wallpaper) {
  const preview=`<button type="button" class="wallpaper-card published-wallpaper" data-wallpaper-listing="${h(p.id)}" aria-haspopup="dialog" aria-label="${t('查看','View')} ${h(p.name)}">
    ${publicationPreview(p,null,wallpaper)}</button>`;
  const get=p.price>0?`<button type="button" class="store-get" data-paid-wallpaper="${h(p.id)}" aria-haspopup="dialog" aria-label="${t('支付演示','Preview checkout')} · ${h(p.name)} · ¥${p.price}">¥${p.price}</button>`:`<button type="button" class="store-get" data-template-action="acquire-wallpaper" data-template-id="${h(p.id)}"
    aria-label="${t('获取','Get')} ${h(p.name)}"${p.assetUrl?'':` disabled title="${t('暂无可下载的文件','No file available for download')}"`}>${t('获取','Get')}</button>`;
  return wallpaperStoreEntry(preview,p.name,p.author,get);
}

export function showWallpaperListing(p,wallpaper,send) {
  if(p?.kind!=='wallpaper'||p.status!=='APPROVED')return;
  const dialog=document.createElement('dialog');
  dialog.className='store-dialog publication-dialog';
  dialog.setAttribute('aria-label',t('发布详情','Publication details'));
  dialog.innerHTML=`${publicationDetails(p,null,wallpaper)}<footer>
    <span role="status">${p.price>0?t('支付仅供演示','Checkout preview only'):p.assetUrl?t('获取后将保存到壁纸库。','Saved to your wallpaper library when you get it.'):''}</span>
    <button type="button" class="kd-button">${t('关闭','Close')}</button>
    ${p.price>0?`<button type="button" class="kd-primary" data-paid>¥${p.price} · ${t('购买','Buy')}</button>`:p.assetUrl?`<button type="button" class="kd-primary" data-download>${t('获取','Get')}</button>`:''}</footer>`;
  dialog.querySelector('button').onclick=()=>closeDialog(dialog);
  dialog.querySelector('[data-paid]')?.addEventListener('click',()=>checkoutWallpaper(p));
  const download=dialog.querySelector('[data-download]');
  if(download)download.onclick=()=>{
    if(send('acquire-wallpaper',{id:p.id}))closeDialog(dialog);
    else dialog.querySelector('[role=status]').textContent=t('请稍后重试。','Please retry later.');
  };
  dialog.onclose=()=>dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  animateDialog(dialog);
}
export function checkoutWallpaper(p){
  if(p?.kind==='wallpaper'&&p.status==='APPROVED'&&p.price>0)
    showOrders({name:p.name,author:p.author,price:p.price,preview:publicationPreview(p)});
}
