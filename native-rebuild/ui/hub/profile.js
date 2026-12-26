import {countries,provinces,cities} from './regions.js';
import {button,heading,h,handle,options} from './view.js';
const select=(name,label,values,active)=>`<label>${label}<select name="${name}"><option value="">未设置</option>${options(values,active)}</select></label>`;
function age(date){
  if(!date)return '';
  const today=new Date(),birthday=new Date(date+'T00:00:00');
  return (today.getFullYear()-birthday.getFullYear()-Number(today.getMonth()<birthday.getMonth()||
    today.getMonth()===birthday.getMonth()&&today.getDate()<birthday.getDate()))+' 岁';
}
export function profile(p){
  return heading('编辑资料',button('back','返回','back'))+`<section class="hb-scroll"><form class="hb-form">
    <b>${handle(p)}</b>
    <label>上传头像<input name="avatar" type="file" accept="image/jpeg,image/png,image/webp"></label>
    <label>昵称<input name="nickname" required maxlength="18" value="${h(p.nickname)}"></label>
    <label>简介<textarea name="bio" maxlength="100">${h(p.bio)}</textarea></label>
    <div class="hb-actions">${select('gender','性别',{MALE:'男',FEMALE:'女',OTHER:'其他'},p.gender)}
      <label>出生日期<input name="birthDate" type="date" max="${new Date().toLocaleDateString('sv-SE')}" value="${h(p.birthDate||'')}"></label>
      <output>${age(p.birthDate)}</output></div>
    <div class="hb-actions">${select('countryCode','国家 / 地区',countries,p.countryCode)}
      <div class="hb-actions" data-cn ${p.countryCode==='CN'?'':'hidden'}>
      ${select('provinceCode','省份',provinces,p.provinceCode)}${select('cityCode','城市',cities[p.provinceCode]||{},p.cityCode)}</div></div>
    <small>性别、生日和地区仅自己可见</small>
    ${button('saveProfile','保存资料','check','hb-primary')}
    <div class="hb-line">手机　${h(p.maskedPhone||'未绑定')}${button('contact:PHONE','验证并更换')}</div>
    <div class="hb-line">邮箱　${h(p.maskedEmail||'未绑定')}${button('contact:EMAIL',p.maskedEmail?'验证并更换':'验证并绑定')}</div></form></section>`;
}
export function regionChange(target){
  const form=target.form;
  if(target.name==='birthDate')form.querySelector('output').textContent=age(target.value);
  if(target.name==='countryCode'){
    form.querySelector('[data-cn]').hidden=target.value!=='CN';
    form.elements.provinceCode.value='';
  }
  if(['provinceCode','countryCode'].includes(target.name))
    form.elements.cityCode.innerHTML='<option value="">未设置</option>'+options(cities[form.elements.provinceCode.value]||{});
}
export async function saveProfile(api,form,me){
  if(!form.reportValidity())throw Error('请检查个人资料');
  const {avatar,...data}=Object.fromEntries(new FormData(form));
  for(const key of Object.keys(data))if(!data[key]&&key!=='bio')delete data[key];
  data.avatarId=avatar.size?await api.upload(avatar,'AVATAR'):me.avatarId;
  return api.put('/me/profile',{...data,revision:me.revision});
}
export function contactForm(contact){
  const label=contact.verifyChannel==='PHONE'?'手机号':'邮箱';
  return heading('验证联系方式',button('back','返回','back'))+`<form class="hb-form">
    <label>${contact.step==='CURRENT'?'当前':'新'}${label}<input name="target" required type="${label==='邮箱'?'email':'tel'}"></label>
    <div class="hb-actions"><input name="code" placeholder="6 位验证码" maxlength="6">${button('contactCode','发送验证码')}</div>
    ${button('contactVerify',contact.step==='CURRENT'?'下一步':'确认更改','','hb-primary')}</form>`;
}
export async function contactAction(api,name,body,c,me,setMe,back,reload,notice){
  const target=body.target.trim();
  if(name==='contactCode'){
    if(!target)throw Error('请输入联系方式');
    const challenge=await api.post('/me/contact-challenges',{channel:c.verifyChannel,target,step:c.step,proofId:c.proofId});
    c.challengeId=challenge.challengeId;c.target=target;notice('验证码已发送');return;
  }
  if(!c.challengeId||c.target!==target||!/^\d{6}$/.test(body.code))throw Error('请获取并填写验证码');
  const proof=await api.post('/me/contact-proofs',{challengeId:c.challengeId,code:body.code});
  if(c.step==='CURRENT'){
    Object.assign(c,{step:'NEW',verifyChannel:c.channel,proofId:proof.proofId,challengeId:null});reload();return;
  }
  setMe(await api.put('/me/contact',{proofId:proof.proofId,revision:me.revision}));back();
}
