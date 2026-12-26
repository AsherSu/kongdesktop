// Each group starts from a fresh page. = capture, @ CSS, ~ input, + file, ! keyboard.
module.exports=async group=>{
 const creator=['hub:login','hub:signin:creator'];
 const studio=[...creator,'page:3'];
 const account=[...creator,'page:4'];
 const explore=[...creator,'page:1'];
 const pref=i=>'@[data-page-index="'+i+'"]';
 const kind=k=>'@input[name=publish-kind][value='+k+']';
 await group('本地组件','=全部组件','stock:3','=系统组件','stock:1','=已开启','stock:2','=已关闭','stock:0','~#local-query|时钟','=搜索组件','~#local-query|','step:clock:1','step:clock:-1','power:clock','power:clock',3700,'turn:stock:1','=组件列表第二页','pick:taskbar','=任务栏','section:1','=任务栏诊断','return','pick:icons','=桌面图标','section:1','=图标诊断','return','turn:stock:0','pick:organizer','=图标收纳','section:1','=收纳诊断','return');
 await group('组件详情','pick:time','=留白专注','slot:1','=第二个实例','lock','reset','section:1','=运行诊断','check','return','pick:clock','=数字时钟','section:1','=时钟诊断','return','pick:sky','=晴空天气','grant','section:1','=天气诊断','return','pick:time','uninstall:time','=卸载确认','close');
 await group('Dock','pick:dock','=外观与布局','@[data-dock-toggle=reflection]','section:1','=动画与启动台','section:2','=显示与唤出','@[data-dock-toggle=showRunning]','section:3','=运行诊断','check','return');
 await group('灵动岛','pick:island','=首页','isle:category:clock','=时钟样式','isle:category:todos','=待办样式','section:1','=待办','isle:filter:1','isle:filter:2','isle:filter:3','isle:filter:0','isle:prev','isle:next','isle:new:selected','=新建待办','~#task-text|整理桌面','isle:saveTask:0','=待办已添加','section:2','=通知','isle:notice:water','=喝水提醒','isle:saveNotice:water','isle:toggle:water','section:3','=工具','isle:toggle:stash','isle:toggle:stash','section:4','=设置','isle:toggle:idle','isle:glass','section:5','=详情','return');
 await group('模板','local:0','=模板列表','load:home','=当前桌面详情','specSlot:time:1','=多实例参数','close','load:sea','=晚间工作台与缺失资源','close','load:morning','=晨间阅读模板详情','close','deleteLocal:template:sea','=删除模板','close','save','=保存为模板','~#title|测试模板','store','=保存结果');
 await group('壁纸','local:1','=壁纸列表','previewWall:mist','=静态大图','!ArrowRight','=下一张','!ArrowLeft','close','previewWall:aurora','=动态大图','playback','=暂停预览','playback','moveWall:aurora:1','close','deleteLocal:wall:dunes','=删除壁纸','confirmLocal:wall:dunes','=删除结果');
 await group('皮肤','local:3','=皮肤列表','skinFilter:1','=Dock 皮肤','dress:dock:ice','skinFilter:2','=灵动岛皮肤','dress:island:rose','uninstall:rose','=卸载皮肤','close','skinFilter:0','skins','=探索皮肤未登录');
 await group('兑换分享码','redeem','=输入安装码或模板码','~#redeem|bad','resolve','=错误提示','~#redeem|p-bugs-32','!Enter','=组件兑换详情','close','!Control+k','=兑换历史','recall:bug','resolve','close','redeem','~#redeem|T-MORN-62','resolve','=模板兑换详情','close','redeem','~#redeem|P-ROSE-21','resolve','=皮肤兑换详情','close','redeem','=历史记录列表','close');
 await group('登录与权限','page:1','=探索未登录','page:4','=个人中心未登录','hub:login','=选择账号','hub:signin:member','=普通用户','@[popovertarget=account-menu]','=头像菜单','hub:logout','=退出登录','info','=版本和作者','close');
 await group('探索',...explore,'=热门全部','hub:scope:1','=关注','hub:scope:0','hub:category:1','=桌面模板','hub:category:3','=桌面壁纸','hub:category:2','=桌面组件','hub:category:10','=皮肤','hub:category:0','turn:works:1','=探索第二页','turn:works:0','~#query|P-BUGS-32','=搜索分享码','!Enter','=作品详情','hub:back');
 await group('作品',...explore,'hub:show:wall-forest','=壁纸详情','hub:share','=分享链接','close','hub:report','=举报作品','close','hub:rate','=评分','hub:stars:5','hub:snapshot','=晒桌面待发','~#comment|桌面效果很好','hub:comment','=评价已发布','hub:author:森屿','=作者页','hub:back','hub:back','hub:show:template-t2','=模板作品详情','hub:back');
 await group('个人中心',...account,'=已获取','hub:library:1','=已获取模板','hub:library:3','=已获取壁纸','hub:library:2','=已获取组件','hub:library:10','=已获取皮肤','hub:library:0','cloud:1','cloud:2','cloud:0','hub:show:part-time','=组件作品详情','hub:back','hub:my:1','=收藏','hub:my:2','=关注','hub:my:3','=粉丝','hub:my:4','=消息列表','hub:message:0','=消息详情','hub:deleteMessage:0','=删除确认','hub:confirmMessage:0','hub:read','=全部已读');
 await group('个人资料',...account,'hub:edit','=编辑资料','@#change-email','=更改邮箱','@#cancel-contact','@#change-phone','=更改手机','@#cancel-contact','~#nickname|林屿测试','hub:profile','=保存资料');
 await group('创作者中心',...studio,'=我的作品','hub:studio:1','=草稿箱','hub:studio:2','=审核中','hub:studio:3','=已发布','hub:studio:4','=已驳回','hub:draft:2','=修改驳回作品','hub:editorBack','hub:studio:3','hub:draft:1','=更新已发布作品');
 await group('发布作品',...studio,'hub:new','=新建模板',kind('wall'),'=壁纸投稿',kind('part'),'=组件投稿',kind('skin'),'=皮肤投稿',kind('template'),'~#submission-name|分享我的桌面','~#introduction|## 使用说明','@[data-md=preview]','=Markdown 预览','@[data-md=edit]','hub:submit','=封面必传提示','+#upload-cover','=封面上传','@#rights','hub:submit','=提交审核','@main [data-act^="hub:draft"]','=审核进度','close');
 await group('草稿',...studio,'hub:new','~#submission-name|新草稿','hub:editorBack','=离开确认','@[data-leave=save]','hub:studio:1','=已保存草稿','@main [data-act^="hub:draft"]','=继续编辑');
 await group('设置','hub:settings','=通用','@[data-pref-action=edit-data]','=修改数据目录',pref(1),'=性能设置',pref(2),'=权限管理','@[data-permission]','=权限明细',pref(3),'=问题反馈',pref(4),'=关于','@[data-pref-action=update]',1050,'=检查更新','@[data-pref-action=back]');
 await group('备份恢复','!Control+,','@[data-pref-action=backup]',400,'=备份成功','@[data-pref-action=restore]','=恢复确认','@[data-pref-action=cancelRestore]','@[data-pref-action=restore]','@[data-pref-action=confirmRestore]',350,'=恢复完成');
};
