function createHubAccount(api,accepted,updated,portrait){
  function login(){
    if(dlg.open&&$('#login-form'))return
    modal('登录 Kongdesktop',`<form id="login-form" class="stack">
      <label>手机号<input id="login-mobile" type="tel" inputmode="numeric" autocomplete="tel" maxlength="11" pattern="1[0-9]{10}" placeholder="输入手机号" required autofocus></label>
      <label for="login-code">短信验证码</label>
      <div class="code-input"><input id="login-code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" placeholder="6 位验证码" required>
      <button type="button" id="send-code">获取验证码</button></div>
      <small id="login-hint">首次验证通过后将自动创建账号</small><div class="error" role="alert"></div>
      <button type="submit" class="primary">登录</button></form>`)
    dlg.classList.add('login-dialog')
    const form=$('#login-form'),phone=$('#login-mobile'),code=$('#login-code'),send=$('#send-code'),submit=form.querySelector('[type=submit]')
    const error=form.querySelector('.error'),hint=$('#login-hint')
    let challenge,until=0
    const countdown=()=>{
      if(!form.isConnected||!dlg.open)return
      const left=Math.ceil((until-Date.now())/1000)
      send.disabled=left>0;send.textContent=left>0?left+' 秒后重发':'获取验证码'
      if(left>0)setTimeout(countdown,1000)
    }
    phone.oninput=()=>{challenge=null;code.value='';error.textContent=''}
    send.onclick=async()=>{
      if(!phone.reportValidity())return
      error.textContent='';send.disabled=phone.disabled=true
      try{
        challenge=await api.challenge(phone.value)
        until=Date.now()+challenge.resendAfter*1000
        hint.textContent='验证码已发送，'+Math.ceil(challenge.expiresIn/60)+' 分钟内有效'
        code.focus()
      }catch(e){error.textContent=e.message}
      finally{phone.disabled=false;countdown()}
    }
    form.onsubmit=async e=>{
      e.preventDefault()
      if(submit.disabled)return
      if(!challenge){error.textContent='请先获取验证码';return}
      error.textContent='';submit.disabled=true
      try{
        const me=await api.login(phone.value,challenge.challengeId,code.value)
        if(form.isConnected&&dlg.open)accepted(me)
        else await api.logout()
      }catch(e){error.textContent=e.message}
      finally{submit.disabled=false}
    }
  }
  async function edit(me){
    const hubRegions=await import('../regions.js')
    const options=(items,v)=>'<option value="">未选择</option>'+Object.entries(items).map(([id,name])=>`<option value="${esc(id)}" ${id===v?'selected':''}>${esc(name)}</option>`).join('')
    const today=new Date()
    const max=new Date(today-today.getTimezoneOffset()*60000).toISOString().slice(0,10)
    const countryNames={...hubRegions.countries}
    if(me.countryCode&&!countryNames[me.countryCode])countryNames[me.countryCode]=me.countryCode
    modal('编辑资料',`<div id="profile-editor"><div class="profile-id"><div id="avatar-preview">${portrait(me)}</div><strong>@${esc(me.handle)}</strong>
      <input id="profile-avatar" type="file" accept="image/png,image/jpeg,image/webp" hidden>
      <button id="upload-avatar">${icon('picture')}上传头像</button></div>
      <div class="profile-fields profile-basics"><label>昵称<input id="nickname" maxlength="18" value="${esc(me.nickname)}"></label>
      <label>性别<select id="profile-gender">${options({MALE:'男',FEMALE:'女',OTHER:'其他'},me.gender)}</select></label>
      <label><span class="spread">出生年月日<output id="profile-age"></output></span><input id="profile-birth" type="date" max="${max}" value="${esc(me.birthDate||'')}"></label></div>
      <div class="profile-fields"><label>国家<select id="profile-country">${options(countryNames,me.countryCode)}</select></label>
      <label>省份<select id="profile-region"></select></label><label>城市<select id="profile-city"></select></label></div>
      <label>简介<textarea maxlength="100" id="bio" rows="2">${esc(me.bio)}</textarea></label>
      <section class="profile-contacts">${row('<h3>联系方式</h3><small>仅自己可见</small>')}
      ${[['PHONE','手机号',me.maskedPhone],['EMAIL','邮箱',me.maskedEmail]].map(([c,label,v])=>
        `<div class="contact-row"><span>${label}</span><span>${esc(v||'未绑定')}</span><button class="plain" data-contact="${c}">${v?'更改':'绑定'}</button></div>`).join('')}</section>
      </div><div id="verify-contact" hidden></div><div class="error" role="alert"></div>`,btn('取消','close')+'<button class="primary" id="save-profile">保存</button>')
    const country=$('#profile-country'),province=$('#profile-region'),city=$('#profile-city'),birth=$('#profile-birth'),avatar=$('#profile-avatar')
    const error=dlg.querySelector('[role=alert]'),save=$('#save-profile')
    const updateCities=v=>{city.innerHTML=options(hubRegions.cities[province.value]||{},v);city.disabled=!province.value}
    function region(p,c){province.disabled=country.value!=='CN';province.innerHTML=options(province.disabled?{}:hubRegions.provinces,p);updateCities(c)}
    region(me.provinceCode,me.cityCode)
    country.onchange=()=>region();province.onchange=()=>updateCities()
    birth.oninput=()=>{$('#profile-age').textContent=profileAge(birth.value)};birth.oninput()
    $('#upload-avatar').onclick=()=>avatar.click()
    avatar.onchange=()=>{
      const file=avatar.files[0]
      if(!file)return
      const reader=new FileReader()
      reader.onload=()=>{if(avatar.isConnected)$('#avatar-preview img, #avatar-preview span').replaceWith(Object.assign(new Image(),{className:'portrait',src:reader.result}))}
      reader.readAsDataURL(file)
    }
    save.onclick=async()=>{
      const nickname=$('#nickname').value.trim()
      if(!nickname||!birth.reportValidity()){error.textContent='请检查昵称和出生日期';return}
      save.disabled=true
      const body={nickname,bio:$('#bio').value,gender:$('#profile-gender').value||undefined,birthDate:birth.value||undefined,
        countryCode:country.value||undefined,provinceCode:province.value||undefined,cityCode:city.value||undefined,revision:me.revision,avatarId:me.avatarId}
      try{
        if(avatar.files.length)body.avatarId=await api.upload(avatar.files[0],'AVATAR')
        if(!save.isConnected||!dlg.open)return
        const next=await api.put('/me/profile',body)
        closeDialog();updated(next);toast('资料已保存')
      }catch(e){error.textContent=e.message}finally{save.disabled=false}
    }
    for(const button of dlg.querySelectorAll('[data-contact]'))button.onclick=()=>contact(button.dataset.contact,me,error)
  }
  function contact(channel,me,error){
    const phone=channel==='PHONE',label=phone?'手机号':'邮箱'
    let current=!!(phone?me.maskedPhone:me.maskedEmail),proofId
    const panel=$('#verify-contact'),editor=$('#profile-editor'),footer=dlg.querySelector('.df')
    panel.hidden=false;editor.hidden=footer.hidden=true
    function step(){
      let challenge
      panel.innerHTML=`<div class="stack"><label>${current?'验证原':'绑定新'}${label}<input id="contact-value" type="${phone?'tel':'email'}" required></label>
      <div class="code-input"><input id="contact-code" placeholder="6 位验证码" maxlength="6"><button id="send-code">获取验证码</button></div>
      ${row('<button id="cancel-contact">返回</button><button id="confirm-contact" class="primary">'+(current?'下一步':'确认绑定')+'</button>')}</div>`
      const input=$('#contact-value'),send=$('#send-code'),verify=$('#confirm-contact'),code=$('#contact-code')
      $('#cancel-contact').onclick=()=>{panel.hidden=true;editor.hidden=footer.hidden=false;error.textContent=''}
      input.oninput=()=>{challenge=null}
      send.onclick=async()=>{
        if(!input.reportValidity())return
        send.disabled=input.disabled=true;error.textContent=''
        try{challenge=await api.post('/me/contact-challenges',{channel,target:input.value.trim(),step:current?'CURRENT':'NEW',proofId});code.focus()}
        catch(e){error.textContent=e.message}finally{send.disabled=input.disabled=false}
      }
      verify.onclick=async()=>{
        if(!challenge){error.textContent='请先获取验证码';return}
        verify.disabled=true;error.textContent=''
        try{
          const proof=await api.post('/me/contact-proofs',{challengeId:challenge.challengeId,code:code.value})
          if(current){current=false;proofId=proof.proofId;step();return}
          const next=await api.put('/me/contact',{proofId:proof.proofId,revision:me.revision})
          Object.assign(me,next);updated(next)
          const b=editor.querySelector('[data-contact="'+channel+'"]')
          b.previousElementSibling.textContent=phone?me.maskedPhone:me.maskedEmail;b.textContent='更改'
          panel.hidden=true;editor.hidden=footer.hidden=false
        }catch(e){error.textContent=e.message}finally{verify.disabled=false}
      }
    }
    step()
  }
  return {login,edit}
}
