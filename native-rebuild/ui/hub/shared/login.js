export function mountLogin(form, api, accepted) {
  const dialog = form.closest('dialog');
  let timer, attempt;
  function dispose() {
    clearTimeout(timer);
    attempt?.abort();
  }
  function begin() {
    dispose();
    attempt = new AbortController();
    const { signal } = attempt;
    const active = () => !signal.aborted && form.isConnected && (!dialog || dialog.open);
    async function finish(data) {
      const me = await api.login(data, signal);
      if (active()) accepted(me);
    }
    return { active, finish };
  }
  function otp(phone = false) {
    const { active, finish } = begin();
    const field = phone ? 'mobile' : 'email',
      label = phone ? '手机号' : '邮箱';
    form.innerHTML = `<div class="login-heading"><label for="login-${field}">${label}</label>
      <button type="button" id="login-switch" class="plain" hidden>${phone ? '邮箱' : '手机号'}登录</button></div>
      <input id="login-${field}" name="${field}" ${phone ? 'type="tel" inputmode="numeric" autocomplete="tel" maxlength="11" pattern="1[0-9]{10}"' : 'type="email" autocomplete="email" maxlength="254"'} placeholder="请输入${label}" required>
      <label for="login-code">${phone ? '短信' : '邮箱'}验证码</label>
      <div class="login-code"><input id="login-code" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" placeholder="6 位验证码" required>
      <button type="button" id="send-code">获取验证码</button></div>
      <small id="login-hint" role="status">首次验证通过后将自动创建账号</small>
      <div class="error" role="alert"></div>
      <button type="submit" class="primary hb-primary">登录</button>
      <div class="login-divider">其他登录方式</div>
      <button type="button" id="login-alipay"><span aria-hidden="true">支</span>支付宝扫码登录<b>推荐</b></button>`;
    const input = form.elements[field],
      code = form.elements.code,
      send = form.querySelector('#send-code');
    const hint = form.querySelector('#login-hint'),
      initial = hint.textContent,
      error = form.querySelector('.error');
    const submit = form.querySelector('[type=submit]'),
      toggle = form.querySelector('#login-switch'),
      scan = form.querySelector('#login-alipay');
    let challenge,
      until = 0;
    input.focus();
    toggle.onclick = () => otp(!phone);
    scan.onclick = () => alipay(phone);
    input.oninput = () => {
      challenge = null;
      code.value = '';
      hint.textContent = initial;
      error.textContent = '';
    };
    function countdown() {
      if (!active()) return;
      const left = Math.ceil((until - Date.now()) / 1000);
      send.disabled = left > 0 || submit.disabled;
      send.textContent = left > 0 ? left + ' 秒后重发' : '获取验证码';
      if (left > 0) timer = setTimeout(countdown, 1000);
    }
    send.onclick = async () => {
      if (!input.reportValidity()) return;
      error.textContent = '';
      challenge = null;
      code.value = '';
      hint.textContent = initial;
      send.disabled = input.disabled = submit.disabled = true;
      const target = input.value.trim();
      try {
        const result = await api.post('/auth/challenges', { [field]: target });
        if (!active()) return;
        challenge = { [field]: target, challengeId: result.challengeId };
        until = Date.now() + result.resendAfter * 1000;
        hint.textContent = '验证码已发送，' + Math.ceil(result.expiresIn / 60) + ' 分钟内有效';
        code.focus();
      } catch (e) {
        error.textContent = e.message;
      } finally {
        input.disabled = submit.disabled = false;
        countdown();
      }
    };
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (submit.disabled) return;
      if (challenge?.[field] !== input.value.trim()) {
        error.textContent = '请先获取当前' + label + '的验证码';
        return;
      }
      error.textContent = '';
      send.disabled =
        input.disabled =
        code.disabled =
        submit.disabled =
        toggle.disabled =
        scan.disabled =
          true;
      try {
        await finish({ ...challenge, code: code.value });
      } catch (e) {
        error.textContent = e.message;
      } finally {
        input.disabled = code.disabled = submit.disabled = toggle.disabled = scan.disabled = false;
        clearTimeout(timer);
        countdown();
      }
    };
  }
  async function alipay(phone) {
    const { active, finish } = begin();
    form.onsubmit = null;
    form.innerHTML = `<div class="login-qr"><strong>支付宝扫码登录</strong>
      <img alt="支付宝登录二维码" width="196" height="196" hidden>
      <span role="status">正在获取二维码…</span>
      <button type="button" id="refresh-qr" hidden>刷新二维码</button></div>
      <button type="button" id="back-otp">返回${phone ? '手机号' : '邮箱'}登录</button>`;
    const qr = form.querySelector('img'),
      status = form.querySelector('[role=status]');
    const retry = form.querySelector('#refresh-qr'),
      back = form.querySelector('#back-otp');
    back.onclick = () => otp(phone);
    back.focus();
    retry.onclick = () => alipay(phone);
    function stop(message) {
      if (!active()) return;
      clearTimeout(timer);
      qr.hidden = true;
      qr.removeAttribute('src');
      retry.hidden = back.disabled = false;
      status.textContent = message;
    }
    try {
      const challenge = await api.alipayChallenge();
      if (!active()) return;
      const { qrCode, challengeId, pollToken, expiresIn, interval } = challenge;
      if (
        !challengeId ||
        !pollToken ||
        !Number.isInteger(expiresIn) ||
        expiresIn <= 0 ||
        !Number.isInteger(interval) ||
        interval < 1 ||
        !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(qrCode)
      )
        throw Error('登录二维码无效');
      const expires = Date.now() + expiresIn * 1000;
      qr.src = qrCode;
      await qr.decode();
      if (!active()) return;
      qr.hidden = false;
      status.textContent = '请用支付宝扫一扫，在手机上确认登录';
      const expired = () => stop('二维码已过期，请刷新');
      async function poll() {
        if (!active()) return;
        if (Date.now() >= expires) return expired();
        try {
          const { status: state, loginTicket } = await api.alipayStatus(challenge);
          if (!active()) return;
          if (state === 'EXPIRED' || Date.now() >= expires) return expired();
          if (state === 'DENIED') return stop('已取消授权');
          if (state === 'CONFIRMED' && loginTicket) {
            back.disabled = qr.hidden = true;
            status.textContent = '授权成功，正在登录…';
            await finish({ alipayTicket: loginTicket });
            return;
          }
          if (state === 'SCANNED') status.textContent = '已扫码，请在支付宝中确认登录';
          else if (state !== 'PENDING') return stop('授权状态异常，请刷新');
          schedule();
        } catch (e) {
          stop(e.message);
        }
      }
      function schedule() {
        timer = setTimeout(poll, Math.min(interval * 1000, expires - Date.now()));
      }
      schedule();
    } catch (e) {
      stop(e.message);
    }
  }
  otp();
  return dispose;
}
