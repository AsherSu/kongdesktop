import {escapeHTML as h} from '../dom.js';
import {icon} from './icons.js';
export {h,icon};
export const kinds={TEMPLATE:'模板',WALLPAPER:'壁纸',WIDGET:'组件',SKIN:'皮肤'};
export const types={TEMPLATE:{},WALLPAPER:{STATIC:'静态',DYNAMIC:'动态'},WIDGET:{PET:'桌宠',PRODUCTIVITY:'效率工具',OTHER:'其他'},SKIN:{DOCK:'Dock',ISLAND:'灵动岛'}};
export const button=(action,label,glyph='',style='')=>`<button type="button" class="${style}" data-hub="${h(action)}">${icon(glyph)}${h(label)}</button>`;
export const heading=(name,actions='')=>`<div class="hb-line"><h1>${h(name)}</h1><div class="hb-actions">${actions}</div></div>`;
export const tabs=(group,labels,selected,style='hb-tabs')=>`<div class="${style}">${Object.entries(labels).map(([key,label])=>
  `<button type="button" data-hub="${group}:${h(key)}" aria-pressed="${selected===key}">${h(label)}</button>`).join('')}</div>`;
export const search=(text,value)=>`<label class="hb-search">${icon('search')}<input type="search" placeholder="${text}" aria-label="${text}" data-hub-search value="${h(value)}"></label>`;
export const empty=text=>`<div class="hb-empty">${icon('box')}${h(text)}</div>`;
export function pages(total,page,size=6,group='page'){
  const max=Math.max(1,Math.ceil(total/size));
  return `<footer class="hb-pager"><span>共 ${h(total)} 项</span>
    <button aria-label="上一页" data-hub="${group}:${page-1}" ${page===1?'disabled':''}>${icon('back')}</button>
    ${page} / ${max}
    <button aria-label="下一页" data-hub="${group}:${page+1}" ${page>=max?'disabled':''}>${icon('go')}</button></footer>`;
}
export function media(url){
  try{const u=new URL(url);if(u.protocol==='https:'&&!u.username&&!u.password)return h(u.href);}catch{}
  return '';
}
export function avatar(person){
  const url=media(person?.avatarUrl);
  return `<span class="hb-avatar">${url?`<img alt="" src="${url}">`:person?h(person.nickname.slice(0,1)):icon('user')}</span>`;
}
export const options=(values,active)=>Object.entries(values).map(([key,text])=>`<option value="${h(key)}" ${active===key?'selected':''}>${h(text)}</option>`).join('');
export const handle=person=>'@'+h(person.handle.replace(/^@/,''));
export function markdown(body,images){
  const md=window.markdownit({html:false,linkify:false,breaks:true});
  md.renderer.rules.image=(tokens,i)=>{
    const key=tokens[i].attrGet('src');
    const src=images.find(image=>image.key===key)?.url;
    const url=src?.startsWith('blob:')?h(src):media(src);
    return url?`<img alt="${h(tokens[i].content)}" src="${url}">`:'';
  };
  md.renderer.rules.link_open=md.renderer.rules.link_close=()=> '';
  return md.render(body);
}

export function ask(title,initial){
  return new Promise(resolve=>{
    const dialog=document.createElement('dialog');
    dialog.className='hb-dialog';
    dialog.innerHTML=`<form method="dialog" class="hb-form"><b>${h(title)}</b>
      ${initial!==undefined?`<input value="${h(initial)}" autofocus>`:''}
      <div class="hb-actions"><button value="ok" class="hb-primary">确定</button><button value="cancel">取消</button></div></form>`;
    dialog.addEventListener('close',()=>{
      const value=dialog.returnValue==='ok'?(dialog.querySelector('input')?.value??true):null;
      dialog.remove();resolve(value);
    },{once:true});
    document.body.append(dialog);dialog.showModal();dialog.querySelector('input')?.select();
  });
}
