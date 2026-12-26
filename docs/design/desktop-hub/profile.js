// The offline country list uses Chinese names. China also has province and city options.
const profileCountries=['中国',...`
阿富汗 阿尔巴尼亚 阿尔及利亚 安道尔 安哥拉 安提瓜和巴布达 阿根廷 亚美尼亚 澳大利亚 奥地利 阿塞拜疆
巴哈马 巴林 孟加拉国 巴巴多斯 白俄罗斯 比利时 伯利兹 贝宁 不丹 玻利维亚 波斯尼亚和黑塞哥维那 博茨瓦纳 巴西 文莱 保加利亚 布基纳法索 布隆迪
佛得角 柬埔寨 喀麦隆 加拿大 中非 乍得 智利 哥伦比亚 科摩罗 刚果（布） 刚果（金） 哥斯达黎加 科特迪瓦 克罗地亚 古巴 塞浦路斯 捷克
丹麦 吉布提 多米尼克 多米尼加 厄瓜多尔 埃及 萨尔瓦多 赤道几内亚 厄立特里亚 爱沙尼亚 斯威士兰 埃塞俄比亚
斐济 芬兰 法国 加蓬 冈比亚 格鲁吉亚 德国 加纳 希腊 格林纳达 危地马拉 几内亚 几内亚比绍 圭亚那 海地 洪都拉斯 匈牙利
冰岛 印度 印度尼西亚 伊朗 伊拉克 爱尔兰 以色列 意大利 牙买加 日本 约旦 哈萨克斯坦 肯尼亚 基里巴斯 朝鲜 韩国 科威特 吉尔吉斯斯坦
老挝 拉脱维亚 黎巴嫩 莱索托 利比里亚 利比亚 列支敦士登 立陶宛 卢森堡
马达加斯加 马拉维 马来西亚 马尔代夫 马里 马耳他 马绍尔群岛 毛里塔尼亚 毛里求斯 墨西哥 密克罗尼西亚 摩尔多瓦 摩纳哥 蒙古 黑山 摩洛哥 莫桑比克 缅甸
纳米比亚 瑙鲁 尼泊尔 荷兰 新西兰 尼加拉瓜 尼日尔 尼日利亚 北马其顿 挪威 阿曼
巴基斯坦 帕劳 巴勒斯坦 巴拿马 巴布亚新几内亚 巴拉圭 秘鲁 菲律宾 波兰 葡萄牙 卡塔尔 罗马尼亚 俄罗斯 卢旺达
圣基茨和尼维斯 圣卢西亚 圣文森特和格林纳丁斯 萨摩亚 圣马力诺 圣多美和普林西比 沙特阿拉伯 塞内加尔 塞尔维亚 塞舌尔 塞拉利昂 新加坡 斯洛伐克 斯洛文尼亚 所罗门群岛 索马里 南非 南苏丹 西班牙 斯里兰卡 苏丹 苏里南 瑞典 瑞士 叙利亚
塔吉克斯坦 坦桑尼亚 泰国 东帝汶 多哥 汤加 特立尼达和多巴哥 突尼斯 土耳其 土库曼斯坦 图瓦卢
乌干达 乌克兰 阿联酋 英国 美国 乌拉圭 乌兹别克斯坦 瓦努阿图 梵蒂冈 委内瑞拉 越南 也门 赞比亚 津巴布韦
`.trim().split(/\s+/).sort(new Intl.Collator('zh-CN').compare)]

const profileRegions={
  北京:'',天津:'',
  河北:'石家庄 唐山 秦皇岛 邯郸 邢台 保定 张家口 承德 沧州 廊坊 衡水 雄安新区',
  山西:'太原 大同 阳泉 长治 晋城 朔州 晋中 运城 忻州 临汾 吕梁',
  内蒙古:'呼和浩特 包头 乌海 赤峰 通辽 鄂尔多斯 呼伦贝尔 巴彦淖尔 乌兰察布 兴安盟 锡林郭勒盟 阿拉善盟',
  辽宁:'沈阳 大连 鞍山 抚顺 本溪 丹东 锦州 营口 阜新 辽阳 盘锦 铁岭 朝阳 葫芦岛',
  吉林:'长春 吉林 四平 辽源 通化 白山 松原 白城 延边',
  黑龙江:'哈尔滨 齐齐哈尔 鸡西 鹤岗 双鸭山 大庆 伊春 佳木斯 七台河 牡丹江 黑河 绥化 大兴安岭',
  上海:'',
  江苏:'南京 无锡 徐州 常州 苏州 南通 连云港 淮安 盐城 扬州 镇江 泰州 宿迁',
  浙江:'杭州 宁波 温州 嘉兴 湖州 绍兴 金华 衢州 舟山 台州 丽水',
  安徽:'合肥 芜湖 蚌埠 淮南 马鞍山 淮北 铜陵 安庆 黄山 滁州 阜阳 宿州 六安 亳州 池州 宣城',
  福建:'福州 厦门 莆田 三明 泉州 漳州 南平 龙岩 宁德',
  江西:'南昌 景德镇 萍乡 九江 新余 鹰潭 赣州 吉安 宜春 抚州 上饶',
  山东:'济南 青岛 淄博 枣庄 东营 烟台 潍坊 济宁 泰安 威海 日照 临沂 德州 聊城 滨州 菏泽',
  河南:'郑州 开封 洛阳 平顶山 安阳 鹤壁 新乡 焦作 濮阳 许昌 漯河 三门峡 南阳 商丘 信阳 周口 驻马店 济源',
  湖北:'武汉 黄石 十堰 宜昌 襄阳 鄂州 荆门 孝感 荆州 黄冈 咸宁 随州 恩施 仙桃 潜江 天门 神农架',
  湖南:'长沙 株洲 湘潭 衡阳 邵阳 岳阳 常德 张家界 益阳 郴州 永州 怀化 娄底 湘西',
  广东:'广州 韶关 深圳 珠海 汕头 佛山 江门 湛江 茂名 肇庆 惠州 梅州 汕尾 河源 阳江 清远 东莞 中山 潮州 揭阳 云浮',
  广西:'南宁 柳州 桂林 梧州 北海 防城港 钦州 贵港 玉林 百色 贺州 河池 来宾 崇左',
  海南:'海口 三亚 三沙 儋州 五指山 琼海 文昌 万宁 东方 定安 屯昌 澄迈 临高 白沙 昌江 乐东 陵水 保亭 琼中',
  重庆:'',
  四川:'成都 自贡 攀枝花 泸州 德阳 绵阳 广元 遂宁 内江 乐山 南充 眉山 宜宾 广安 达州 雅安 巴中 资阳 阿坝 甘孜 凉山',
  贵州:'贵阳 六盘水 遵义 安顺 毕节 铜仁 黔西南 黔东南 黔南',
  云南:'昆明 曲靖 玉溪 保山 昭通 丽江 普洱 临沧 楚雄 红河 文山 西双版纳 大理 德宏 怒江 迪庆',
  西藏:'拉萨 日喀则 昌都 林芝 山南 那曲 阿里',
  陕西:'西安 铜川 宝鸡 咸阳 渭南 延安 汉中 榆林 安康 商洛',
  甘肃:'兰州 嘉峪关 金昌 白银 天水 武威 张掖 平凉 酒泉 庆阳 定西 陇南 临夏 甘南',
  青海:'西宁 海东 海北 黄南 海南 果洛 玉树 海西',
  宁夏:'银川 石嘴山 吴忠 固原 中卫',
  新疆:'乌鲁木齐 克拉玛依 吐鲁番 哈密 昌吉 博尔塔拉 巴音郭楞 阿克苏 克孜勒苏 喀什 和田 伊犁 塔城 阿勒泰 石河子 阿拉尔 图木舒克 五家渠 北屯 铁门关 双河 可克达拉 昆玉 胡杨河 新星 白杨',
  台湾:'台北 新北 桃园 台中 台南 高雄 基隆 新竹 嘉义 宜兰 苗栗 彰化 南投 云林 屏东 花莲 台东 澎湖 金门 连江',
  香港:'',澳门:''
}

function profileAge(birth,now=new Date()){
  if(!birth)return ''
  const [year,month,day]=birth.split('-').map(Number)
  const currentMonth=now.getMonth()+1
  const beforeBirthday=currentMonth<month||(currentMonth===month&&now.getDate()<day)
  const age=now.getFullYear()-year-Number(beforeBirthday)
  return age<0?'':age+' 岁'
}

function createProfileEditor(initial={}){
  // Each sample account keeps its handle when the nickname changes.
  const profile={handle:'linyu_6728',name:'林屿',gender:'男',birth:'2000-06-15',country:'中国',province:'浙江',city:'杭州',
    bio:'喜欢简洁的桌面，也喜欢有温度的小工具。',avatar:'',email:'linyu@example.com',phone:'13800006728',...initial}
  const labels={email:'邮箱',phone:'手机号'}
  const options=(items,selected,empty='不显示')=>['',...items].map(value=>
    `<option value="${value}" ${value===selected?'selected':''}>${value||empty}</option>`).join('')
  let save
  function open(portrait){
    const draft={...profile}
    const today=new Date()
    const pad=n=>String(n).padStart(2,'0')
    const maxDate=[today.getFullYear(),pad(today.getMonth()+1),pad(today.getDate())].join('-')
    modal('编辑资料',`<div id="profile-editor">
      <div class="profile-id">
        <div id="avatar-preview">${portrait}</div>
        <strong>@${profile.handle}</strong>
        <input id="profile-avatar" type="file" accept="image/png,image/jpeg,image/webp" hidden>
        <button id="upload-avatar" type="button">${icon('picture')}上传头像</button>
      </div>
      <div class="error" role="alert" id="avatar-error"></div>
      <div class="profile-fields profile-basics">
        <label>昵称<input id="nickname" required maxlength="18" value="${esc(profile.name)}"></label>
        <label>性别<select id="profile-gender">${options(['男','女','其他'],profile.gender,'未选择')}</select></label>
        <label for="profile-birth"><span class="spread">出生年月日<output id="profile-age" for="profile-birth">${profileAge(profile.birth)}</output></span>
          <input id="profile-birth" aria-label="出生年月日" aria-describedby="profile-age" type="date" min="1900-01-01" max="${maxDate}" value="${profile.birth}"></label>
      </div>
      <div class="profile-fields profile-location">
        <label>国家<select id="profile-country">${options(profileCountries,profile.country,'未选择')}</select></label>
        <label>省份或地区<select id="profile-region">${options(Object.keys(profileRegions),profile.province,'未选择')}</select></label>
        <label>城市<select id="profile-city"></select></label>
      </div>
      <label>简介<textarea id="bio" maxlength="100" rows="2" placeholder="介绍一下自己">${esc(profile.bio)}</textarea></label>
      <section class="profile-contacts"><div class="spread"><h3>联系方式</h3><small>仅自己可见</small></div>
        ${Object.entries(labels).map(([key,label])=>`<div class="contact-row"><span>${label}</span>
          <span id="bound-${key}"></span><button type="button" class="plain" id="change-${key}" aria-label="更改${label}">更改</button></div>`).join('')}
      </section></div>
      <div id="verify-contact" hidden></div>`,
      btn('取消','close')+btn('保存','hub:profile','primary'))
    dlg.classList.add('profile-dialog')
    const editor=$('#profile-editor'),panel=$('#verify-contact'),footer=dlg.querySelector('.df')
    const name=$('#nickname'),province=$('#profile-region'),city=$('#profile-city'),birth=$('#profile-birth')
    const country=$('#profile-country')
    const updateCities=selected=>{
      const list=profileRegions[province.value]
      city.parentElement.hidden=!list
      city.innerHTML=options(list?list.split(' '):[],selected,'未选择')
    }
    const updateRegion=()=>{
      province.parentElement.hidden=country.value!=='中国'
      province.value=country.value===profile.country?profile.province:''
      updateCities(country.value===profile.country?profile.city:'')
    }
    updateRegion()
    country.onchange=updateRegion
    province.onchange=()=>updateCities('')
    birth.oninput=()=>$('#profile-age').textContent=birth.validity.valid?profileAge(birth.value):''
    name.oninput=()=>name.setCustomValidity('')
    const upload=$('#profile-avatar'),avatarError=$('#avatar-error'),uploadBtn=$('#upload-avatar')
    const saveBtn=footer.querySelector('.primary')
    uploadBtn.onclick=()=>upload.click()
    upload.onchange=async()=>{
      const file=upload.files[0]
      if(!file)return
      upload.value=''
      avatarError.textContent=''
      if(!upload.accept.split(',').includes(file.type)||file.size>10*1024*1024){
        avatarError.textContent='请选择 10 MB 以内的 JPG、PNG 或 WebP 图片。'
        return
      }
      saveBtn.disabled=uploadBtn.disabled=true
      try{
        const bitmap=await createImageBitmap(file)
        const side=Math.min(bitmap.width,bitmap.height)
        const canvas=document.createElement('canvas')
        canvas.width=canvas.height=256
        canvas.getContext('2d').drawImage(bitmap,(bitmap.width-side)/2,(bitmap.height-side)/2,side,side,0,0,256,256)
        bitmap.close()
        draft.avatar=canvas.toDataURL('image/webp',.92)
        editor.querySelector('#avatar-preview').innerHTML=`<img class="portrait" src="${draft.avatar}" alt="头像预览">`
      }catch{avatarError.textContent='无法读取图片，请重新选择。'}
      finally{saveBtn.disabled=uploadBtn.disabled=false}
    }


    function displayContact(key){
      const value=draft[key]
      const masked=key==='phone'?value.slice(0,3)+'****'+value.slice(-4):value[0]+'***'+value.slice(value.indexOf('@'))
      $('#bound-'+key).textContent=masked+(value!==profile[key]?' · 已验证，待保存':'')
    }
    for(const key of Object.keys(labels)){
      displayContact(key)
      $('#change-'+key).onclick=()=>changeContact(key)
    }
    function changeContact(key){
      const mobile=key==='phone',label=labels[key]
      const scroll=dlg.scrollTop
      editor.hidden=footer.hidden=true
      panel.hidden=false
      $('#dh').textContent='更改'+label
      panel.innerHTML=`<form class="contact-form" autocomplete="off">
        <label>新${label}<input id="new-contact" required type="${mobile?'tel':'email'}" maxlength="${mobile?11:254}"
          placeholder="${mobile?'请输入 11 位中国大陆手机号':'name@example.com'}"></label>
        <div><label for="contact-code">验证码</label><div class="code-input">
          <input id="contact-code" inputmode="numeric" maxlength="6" placeholder="6 位验证码" disabled>
          <button id="send-code" type="button">获取验证码</button></div></div>
        <small role="status" id="code-status">离线验证不会发送${mobile?'短信':'邮件'}，验证码将在此处显示。</small>
        <div class="error" role="alert" id="contact-error"></div>
        <div class="actions"><button type="button" id="cancel-contact">取消</button>
          <button type="submit" class="primary" disabled>确认验证</button></div>
      </form>`
      dlg.scrollTop=0
      const field=$('#new-contact'),code=$('#contact-code'),send=$('#send-code'),status=$('#code-status')
      const verify=panel.querySelector('[type=submit]'),error=$('#contact-error'),hint=status.textContent
      let challenge=null
      const reset=()=>{
        challenge=null
        error.textContent=''
        code.value=''
        verify.disabled=code.disabled=true
        send.textContent='获取验证码'
        status.textContent=hint
      }
      const back=()=>{
        panel.hidden=true
        panel.replaceChildren()
        editor.hidden=footer.hidden=false
        $('#dh').textContent='编辑资料'
        dlg.scrollTop=scroll
        $('#change-'+key).focus({preventScroll:true})
      }
      $('#cancel-contact').onclick=back
      field.focus()
      field.oninput=reset
      code.oninput=()=>{error.textContent=''}
      send.onclick=()=>{
        const value=field.value.trim()
        if(mobile?!/^1[3-9]\d{9}$/.test(value):!field.validity.valid||!/^.+@[^@]+\.[^@]+$/.test(value)){
          error.textContent=mobile?'请输入有效的中国大陆手机号。':'请输入有效的邮箱地址。'
          return field.focus()
        }
        if(value.toLowerCase()===draft[key].toLowerCase()){
          error.textContent='请填写与当前绑定不同的'+label+'。'
          return field.focus()
        }
        reset()
        // Simulate the delivery step locally. No SMS or email service is connected.
        const pin=String(Math.floor(100000+Math.random()*900000))
        challenge={value,pin,expires:Date.now()+300000}
        status.innerHTML=`本地验证码 <b>${pin}</b>，5 分钟内有效。未发送${mobile?'短信':'邮件'}。`
        send.textContent='重新获取'
        verify.disabled=code.disabled=false
        code.focus()
      }
      panel.querySelector('form').onsubmit=event=>{
        event.preventDefault()
        if(!challenge||challenge.value!==field.value.trim()||Date.now()>=challenge.expires){
          reset()
          error.textContent='请重新获取验证码。'
          return
        }
        if(code.value!==challenge.pin){
          error.textContent='验证码不正确，请重新输入。'
          code.select()
          return
        }
        draft[key]=challenge.value
        displayContact(key)
        back()
      }
    }
    save=()=>{
      if(!dlg.open||!editor.isConnected||editor.hidden||saveBtn.disabled)return
      name.setCustomValidity(name.value.trim()?'':'请填写昵称')
      if(!name.reportValidity()||!birth.reportValidity())return
      Object.assign(profile,draft,{name:name.value.trim(),gender:$('#profile-gender').value,birth:birth.value,
        country:country.value,province:province.value,city:city.value,bio:$('#bio').value.trim()})
      closeDialog()
      render()
      toast('个人资料已保存')
    }
  }
  return {profile,open,save:()=>save?.()}
}

