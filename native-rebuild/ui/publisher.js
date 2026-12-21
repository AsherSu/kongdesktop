import {incomePanel,showWithdrawal,resetTradePreview} from './commerce.js';
import {escapeHTML as h,arrow} from './dom.js';
import {t,getLanguage} from './localization.js';
import {sectionName} from './design/shell.js';
import {localWallpaperId,saveTemplateDialog} from './desktop-templates.js';
import {readCover} from './cover-image.js';
import {widgetControls,editWidget,validWidget} from './store-widgets.js';
import {categories,storeWidgetsEnabled,publicationCaption,publicationPreview,publicationDetails,category,reviewStatus} from './publication.js';

const empty=(author='')=>({name:'',author,intro:'',source:'',cover:''});
const isLocalPaper=item=>localWallpaperId(item.id)&&!item.official&&!item.missing;
const button=(key,label,cls='kd-button')=>`<button type="button" class="${cls}" data-pub="${key}">${label}</button>`;
const icon=path=>`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const historyIcon=icon('<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3.5 2"/>');
const lockIcon=icon('<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 4v3"/>');
const publishedLabel=()=>t('我的作品','My works');
const backLabel=()=>t('发布作品','Publish');
const publishNote=()=>t('文件将上传至公开空间，作品经管理员审核通过后公开展示。','Files are public. Listings become public after admin approval.');
function storeError(code) {
  return ({
    'store-unconfigured':t('服务器尚未配置七牛云上传。','Cloud uploads are not configured.'),
    'store-source-invalid':t('源文件不可用，请重新选择。','Source unavailable. Select it again.'),
    'store-too-large':t('封面上限 100 MB，作品上限 1 GB。','Covers can be up to 100 MB and submissions up to 1 GB.'),
    'store-verification-failed':t('上传校验失败或凭证已过期，请重试。','Verification failed or upload expired. Try again.'),
    'store-upload-failed':t('上传到七牛云失败，请重试。','Upload to Kodo failed. Try again.'),
    'invalid-response':t('服务器返回的发布信息无效，请刷新我的作品确认结果。','Invalid response. Refresh your publications to check the result.'),
    'auth-required':t('请先登录','Please sign in first'),
    'invalid-command':t('请检查作品信息和文件格式。','Check your listing and file format.')
  })[code]||t('暂时无法提交，请检查网络后重试。','Unable to submit. Check your connection and retry.');
}
function sourceLabels(type) {
  if(type==='widget')return {
    title:t('组件样式','Widget style'),placeholder:t('选择组件样式','Choose a widget style'),
    extra:'',
    help:t('选择组件后，可在预览区调整默认样式。','Choose a widget and adjust its defaults in the preview.')
  };
  if(type==='wallpaper')return {
    title:t('壁纸来源','Wallpaper source'),placeholder:t('选择本地壁纸','Choose a local wallpaper'),
    extra:'',
    help:t('可选择个人图片或视频，最大 1 GB。','Choose a personal image or video up to 1 GB.')
  };
  return {
    title:t('模板来源','Template source'),placeholder:t('选择本地桌面模板','Choose a local desktop template'),
    extra:button('snapshot',t('保存当前桌面','Save current desktop'),'publish-link'),
    help:t('公开副本包含布局和所用壁纸，会排除待办、相册和本地快捷方式。','The public copy shares layout and wallpapers. Tasks, photos and local shortcuts are excluded.')
  };
}

export function createPublisher(send,getWallpaper,sendStore,onLogin) {
  let state,root,language,choices=[],saving=false,reading=false,saveDialog,accountId='';
  let serial=0,posting=0,loading=0,page=1,total=null,records=[],readError=false,notice='';
  const defaultType=Object.keys(categories())[0];
  let review='all',type=defaultType,view='history',selected,historyScroll=0,formScroll=0;
  const drafts={template:empty(),wallpaper:empty(),widget:empty()};
  const current=()=>drafts[type];
  const available=()=>type==='widget'?choices:type==='wallpaper'?getWallpaper().library.filter(isLocalPaper):state.items;
  const source=()=>available().find(p=>p.id===current().source&&!p.todos);
  const sourceName=item=>!item?'':type==='widget'?t(item.name,item.en):item.title||item.name||'';
  const busy=()=>saving||posting!==0||reading;
  const find=selector=>root.querySelector(selector);
  const focus=selector=>find(selector)?.focus({preventScroll:true});
  function feedback(text) {
    const status=find('[role=status]');
    if(status)status.textContent=text||publishNote();
  }
  function lock() {
    if(view!=='form'||!find('form'))return;
    find('.publish-body').disabled=busy();
    find('form').setAttribute('aria-busy',String(busy()));
    for(const el of root.querySelectorAll('[role=tab],[data-pub=history],[type=submit]'))el.disabled=busy();
  }
  function submit(fields) {
    if(busy()||!accountId)return;
    if(type==='wallpaper'&&source()?.bytes>2**30)return feedback(storeError('store-too-large'));
    if(current().cover)fields.cover=current().cover;
    posting=++serial;
    if(!sendStore('publish',{...fields,requestId:posting})){
      posting=0;return feedback(storeError('invalid-command'));
    }
    lock();feedback(t('正在提交作品，请稍候…','Submitting your work…'));
  }
  function loadHistory(next=1) {
    if(!accountId||loading)return;
    loading=++serial;readError=false;
    if(!sendStore('mine',{page:next,requestId:loading})){loading=0;readError=true;}
    if(view==='history'&&root?.isConnected)gallery();
  }
  function preview() {
    const d=current(),base=source();
    const product=type==='widget'&&base?{...base,options:d.options}:type==='wallpaper'?{...d,kind:type}:d;
    find('.publish-preview').innerHTML=publicationPreview(product,base?.details,getWallpaper())+publicationCaption(d);
    if(type==='widget')find('.widget-editor').innerHTML=base?widgetControls(base,d.options):'';
  }
  function sources() {
    const d=current(),select=find('[name=source]');
    const items=available(),labels=sourceLabels(type);
    const hasSource=items.some(item=>!item.todos);
    if(!items.some(item=>item.id===d.source&&!item.todos))d.source='';
    const papers=type==='template'?source()?.details?.wallpapers:undefined;
    const hint=papers?.some(p=>p.id.startsWith('custom-system-'))?
      t('此模板包含 Windows 壁纸，发布后图片将公开。','This template includes Windows wallpaper images that will be public when published.'):
      papers?.length===0?t('此模板不含壁纸，应用时会保留原壁纸。','This template has no wallpaper. Applying it keeps the current background.'):
      type==='wallpaper'&&!hasSource?t('暂无个人壁纸，可在「桌面设计」中添加。','Add a personal wallpaper in Desktop design.'):
      type==='template'&&!hasSource?t('暂无可用模板，可先保存当前桌面。','Save the current desktop to create a template.'):labels.help;
    find('[data-source-help]').textContent=hint;
    select.innerHTML=`<option value="">${labels.placeholder}</option>`+items.map(item=>
      `<option value="${h(item.id)}" ${item.todos?'disabled':''}>${h(sourceName(item))}${item.todos?t('（含待办，不能发布）',' (contains tasks)'):''}</option>`).join('');
    select.value=d.source;
    preview();
  }
  function choose(item) {
    const d=current();
    if(!d.name||d.name===d.suggested)d.name=sourceName(item).slice(0,60);
    d.suggested=sourceName(item).slice(0,60);
    d.source=item?.id||'';
    if(type==='widget')d.options=item?{...item.options}:undefined;
    find('[name=title]').value=d.name;
    sources();feedback();
  }
  function panel() {
    const d=current(),labels=sourceLabels(type),form=find('form');
    for(const tab of root.querySelectorAll('[role=tab]')){
      const active=tab.dataset.type===type;
      tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;
    }
    form.setAttribute('aria-labelledby','publish-'+type);
    form.innerHTML=`<fieldset class="publish-body"><div class="publish-main">
      <div class="publish-field"><div class="publish-between"><label for="publish-source">${labels.title}</label>${labels.extra}</div>
        <div class="publish-source"><select id="publish-source" name="source" aria-required="true" aria-label="${labels.title}"></select></div>
        <small data-source-help></small></div>
      <input hidden type="file" accept="image/jpeg,image/webp,image/png" data-file="cover">
      <div class="publish-fields"><label class="publish-field">${t('作品名称','Title')}<input name="title" required maxlength="60" placeholder="${t('给作品起个名字','Name your creation')}" value="${h(d.name)}"></label>
        <label class="publish-field">${t('作者昵称','Creator')}<input name="author" required maxlength="36" placeholder="${t('作品展示的署名','Your display name')}" value="${h(d.author)}"></label></div>
      <div class="publish-field"><div class="publish-between"><label for="publish-intro">${t('作品介绍','Description')}</label><small data-length>${d.intro.length} / 300</small></div>
        <textarea id="publish-intro" name="intro" required maxlength="300" placeholder="${t('介绍设计思路、使用场景和特色','Describe your design and what makes it useful')}">${h(d.intro)}</textarea></div>
    </div><aside class="publish-side"><div class="publish-between"><h2>${t('作品预览','Listing preview')}</h2>
      ${type==='widget'?d.cover?`<span class="widget-cover"><img src="${h(d.cover)}" alt="">${button('clear',t('恢复默认封面','Restore default'),'publish-link')}</span>`:
        button('cover',t('上传封面 · 100 MB 以内','Upload cover · Up to 100 MB'),'publish-link'):'<small>16:9</small>'}</div>
      <div class="publish-preview"></div>
      ${type==='widget'?'<fieldset class="widget-editor"></fieldset>':`<div class="publish-cover">${d.cover?
        button('clear',t('恢复默认封面','Restore default')):button('cover',t('上传封面','Upload cover'))}
        <small>${d.cover?t('已使用自选封面','Custom cover'):t('JPG / PNG / WebP · 100 MB 以内','JPG / PNG / WebP · Up to 100 MB')}</small></div>`}
    </aside></fieldset><footer class="publish-between"><span role="status">${publishNote()}</span>
      <button type="submit" class="kd-primary">${t('提交审核','Submit for review')}</button></footer>`;
    sources();lock();
    form.onsubmit=event=>{
      event.preventDefault();
      if(!source()){
        find('.publish-source [role=combobox]')?.focus();
        return feedback(available().some(item=>!item.todos)?labels.placeholder:find('[data-source-help]').textContent);
      }
      const fields={name:d.name.trim(),author:d.author.trim(),intro:d.intro.trim(),price:0,source:d.source};
      if(!fields.name||!fields.author||!fields.intro)return feedback(t('请完整填写作品信息。','Complete the listing details.'));
      if(type==='widget')fields.options={...d.options};
      if(type==='wallpaper')fields.kind='wallpaper';
      submit(fields);
    };
    form.oninput=event=>{
      const el=event.target;
      if(el.dataset.option)return editWidget(root,source(),d.options,el);
      if(el.name==='source')return choose(available().find(item=>item.id===el.value&&!item.todos));
      if(['author','title','intro'].includes(el.name)){
        d[el.name==='title'?'name':el.name]=el.value;
        if(el.name==='intro')find('[data-length]').textContent=d.intro.length+' / 300';
        else find('.publish-preview .store-caption').outerHTML=publicationCaption(d);
      }
    };
    form.onchange=loadFile;
  }
  async function loadFile(event) {
    const input=event.target,file=input.files?.[0],d=current();
    if(!file||busy()||!accountId)return;
    reading=true;lock();feedback();
    try {
      const cover=await readCover(file);
      if(d!==current())return;
      d.cover=cover;
      if(root.isConnected){panel();feedback(t('文件已载入，可继续编辑。','File loaded. You can keep editing.'));}
    } catch {
      if(d===current())feedback(t('请选择 100 MB 以内的 JPG、PNG 或 WebP 图片。','Choose a JPG, PNG or WebP up to 100 MB.'));
    } finally {input.value='';if(d===current()){reading=false;lock();}}
  }
  function formView(restore=false) {
    view='form';
    root.innerHTML=`<div class="ModuleToolbar"><h1>${backLabel()}</h1>
      ${button('history',`${historyIcon}${publishedLabel()}<span class="publish-count">${total??'–'}</span>`)}</div>
      <div class="store-content publish-content"><header><div class="store-tabs" role="tablist" aria-label="${t('发布类型','Publication type')}">
      ${Object.entries(categories()).map(([key,label])=>`<button type="button" role="tab" id="publish-${key}" data-type="${key}" aria-controls="publish-panel">${label}</button>`).join('')}
      </div></header><form id="publish-panel" role="tabpanel"></form></div>`;
    panel();
    if(restore){find('.publish-content').scrollTop=formScroll;focus('[data-pub=history]');}
  }
  function studioHeader(){
    return `<div class="ModuleToolbar"><h1>${sectionName('publish')}</h1>
      ${button('return','＋ '+backLabel(),'kd-primary')}</div>
      <div class="store-content publish-content"><header>
        <div class="store-tabs" role="group" aria-label="${sectionName('publish')}">
          <button data-pub="history" aria-pressed="${view==='history'}">${publishedLabel()}</button>
          <button data-pub="income" aria-pressed="${view==='income'}">${t('收益与提现','Earnings')}</button>
        </div>
        ${view==='history'?button('refresh',t('刷新','Refresh'),'kd-button studio-refresh'):''}
      </header>`;
  }
  function income(){
    view='income';
    root.innerHTML=studioHeader()+incomePanel()+'</div>';
    focus('[data-pub=income]');
  }
  function gallery(){
    view='history';
    const pages=Math.ceil((total||0)/50);
    const status=loading?t('正在加载…','Loading…'):readError?t('读取发布记录失败，请重试。','Could not load publications. Try again.'):'';
    const statuses=['all','PENDING','APPROVED','REJECTED'];
    const visible=records.filter(p=>review==='all'||p.status===review);
    const stats=statuses.map(key=>{
      const count=key==='all'?total:records.filter(p=>p.status===key).length;
      const label=key==='all'?t('作品总数','Total works'):reviewStatus({status:key});
      return `<button data-review="${key}" aria-pressed="${key===review}"><span>${label}</span>
        <strong>${total===null?'—':count}</strong></button>`;
    }).join('');
    const rows=visible.map(p=>`<button type="button" class="studio-work" data-publication="${h(p.id)}">
      ${publicationPreview(p)}<span><strong>${h(p.name)}</strong><small>${category(p)} · ${h(p.author)}</small></span>
      <time>${h(new Date(p.publishedAt).toLocaleDateString())}</time>
      <span class="studio-status ${p.status}">${reviewStatus(p)}</span><span aria-hidden="true">›</span></button>`).join('');
    root.innerHTML=studioHeader()+`
      <div class="publish-notice" role="status">${h([notice,status].filter(Boolean).join(' '))}</div>
      <div class="studio-stats" role="group" aria-label="${t('按审核状态筛选','Filter by review status')}">${stats}</div>
      <div class="studio-list"><h2>${t('投稿记录','Submissions')}${pages>1?`<small>${t('审核状态按当前页统计和筛选','Status counts and filters apply to this page')}</small>`:''}</h2>
      ${rows||(status?'':`<div class="kd-empty">${review==='all'?t('还没有投稿记录。','No submissions yet.'):t('当前页暂无此状态的作品','No matching works on this page')}</div>`)}</div>
      ${pages>1&&!loading?`<footer class="publish-pager">${page>1?button('prev',t('上一页','Previous')):''}
        <span>${page} / ${pages}</span>${page<pages?button('next',t('下一页','Next')):''}</footer>`:''}</div>`;
    find('[data-pub=refresh]').disabled=!!loading;
    find('.publish-content').scrollTop=historyScroll;
    if(selected)focus(`[data-publication="${selected}"]`);
  }
  function inspect(id) {
    const p=records.find(p=>p.id===id);
    if(!p)return gallery();
    selected=id;view='detail';
    root.innerHTML=`<div class="ModuleToolbar"><div class="publish-heading">
      <button class="publish-back" type="button" data-pub="back" aria-label="${t('返回我的作品','Back to my works')}">${arrow}</button>
      <h1>${t('发布详情','Publication details')}</h1></div><div class="toolbar-side right"><span class="publish-locked">${lockIcon}${t('仅查看','Read only')}</span>
      ${button('return',backLabel(),'publish-link')}</div></div>
      <div class="store-content publish-content">${publicationDetails(p)}</div>`;
    focus('[data-pub=back]');
  }
  function click(event) {
    const el=event.target.closest('button');
    if(!el||busy())return;
    const {type:next,pub,publication}=el.dataset;
    if(pub==='login')return onLogin();
    if(!accountId)return;
    if(next&&next!==type&&Object.hasOwn(categories(),next)){
      const author=current().author;
      type=next;current().author||=author;
      panel();return;
    }
    if(pub==='income')return income();
    if(pub==='withdraw')return showWithdrawal(()=>{
      if(root?.isConnected&&view==='income')income();
    });
    if(el.dataset.review){
      review=el.dataset.review;historyScroll=0;selected=null;
      gallery();focus(`[data-review="${review}"]`);return;
    }
    if(pub==='history'){
      if(view==='form')formScroll=find('.publish-content').scrollTop;
      historyScroll=0;selected=null;notice='';view='history';
      if(loading)gallery();else loadHistory();
      focus('[data-pub=history]');return;
    }
    if(['next','prev','refresh'].includes(pub)){
      historyScroll=0;selected=null;notice='';
      return loadHistory(page+(pub==='next'?1:pub==='prev'?-1:0));
    }
    if(publication){historyScroll=find('.publish-content').scrollTop;inspect(publication);return;}
    if(pub==='back')return gallery();
    if(pub==='return')return formView(true);
    if(pub==='snapshot'&&!saveDialog?.open){
      const owner=accountId;
      saveDialog=saveTemplateDialog((action,fields)=>{
        if(owner!==accountId||busy()||!send(action,fields))return false;
        saving=true;lock();feedback(t('正在保存桌面…','Saving desktop…'));return true;
      },{publishing:true});
    }
    if(pub==='cover')find('[data-file=cover]').click();
    if(pub==='clear'){current().cover='';panel();focus('[data-pub=cover]');}
  }
  function draw() {
    if(!accountId){
      view='login';
      root.innerHTML=`<div class="ModuleToolbar"><h1>${sectionName('publish')}</h1></div>
        <div class="store-content publish-content publish-login"><div>${lockIcon}<h2>${t('请先登录','Please sign in first')}</h2>
        <p>${t('登录后即可发布作品，查看审核进度。','Sign in to publish your work and track reviews.')}</p>
        ${button('login',t('去登录','Sign in'),'kd-primary')}</div></div>`;
      return;
    }
    if(view==='income')income();else if(view==='history')gallery();else if(view==='detail')inspect(selected);else formView();
    if(storeWidgetsEnabled&&!choices.length)fetch('assets/store/widgets.json').then(r=>r.json()).then(items=>{
      choices=items.filter(validWidget);
      if(root?.isConnected&&view==='form'&&type==='widget')sources();
    }).catch(()=>{
      if(root?.isConnected&&view==='form'&&type==='widget')feedback(t('组件目录加载失败，请重新进入。','Could not load widget styles. Reopen this tab.'));
    });
    if(!posting&&!loading)loadHistory(page);
    if(posting)feedback(t('正在提交作品，请稍候…','Submitting your work…'));
  }
  function accountChanged(account) {
    const id=account?.status==='signed-in'?account.id:'';
    if(accountId===id)return;
    resetTradePreview();
    accountId=id;
    if(saveDialog?.open)saveDialog.close();
    for(const key of Object.keys(drafts))drafts[key]=empty();
    type=defaultType;view='history';review='all';records=[];total=null;selected=null;page=1;
    posting=loading=historyScroll=formScroll=0;saving=reading=readError=false;notice='';
    if(root?.isConnected)draw();
  }
  return {
    accountChanged,
    mount(host,message,account) {
      state=message||{items:[]};
      accountChanged(account);
      if(root?.isConnected&&language===getLanguage())return;
      language=getLanguage();
      root=document.createElement('section');root.className='template-store publisher';root.onclick=click;
      root.onkeydown=event=>{
        if(event.key!=='Escape'||!['income','detail','form'].includes(view)||event.defaultPrevented||busy())return;
        if(view==='form')formScroll=find('.publish-content').scrollTop;
        event.preventDefault();gallery();
      };
      host.replaceChildren(root);draw();
    },
    wallpaperChanged() {
      if(root?.isConnected&&view==='form'&&type==='wallpaper')sources();
    },
    receive(message) {
      state=message;
      if(!accountId)return;
      if(saving&&(message.createdId||message.notice)){
        saving=false;
        const added=message.items.find(item=>item.id===message.createdId&&!item.todos);
        if(added)choose(added);
        if(root?.isConnected)feedback(message.notice);
      }
      if(root?.isConnected&&view==='form'){sources();lock();}
    },
    receiveStore(message) {
      if(!accountId)return;
      if(message.action==='mine'){
        if(!loading||message.requestId!==loading)return;
        loading=0;readError=message.status!=='ready';
        if(!readError){records=message.publications;page=message.page;total=message.total;}
        if(!root?.isConnected)return;
        if(view==='form')find('.publish-count').textContent=readError?'–':total;
        if(view==='history'){
          const active=root.contains(document.activeElement)?document.activeElement.dataset.pub:null;
          gallery();
          if(active)focus(`[data-pub="${active}"]`);
        }
        if(view==='detail')inspect(selected);
        return;
      }
      if(!posting||message.requestId!==posting)return;
      posting=0;
      if(message.status!=='ready'){
        if(root?.isConnected){lock();feedback(storeError(message.error));}
        return;
      }
      drafts[type]=empty(current().author);selected=message.publication.id;
      historyScroll=formScroll=0;page=1;view='history';review='all';loading=0;
      records=[message.publication];total=null;
      notice=message.publication.status==='PENDING'?t('已提交，等待管理员审核。','Submitted for administrator review.'):
        t('已提交，审核状态已更新。','Submitted. Review status updated.');
      if(root?.isConnected)loadHistory();
    }
  };
}
