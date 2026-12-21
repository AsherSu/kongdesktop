import {localWallpaperId} from './desktop-templates.js';
import {validCover} from './cover-image.js';
import {validOptions,validWidget} from './store-widgets.js';

const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const count=(value,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(value)&&value>=0&&value<=max;
const requestId=value=>count(value)&&value>0;
const only=(value,keys)=>Object.keys(value).every(key=>keys.includes(key));
const metadata=['name','author','intro','price','source'];
const description=p=>[p.name,p.author,p.intro].every((value,i)=>typeof value==='string'&&
  value.trim().length>0&&value.length<=[60,36,300][i]&&!/[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(value)&&
  (i===2||!/\r|\n/.test(value)))&&count(p.price,9999);
export const publicationImage=url=>typeof url==='string'&&url.length<=640&&
  /^https:\/\/[a-z\d][a-z\d.-]*\.[a-z\d-]+\/[a-z\d_-]+\/(?:wallpaper|widget|template)\/[a-z\d_-]+\/(?:cover|wallpaper)\.(?:jpeg|jpg|png|webp|gif|bmp|avif)$/i.test(url);
const assetUrl=url=>publicationImage(url)||typeof url==='string'&&url.length<=640&&
  /^https:\/\/[a-z\d][a-z\d.-]*\.[a-z\d-]+\/[a-z\d_-]+\/(?:wallpaper|template)\/[a-z\d_-]+\/(?:wallpaper\.(?:mp4|webm|mov|mkv|avi|m4v)|template\.zip)$/i.test(url);

export function validStoreCommand(action,p) {
  if(!p||typeof p!=='object'||!requestId(p.requestId))return false;
  if(action==='mine')return only(p,['page','requestId'])&&count(p.page,1000000)&&p.page>0;
  if(action!=='publish'||!description(p)||!only(p,[...metadata,'requestId','kind','options','cover']))return false;
  if(Object.hasOwn(p,'cover')&&!validCover(p.cover))return false;
  if(Object.hasOwn(p,'kind'))return p.kind==='wallpaper'&&localWallpaperId(p.source)&&!Object.hasOwn(p,'options');
  return uuid(p.source)&&(!Object.hasOwn(p,'options')||validOptions(p.options));
}
export function validPublication(p) {
  if(!p||!uuid(p.id)||!description(p)||!['PENDING','APPROVED','REJECTED'].includes(p.status)||
     !count(p.publishedAt)||(p.reviewedAt!==undefined&&!count(p.reviewedAt))||
     (p.coverUrl!==undefined&&!publicationImage(p.coverUrl))||(p.assetUrl!==undefined&&!assetUrl(p.assetUrl))||
     (p.assetHash!==undefined&&!(typeof p.assetHash==='string'&&/^[A-Za-z0-9_-]{28}$/.test(p.assetHash)))||
     (p.assetBytes!==undefined&&!count(p.assetBytes,2**30)))return false;
  const common=[...metadata,'id','status','publishedAt','reviewedAt','coverUrl','assetUrl','assetHash','assetBytes'];
  if(p.kind==='wallpaper')return localWallpaperId(p.source)&&['image','video'].includes(p.mediaKind)&&
    count(p.width,100000)&&count(p.height,100000)&&count(p.bytes,2**30)&&p.bytes>0&&
    only(p,[...common,'kind','mediaKind','bytes','width','height']);
  if(!uuid(p.source))return false;
  if(p.kind)return only(p,[...common,'kind','style','art','options'])&&validWidget(p)&&
    ['aurora','coast','dunes','dusk','mist','silk'].includes(p.art);
  return only(p,[...common,'screens','wallpapers','assets','components'])&&count(p.screens,64)&&
    count(p.wallpapers,64)&&count(p.assets,2048)&&Array.isArray(p.components)&&p.components.length<=64&&
    p.components.every(key=>typeof key==='string'&&/^[a-z]{1,32}$/i.test(key)&&key!=='todo');
}
export function validStoreState(m) {
  const keys=['version','type','action','requestId','status'];
  if(!requestId(m.requestId)||!['publish','mine'].includes(m.action))return false;
  if(m.status==='error')return only(m,[...keys,'error'])&&typeof m.error==='string'&&/^[a-z-]{1,64}$/.test(m.error);
  if(m.status!=='ready')return false;
  if(m.action==='publish')return only(m,[...keys,'publication'])&&validPublication(m.publication);
  return only(m,[...keys,'page','total','publications'])&&count(m.total)&&count(m.page,1000000)&&m.page>0&&
    Array.isArray(m.publications)&&m.publications.length<=50&&m.publications.every(validPublication);
}
