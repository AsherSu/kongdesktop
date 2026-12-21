import {escapeHTML as h} from './dom.js';
import {t} from './localization.js';
import {animateDialog,closeDialog} from './page-motion.js';

// Preview only. No host bridge, credentials, persisted ledger or product entitlements.
const money=cents=>'¥'+(cents/100).toFixed(2);
const channels=()=>[t('微信支付','WeChat Pay'),t('支付宝','Alipay')];
const account=i=>['Lin · •••• 2086','L** · •••• 6731'][i];
const button=(key,label,primary=false)=>`<button type="button" class="${primary?'kd-primary':'kd-button'}" data-trade="${key}">${label}</button>`;
const badge=()=>`<span class="trade-badge">${t('演示','Demo')}</span>`;
const line=(key,value)=>`<div class="trade-line"><span>${key}</span><strong>${value}</strong></div>`;
const check='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>';
const hint=()=>`<p class="trade-hint">${t('仅供体验，不会扣款、到账或解锁作品。记录在本次会话结束后清除。','Preview only. No money moves or items unlock. Records clear at session end.')}</p>`;
let orders=[],withdrawals=[];
export function resetTradePreview(){
  orders=[];withdrawals=[];
  document.querySelectorAll('dialog.trade-dialog[open]').forEach(dialog=>dialog.close());
}
export function parseAmount(value,limit){
  if(!/^(0|[1-9]\d{0,7})(\.\d{1,2})?$/.test(value))return null;
  const [whole,part='']=value.split('.');
  const cents=Number(whole)*100+Number(part.padEnd(2,'0'));
  return cents>0&&cents<=limit?cents:null;
}
function modal(){
  const dialog=document.createElement('dialog');
  dialog.className='trade-dialog';
  dialog.setAttribute('aria-labelledby','trade-title');
  dialog.onclose=()=>dialog.remove();
  document.body.append(dialog);
  return (title,body,footer,action)=>{
    dialog.innerHTML=`<header><h2 id="trade-title" tabindex="-1">${title}</h2>${badge()}
      <button type="button" aria-label="${t('关闭','Close')}" data-trade="close">×</button></header>
      <div class="trade-body">${body}</div><footer>${footer}</footer>`;
    dialog.onclick=e=>{
      const key=e.target.closest('[data-trade]')?.dataset.trade;
      if(key==='close')closeDialog(dialog);
      else if(key)action(key,dialog);
    };
    if(!dialog.open){dialog.showModal();animateDialog(dialog);}
    dialog.scrollTop=0;
    (dialog.querySelector('input:checked')||dialog.querySelector('h2')).focus({preventScroll:true});
  };
}
function methods(selected,payout=false){
  return `<fieldset><legend>${payout?t('收款账户','Payout account'):t('支付方式','Payment method')}</legend>
    ${channels().map((label,i)=>`<label class="trade-method"><input type="radio" name="channel" value="${i}" ${i===selected?'checked':''}>
      <span class="trade-logo trade-logo-${i}" aria-hidden="true">${i?'支':'微'}</span>${label}
      ${payout?`<small>${account(i)}</small>`:''}</label>`).join('')}</fieldset>`;
}
const channel=dialog=>Number(dialog.querySelector(':checked').value);
const sample=()=>({name:t('极光漫游','Polar Lights'),author:'Nori',price:12,
  preview:'<span class="store-preview"><img src="assets/store/aurora.jpg" alt=""></span>'});
const item=p=>`<div class="trade-product">${p.preview}<span><strong>${h(p.name)}</strong><small>${h(p.author)}</small></span><b>${money(p.price*100)}</b></div>`;

export function showOrders(product){
  const render=modal();
  function list(){
    render(t('我的订单','My orders'),(orders.length?orders.map((order,i)=>
      `<button class="trade-record" data-trade="${i}">${item(order)}<small>${channels()[order.method]} · ${t('模拟支付完成','Simulated payment')} ›</small></button>`).join(''):
      `<div class="trade-empty">${t('还没有演示订单','No demo orders yet')}</div>`)+hint(),
      button('sample',t('体验支付','Try checkout'),true),key=>key==='sample'?pay(sample()):receipt(orders[Number(key)]));
  }
  function pay(p){
    render(t('确认订单','Review order'),item(p)+methods(0)+hint(),
      `<span>${t('应付','Total')} <b>${money(p.price*100)}</b></span>`+button('pay',t('模拟支付','Simulate payment'),true),
      (_,dialog)=>{
        const order={...p,method:channel(dialog),time:new Date().toLocaleString()};
        orders.unshift(order);
        receipt(order);
      });
  }
  function receipt(order){
    render(t('支付演示完成','Payment preview complete'),item(order)+line(t('支付方式','Method'),channels()[order.method])+
      line(t('演示时间','Preview time'),h(order.time))+hint(),button('orders',t('我的订单','My orders'))+button('close',t('完成','Done'),true),list);
  }
  if(product)pay(product);else list();
}

const available=()=>26850-withdrawals.reduce((total,row)=>total+row.cents,0);
export function incomePanel(){
  const balance=available();
  return `<section class="income-panel">
    <div class="income-summary">
      <div class="income-balance"><div>${t('可提现金额','Available balance')} ${badge()}</div>
        <strong>${money(balance)}</strong>
        <button class="kd-primary" data-pub="withdraw" ${balance?'':'disabled'}>${t('申请提现','Withdraw')} ↗</button>
      </div>
      <div>${line(t('待结算','Pending settlement'),money(3250))}
        ${line(t('提现处理中','Withdrawals pending'),money(26850-balance))}
        ${line(t('累计收益','Total earnings'),money(30100))}</div>
    </div>
    <p class="trade-hint">${t('页面金额与收款账户均为示例。提现演示不会转账，退出账户后清除记录。','Sample balances and accounts. No transfers are made. Sign out to clear the preview.')}</p>
    <h2>${t('提现记录','Withdrawal history')}</h2>
    ${withdrawals.map(row=>`<div class="income-row"><span>${channels()[row.method]} · ${account(row.method)}<small>${h(row.time)}</small></span>
      <strong>${money(row.cents)}</strong><span class="trade-badge">${t('模拟处理中','Simulated · pending')}</span></div>`).join('')||
      `<div class="kd-empty">${t('暂无提现记录','No withdrawals yet')}</div>`}
  </section>`;
}
export function showWithdrawal(update){
  const limit=available();
  if(!limit)return;
  const render=modal();
  let method=0,value='';
  function edit(){
    render(t('申请提现','Withdraw'),methods(method,true)+
      `<label for="trade-amount">${t('提现金额','Amount')}</label>
      <div class="trade-input">¥ <input type="text" inputmode="decimal" autocomplete="off" placeholder="0.00" id="trade-amount" aria-describedby="trade-info" value="${h(value)}">
      ${button('all',t('全部提现','All'))}</div>
      <small role="status" id="trade-info"></small>${hint()}`,button('close',t('取消','Cancel'))+button('next',t('下一步','Continue'),true),
      (key,dialog)=>{
        if(key==='all'){input.value=(limit/100).toFixed(2);validate();input.focus();return;}
        method=channel(dialog);value=input.value;
        const cents=parseAmount(value,limit);
        if(cents)confirmAmount(cents);
      });
    const input=document.getElementById('trade-amount'),dialog=input.closest('dialog');
    function validate(){
      const amount=parseAmount(input.value,limit);
      input.setAttribute('aria-invalid',String(!!input.value&&!amount));
      dialog.querySelector('[data-trade=next]').disabled=!amount;
      dialog.querySelector('small[role=status]').textContent=input.value&&!amount?
        t(`请输入 0.01 至 ${money(limit)} 之间的金额，最多两位小数。`,`Enter 0.01 to ${money(limit)} with up to two decimal places.`):
        t('可提现 ','Available ')+money(limit);
    }
    input.oninput=validate;validate();input.focus();
  }
  function confirmAmount(cents){
    render(t('确认提现','Confirm withdrawal'),
      line(t('收款账户','Account'),channels()[method]+' · '+account(method))+
      line(t('提现金额','Amount'),money(cents))+line(t('提现后余额','Remaining balance'),money(limit-cents))+hint(),
      button('back',t('返回修改','Edit'))+button('confirm',t('模拟提交','Simulate request'),true),key=>{
        if(key==='back')return edit();
        withdrawals.unshift({cents,method,time:new Date().toLocaleString()});
        update();
        render(t('提现演示已提交','Withdrawal simulated'),
          `<div class="trade-result">${check}${money(cents)}</div>`+hint(),
          button('close',t('查看提现记录','View history'),true));
      });
  }
  edit();
}
