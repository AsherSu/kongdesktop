function createHubAccount(api, accepted, updated, portrait) {
  let hubRegions;
  const options = (items, v) =>
    '<option value="">未选择</option>' +
    Object.entries(items)
      .map(
        ([id, name]) =>
          `<option value="${esc(id)}" ${id === v ? 'selected' : ''}>${esc(name)}</option>`,
      )
      .join('');
  async function login() {
    const { mountLogin } = await import('../shared/login.js');
    if (dlg.open && $('#login-form')) return;
    modal('登录 Kongdesktop', '<form id="login-form"></form>');
    dlg.classList.add('login-dialog');
    const dispose = mountLogin($('#login-form'), api, accepted);
    dlg.addEventListener('close', dispose, { once: true });
  }
  async function edit(me, ready) {
    hubRegions = await import('../shared/regions.js');
    ready();
  }
  function content(me) {
    if (!hubRegions) return '<div role="status">正在加载资料编辑页…</div>';
    const today = new Date();
    const max = new Date(today - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const countryNames = { ...hubRegions.countries };
    if (me.countryCode && !countryNames[me.countryCode])
      countryNames[me.countryCode] = me.countryCode;
    return `<section class="profile-editor-page"><div class="profile-page-heading"><button id="profile-back" class="plain">${icon('back')}返回个人中心</button><h1>编辑资料</h1></div>
      <div id="profile-editor"><div class="profile-id"><div id="avatar-preview">${portrait(me)}</div><strong>@${esc(me.handle)}</strong>
      <input id="profile-avatar" type="file" accept="image/png,image/jpeg,image/webp" hidden>
      <button id="upload-avatar">${icon('picture')}上传头像</button></div>
      <label>Kong 号<input id="profile-handle" maxlength="32" value="${esc(me.handle)}" ${me.handleEditable === true ? '' : 'disabled'} aria-describedby="profile-handle-hint">
      <small id="profile-handle-hint">${me.handleEditable === true ? '1–32 位小写字母、数字或下划线，不能重复' : '当前服务暂不支持修改 Kong 号'}</small></label>
      <div class="profile-fields profile-basics"><label>昵称<input id="nickname" maxlength="18" value="${esc(me.nickname)}"></label>
      <label>性别<select id="profile-gender">${options({ MALE: '男', FEMALE: '女', OTHER: '其他' }, me.gender)}</select></label>
      <label><span class="spread">出生年月日<output id="profile-age"></output></span><input id="profile-birth" type="date" max="${max}" value="${esc(me.birthDate || '')}"></label></div>
      <div class="profile-fields"><label>国家<select id="profile-country" disabled><option value="${esc(me.countryCode || 'CN')}">${esc(countryNames[me.countryCode || 'CN'])}</option></select></label>
      <label>省份<select id="profile-region"></select></label><label>城市<select id="profile-city"></select></label></div>
      <label>简介<textarea maxlength="100" id="bio" rows="2">${esc(me.bio)}</textarea></label>
      <section class="profile-contacts">${row('<h3>联系方式</h3><small>仅自己可见</small>')}
      ${[
        ['PHONE', '手机号', me.maskedPhone],
        ['EMAIL', '邮箱', me.maskedEmail],
      ]
        .map(
          ([c, label, v]) =>
            `<div class="contact-row"><span>${label}</span><span class="contact-value">${esc(v || '未绑定')}</span><span class="contact-action"><button class="plain" data-contact="${c}">${v ? '更改' : '绑定'}</button></span></div>`,
        )
        .join('')}
      <div class="contact-row"><span>支付宝</span><span class="contact-value">${me.alipayBound === true ? '已绑定' : me.alipayBound === false ? '未绑定' : '状态暂不可用'}</span><span class="contact-action"></span></div></section>
      </div><div id="verify-contact" hidden></div><div class="error" role="alert"></div>
      <div class="profile-actions" id="profile-actions"><button class="plain" id="profile-cancel">取消</button><button class="primary" id="save-profile">保存</button></div></section>`;
  }
  function mount(me, root, back, saved) {
    const $ = (selector) => root.querySelector(selector);
    const country = $('#profile-country'),
      province = $('#profile-region'),
      city = $('#profile-city'),
      birth = $('#profile-birth'),
      avatar = $('#profile-avatar');
    const error = root.querySelector('[role=alert]'),
      save = $('#save-profile'),
      editor = $('#profile-editor'),
      panel = $('#verify-contact'),
      actions = $('#profile-actions');
    const updateCities = (v) => {
      city.innerHTML = options(hubRegions.cities[province.value] || {}, v);
      city.disabled = !province.value;
    };
    function region(p, c) {
      province.disabled = country.value !== 'CN';
      province.innerHTML = options(province.disabled ? {} : hubRegions.provinces, p);
      updateCities(c);
    }
    region(me.provinceCode, me.cityCode);
    country.onchange = () => region();
    province.onchange = () => updateCities();
    birth.oninput = () => {
      $('#profile-age').textContent = profileAge(birth.value);
    };
    birth.oninput();
    $('#profile-back').onclick = back;
    $('#profile-cancel').onclick = back;
    $('#upload-avatar').onclick = () => avatar.click();
    avatar.onchange = () => {
      const file = avatar.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (avatar.isConnected)
          $('#avatar-preview img, #avatar-preview span').replaceWith(
            Object.assign(new Image(), { className: 'portrait', src: reader.result }),
          );
      };
      reader.readAsDataURL(file);
    };
    save.onclick = async () => {
      const nickname = $('#nickname').value.trim();
      if (!nickname || !birth.reportValidity()) {
        error.textContent = '请检查昵称和出生日期';
        return;
      }
      const handle = $('#profile-handle').value;
      if (me.handleEditable === true && !/^[a-z0-9_]{1,32}$/.test(handle)) {
        error.textContent = 'Kong 号须为 1–32 位小写字母、数字或下划线';
        return;
      }
      save.disabled = true;
      const body = {
        nickname,
        bio: $('#bio').value,
        gender: $('#profile-gender').value || undefined,
        birthDate: birth.value || undefined,
        countryCode: country.value || undefined,
        provinceCode: country.value === 'CN' ? province.value || undefined : me.provinceCode,
        cityCode: country.value === 'CN' ? city.value || undefined : me.cityCode,
        revision: me.revision,
        avatarId: me.avatarId,
      };
      if (me.handleEditable === true && handle !== me.handle) body.handle = handle;
      try {
        if (avatar.files.length) body.avatarId = await api.upload(avatar.files[0], 'AVATAR');
        if (!save.isConnected) return;
        const next = await api.put('/me/profile', body);
        saved(next);
        toast(
          body.handle && next.handle !== body.handle
            ? '其他资料已保存，Kong 号未更改'
            : '资料已保存',
        );
      } catch (e) {
        error.textContent = e.message;
      } finally {
        save.disabled = false;
      }
    };
    for (const button of root.querySelectorAll('[data-contact]'))
      button.onclick = () =>
        contact(button.dataset.contact, me, error, root, editor, panel, actions);
  }
  function contact(channel, me, error, root, editor, panel, actions) {
    const phone = channel === 'PHONE',
      label = phone ? '手机号' : '邮箱';
    let current = !!(phone ? me.maskedPhone : me.maskedEmail),
      proofId;
    panel.hidden = false;
    editor.hidden = actions.hidden = true;
    function step() {
      let challenge;
      panel.innerHTML = `<div class="stack"><label>${current ? '验证原' : '绑定新'}${label}<input id="contact-value" type="${phone ? 'tel' : 'email'}" required></label>
      <div class="code-input"><input id="contact-code" placeholder="6 位验证码" maxlength="6"><button id="send-code">获取验证码</button></div>
      ${row('<button id="cancel-contact">返回</button><button id="confirm-contact" class="primary">' + (current ? '下一步' : '确认绑定') + '</button>')}</div>`;
      const input = root.querySelector('#contact-value'),
        send = root.querySelector('#send-code'),
        verify = root.querySelector('#confirm-contact'),
        code = root.querySelector('#contact-code');
      root.querySelector('#cancel-contact').onclick = () => {
        panel.hidden = true;
        editor.hidden = actions.hidden = false;
        error.textContent = '';
      };
      input.oninput = () => {
        challenge = null;
      };
      send.onclick = async () => {
        if (!input.reportValidity()) return;
        send.disabled = input.disabled = true;
        error.textContent = '';
        try {
          challenge = await api.post('/me/contact-challenges', {
            channel,
            target: input.value.trim(),
            step: current ? 'CURRENT' : 'NEW',
            proofId,
          });
          code.focus();
        } catch (e) {
          error.textContent = e.message;
        } finally {
          send.disabled = input.disabled = false;
        }
      };
      verify.onclick = async () => {
        if (!challenge) {
          error.textContent = '请先获取验证码';
          return;
        }
        verify.disabled = true;
        error.textContent = '';
        try {
          const proof = await api.post('/me/contact-proofs', {
            challengeId: challenge.challengeId,
            code: code.value,
          });
          if (current) {
            current = false;
            proofId = proof.proofId;
            step();
            return;
          }
          const next = await api.put('/me/contact', {
            proofId: proof.proofId,
            revision: me.revision,
          });
          Object.assign(me, next);
          updated(next);
        } catch (e) {
          error.textContent = e.message;
        } finally {
          verify.disabled = false;
        }
      };
    }
    step();
  }
  return { login, edit, content, mount };
}
