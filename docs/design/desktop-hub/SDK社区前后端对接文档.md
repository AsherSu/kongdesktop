# SDK 社区前后端对接文档

版本：v1.0  
状态：实现前评审稿  
适用范围：`native-rebuild/ui` 桌面 Hub、`kong-server/yudao-module-kong`、`kong-admin`

## 1. 文档目标

这份文档把 `docs/design/desktop-hub/SDK社区设计文档.md` 和 `index.html?sdk=3` 的页面需求转换成可以直接开发和联调的接口约定。

文档先记录当前代码已经提供的能力，再记录 SDK 社区需要新增的接口、数据表、后台菜单和前端调用规则。实现阶段以前端、服务端和后台都以本文档为准。接口最终变更时，需要同步更新本文档、服务端控制器、桌面端 API 封装和后台 API 封装。

## 2. 当前代码基线

### 2.1 服务端已存在的能力

`kong-server/yudao-module-kong` 已提供以下能力。

| 能力 | 桌面端接口 | 说明 |
| --- | --- | --- |
| SDK 使用说明 | `GET /app-api/kong/sdk-guide` | `@PermitAll`，未登录可读取 |
| 后台编辑 SDK 使用说明 | `GET /admin-api/kong/sdk-guide`、`PUT /admin-api/kong/sdk-guide` | 需要 `kong:sdk-guide:query` 和 `kong:sdk-guide:update` |
| 作品列表和详情 | `GET /app-api/kong/works`、`GET /app-api/kong/works/{workId}` | 可复用到“作者的创作”和作品详情 |
| 作者主页 | `GET /app-api/kong/authors/{userId}` | 当前需要会员身份 |
| 点赞和收藏作品 | `PUT/DELETE /app-api/kong/me/likes/{workId}`、`PUT/DELETE /app-api/kong/me/favorites/{workId}` | 已有服务端实现 |
| 关注和粉丝 | `PUT/DELETE /app-api/kong/me/following/{userId}`、`GET /app-api/kong/me/following`、`GET /app-api/kong/me/followers` | 已有服务端实现 |
| 作品评价与回复 | `GET/POST /app-api/kong/works/{workId}/reviews`、`DELETE /app-api/kong/reviews/{reviewId}` | 这是作品评价模型，不直接作为 SDK 帖子回复模型 |
| 图片和文件上传 | `POST /app-api/kong/assets` 及后续校验接口 | 桌面端通过 `api.upload(file, purpose)` 封装 |
| 消息 | `GET/DELETE /app-api/kong/me/messages`、`GET /app-api/kong/me/messages/{messageId}`、`PUT /app-api/kong/me/messages/{messageId}/read` | 可接收帖子回复和点赞通知 |

### 2.2 前端和后台现有约定

- 桌面端 API 基础地址由 `service-endpoints.js` 提供，`createApi` 会拼接 `/app-api/kong`。
- 后台 axios 基础地址已经配置为 `/admin-api`，`src/api/kong/operations/index.ts` 使用 `/kong/...` 路径。
- 服务端返回 `CommonResult`。桌面端 `createApi` 和后台 axios 已经负责拆出 `data`。
- 桌面端请求必须带 `tenant-id`。认证请求由 `createApi` 自动带 Bearer token，并负责刷新令牌。
- 所有会产生写入的桌面端 POST 请求都要带 `Idempotency-Key`。值使用 UUID。
- 资源、帖子、回复和报告 ID 使用 UUID。用户 ID 延续当前系统的数字字符串格式。
- 公开 GET 接口使用 `@PermitAll`。需要登录的接口通过 `RequestGate` 校验 `member` 或 `creator`。
- `createApi` 已将 `/sdk-guide`、公开读取的 `/sdk/posts`、`/sdk/posts/{postId}`、`/sdk/posts/{postId}/replies`、`/sdk/examples` 和 `/sdk/examples/{exampleId}` 加入公开路径判断。受保护的 `mine`、作者资料和所有写操作继续要求会话。

### 2.3 设计稿和实现规则的优先级

`SDK社区设计文档.md` 是交互和产品规则的最高依据。`index.html?sdk=3` 作为视觉和内容示例使用。两者出现差异时按文档的最新规则实现，当前已确认的差异包括以下内容。

- 一级 Tab 使用“使用教程、创作者交流、最佳实践、我的”，“官方示例”只保留为早期原型名称。
- 使用教程以服务端 Markdown 正文为准，不把原型中的 QUICK START 卡片写死到客户端。
- 创作者交流不展示社区统计卡片，列表保留分类、摘要、作者、时间、点赞和回复信息。
- 互动主色沿用桌面 Hub 的蓝色主题变量，下载和发布按钮沿用桌面端主按钮样式。

## 3. SDK 社区页面和路由

桌面 Hub 侧边栏新增 `SDK 社区`，位置在 `探索` 和 `创作者中心` 之间。入口对未登录用户可见。

SDK 社区内部使用以下页面状态。它们是前端路由状态，不要求浏览器地址发生变化。

| 页面状态 | 一级 Tab | 登录要求 |
| --- | --- | --- |
| `sdk:tutorial` | 使用教程 | 公开 |
| `sdk:posts` | 创作者交流 | 公开 |
| `sdk:examples` | 最佳实践 | 公开 |
| `sdk:mine` | 我的 | 登录后可见，未登录展示登录引导 |
| `sdk:post/:postId` | 帖子详情 | 公开正文。作者资料和互动按钮按登录状态处理 |
| `sdk:example/:exampleId` | 最佳实践详情 | 公开 |
| `sdk:user/:userId` | 作者主页 | 登录后可见 |
| `sdk:publish` | 发布帖子 | 登录后可见 |

分页统一使用 `pageNo`，从 1 开始。创作者交流和我的页面每页 5 条。最佳实践每页 6 条。筛选或搜索变化时重置到第 1 页。

## 4. 接口总览

以下路径均相对于 `/app-api`。桌面端调用时传给 `createApi` 的路径去掉 `/app-api` 前缀，例如服务端路径 `/app-api/kong/sdk/posts` 在桌面端写为 `api.get('/sdk/posts', query)`。

### 4.1 SDK 使用说明

这一组接口已经存在。

| 方法 | 路径 | 身份 | 用途 |
| --- | --- | --- | --- |
| GET | `/kong/sdk-guide` | 公开 | 获取页面标题、Markdown 和更新时间 |

返回数据

```json
{
  "title": "如何使用 SDK",
  "markdown": "## 开始使用\n\n...",
  "updatedAt": "2026-12-28T10:00:00Z"
}
```

桌面端兼容 `markdown` 和 `content` 两个正文属性。服务端默认内容由 `CommunityService.DEFAULT_GUIDE` 提供。

### 4.2 创作者交流帖子

以下接口需要新增到 `AppCommunityController` 和 `CommunityService`。

| 方法 | 路径 | 身份 | 用途 |
| --- | --- | --- | --- |
| GET | `/kong/sdk/posts` | 公开 | 分页查询公开帖子 |
| GET | `/kong/sdk/posts/{postId}` | 公开 | 查询帖子详情 |
| POST | `/kong/sdk/posts` | 会员 | 发布帖子 |
| PUT | `/kong/sdk/posts/{postId}/visibility` | 会员且本人 | 设置公开或仅个人可见 |
| DELETE | `/kong/sdk/posts/{postId}` | 会员且本人 | 删除自己的帖子 |
| PUT | `/kong/sdk/posts/{postId}/like` | 会员 | 点赞 |
| DELETE | `/kong/sdk/posts/{postId}/like` | 会员 | 取消点赞 |
| PUT | `/kong/sdk/posts/{postId}/save` | 会员 | 收藏 |
| DELETE | `/kong/sdk/posts/{postId}/save` | 会员 | 取消收藏 |

帖子列表参数

| 参数 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `category` | `ALL/TIPS/ISSUES/CASES` | `ALL` | 帖子分类 |
| `pageNo` | integer | `1` | 页码 |
| `pageSize` | integer | `5` | 每页数量，限制 1 到 50 |
| `q` | string | 空 | 同时匹配标题和正文 |
| `authorId` | string | 空 | 作者主页使用 |
| `mine` | boolean | `false` | 仅允许登录用户使用，查询本人帖子 |
| `visibility` | `PUBLIC/PRIVATE/ALL` | `PUBLIC` | `mine=true` 时可用 |

发布请求

```json
{
  "category": "TIPS",
  "title": "我的第一个桌面组件",
  "bodyMd": "## 背景\n\n正文支持 Markdown。",
  "visibility": "PUBLIC"
}
```

字段校验

- `category` 必须是 `TIPS`、`ISSUES` 或 `CASES`。
- `title` 长度为 1 到 120 个字符。
- `bodyMd` 长度为 1 到 50000 个字符。
- 新帖子默认 `PUBLIC`。服务端忽略请求中的作者、点赞数、回复数、解决状态和时间字段。
- `Idempotency-Key` 必须是 UUID。重复请求返回第一次创建的帖子。

可见性请求

```json
{
  "visibility": "PUBLIC",
  "reason": "补充了复现步骤"
}
```

`visibility` 取值为 `PUBLIC` 或 `PRIVATE`。私人帖子只出现在作者的“我的帖子”中，帖子详情接口对其他用户返回 404。

### 4.3 帖子回复

| 方法 | 路径 | 身份 | 用途 |
| --- | --- | --- | --- |
| GET | `/kong/sdk/posts/{postId}/replies` | 公开 | 分页获取回复 |
| POST | `/kong/sdk/posts/{postId}/replies` | 会员 | 发布顶级回复或子回复 |
| DELETE | `/kong/sdk/replies/{replyId}` | 会员且本人 | 删除自己的回复 |

回复列表参数为 `pageNo`、`pageSize` 和可选的 `parentId`。顶级回复不传 `parentId`。子回复使用 `parentId`，展示时只增加一层缩进，超过一层的回复使用“回复 @账号”文本表达关系。

发布请求

```json
{
  "bodyMd": "可以先检查 manifest 和宿主日志。",
  "parentId": null
}
```

`bodyMd` 长度为 1 到 10000 个字符。服务端禁止回复已删除或不可见的帖子。成功发布后给帖子作者发送站内消息，作者本人回复自己的帖子时不发送通知。

### 4.4 最佳实践

以下接口需要新增到 `AppCommunityController` 和 `CommunityService`。

| 方法 | 路径 | 身份 | 用途 |
| --- | --- | --- | --- |
| GET | `/kong/sdk/examples` | 公开 | 分页查询最佳实践 |
| GET | `/kong/sdk/examples/{exampleId}` | 公开 | 查询最佳实践详情 |
| PUT | `/kong/sdk/examples/{exampleId}/like` | 会员 | 点赞最佳实践，可选能力 |
| DELETE | `/kong/sdk/examples/{exampleId}/like` | 会员 | 取消点赞，可选能力 |
| PUT | `/kong/sdk/examples/{exampleId}/save` | 会员 | 收藏最佳实践，可选能力 |
| DELETE | `/kong/sdk/examples/{exampleId}/save` | 会员 | 取消收藏，可选能力 |

列表参数为 `type=ALL/COMPONENT/THEME/INTERACTION`、`pageNo`、`pageSize` 和 `q`。排序由服务端决定，默认按置顶、发布时间和保存数量排序。

最佳实践内容由后台维护。客户端不允许发布或修改。返回字段至少包含 `exampleId`、`type`、`title`、`description`、`coverUrl`、`meta`、`bodyMd`、`saveCount`、`liked` 和 `saved`。

### 4.5 作者主页

以下接口需要新增 SDK 用户聚合接口。作品列表复用当前 `Works` 服务和 `/kong/works` 查询能力。

| 方法 | 路径 | 身份 | 用途 |
| --- | --- | --- | --- |
| GET | `/kong/sdk/users/{userId}` | 会员 | 查询作者公开资料、关注状态和统计 |
| GET | `/kong/sdk/users/{userId}/posts` | 会员 | 查询作者公开帖子 |
| GET | `/kong/sdk/users/{userId}/works` | 会员 | 查询作者公开作品 |
| PUT | `/kong/sdk/users/{userId}/follow` | 会员 | 关注作者 |
| DELETE | `/kong/sdk/users/{userId}/follow` | 会员 | 取消关注 |

未登录时桌面端不请求作者主页接口。作者详情返回 `userId`、`nickname`、`handle`、`avatarUrl`、`bio`、`role`、`followerCount`、`postCount`、`workCount` 和 `following`。本人和官方账号不返回可用的关注操作。

### 4.6 我的

以下接口需要新增到 `AppCommunityController`。它们统一返回 `{ total, list }`。

| 方法 | 路径 | `tab` 映射 | 每页 |
| --- | --- | --- | --- |
| GET | `/kong/sdk/me/posts` | 我的帖子 | 5 |
| GET | `/kong/sdk/me/replies` | 我的回复 | 5 |
| GET | `/kong/sdk/me/replied` | 回复我的 | 5 |
| GET | `/kong/sdk/me/likes` | 我的点赞 | 5 |
| GET | `/kong/sdk/me/saves` | 我的收藏 | 5 |

所有接口支持 `pageNo` 和 `pageSize`。我的帖子项额外返回 `visibility`，列表上提供设为公开、设为仅个人查看和删除操作。删除操作为软删除，帖子详情和公开列表不再返回。

### 4.7 图片上传

帖子 Markdown 图片使用现有资产上传协议，不另建 SDK 专用图床接口。

桌面端调用 `api.upload(file, 'INLINE')`，服务端返回已经核验的 `assetId`。前端把服务端返回的公开 URL 写入 Markdown。单张图片限制 10 MB，格式为 PNG、JPG 或 WebP。服务端应检查资产归属，帖子保存时只接受当前用户拥有的 `INLINE` 资产。

## 5. 返回结构和错误处理

### 5.1 分页结构

```json
{
  "total": 248,
  "list": []
}
```

`total` 是当前筛选条件下的总数量，客户端据此计算页码。服务端不要返回仅为前端展示而拼接的“共多少项”文案。

### 5.2 帖子列表项

```json
{
  "postId": "uuid",
  "category": "ISSUES",
  "title": "组件打包后在桌面上不显示",
  "summary": "已经通过 check 检查，安装后桌面没有出现组件。",
  "bodyMd": "完整 Markdown，可在详情页使用",
  "author": {
    "userId": "12",
    "nickname": "林深",
    "handle": "linshen",
    "avatarUrl": "https://..."
  },
  "createdAt": "2026-12-28T10:00:00Z",
  "updatedAt": "2026-12-28T10:00:00Z",
  "likeCount": 18,
  "replyCount": 12,
  "saveCount": 7,
  "liked": false,
  "saved": false,
  "solved": true,
  "visibility": "PUBLIC"
}
```

列表可以只返回 `summary`。详情必须返回完整 `bodyMd` 和所有互动状态。

### 5.3 业务错误

保持现有 `CommonResult` 约定。桌面端根据 HTTP 状态和 `code` 处理以下情况。

| 情况 | HTTP | 客户端行为 |
| --- | --- | --- |
| 未登录访问受保护接口 | 401 | 清理会话并回到登录引导 |
| 无权查看私人帖子 | 404 | 显示内容不存在 |
| 重复点赞、收藏或关注 | 200 | 返回当前状态，操作保持幂等 |
| 重复发布请求 | 200 | 返回第一次创建结果 |
| 内容校验失败 | 400 | 展示服务端 `msg`，保留表单内容 |
| 频率限制 | 429 | 展示稍后重试提示 |
| 账号被停用 | 403 | 清理会话并提示账号不可用 |

## 6. 通知规则

复用 `InboxService` 和 `/kong/me/messages`。

| 事件 | 消息类型 | 收件人 | 消息标题建议 |
| --- | --- | --- | --- |
| 新顶级回复 | `SDK_POST_REPLY` | 帖子作者 | `帖子收到新回复` |
| 新子回复 | `SDK_POST_REPLY` | 被回复人 | `有人回复了你的评论` |
| 新点赞 | `SDK_POST_LIKE` | 帖子作者 | `帖子收到新点赞` |
| 关注作者 | `FOLLOW` | 被关注作者 | 复用当前关注通知 |

通知正文只保存短摘要。桌面端打开通知后使用 `targetType` 和 `targetId` 跳转帖子或作者主页。已读和删除沿用现有消息接口。

## 7. 数据表建议

当前已有 `kong_sdk_guide`、`kong_user`、`kong_follow`、`kong_inbox`、`kong_reaction` 和作品相关表。SDK 社区新增三张表，所有表都包含 `tenant_id`、创建时间、更新时间和状态字段。

### 7.1 `kong_sdk_post`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | char(36) | 主键 UUID |
| `tenant_id` | bigint | 租户 |
| `user_id` | bigint | 作者 |
| `category` | varchar(16) | `TIPS`、`ISSUES`、`CASES` |
| `title` | varchar(120) | 标题 |
| `body_md` | text | Markdown 正文 |
| `visibility` | varchar(16) | `PUBLIC` 或 `PRIVATE` |
| `solved` | tinyint | 是否已解决 |
| `state` | varchar(16) | `VISIBLE`、`DELETED`、`HIDDEN` |
| `create_time` | datetime | 发布时间 |
| `update_time` | datetime | 修改时间 |

标题和正文搜索使用数据库全文索引或现有数据库兼容的索引方案。不要在服务端把未经处理的 Markdown 渲染成 HTML 后存储。

### 7.2 `kong_sdk_reply`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | char(36) | 主键 UUID |
| `tenant_id` | bigint | 租户 |
| `post_id` | char(36) | 帖子 |
| `parent_id` | char(36) | 可空，父回复 |
| `user_id` | bigint | 回复作者 |
| `body_md` | text | Markdown 正文 |
| `state` | varchar(16) | `VISIBLE`、`DELETED`、`HIDDEN` |
| `create_time` | datetime | 发布时间 |
| `update_time` | datetime | 修改时间 |

### 7.3 `kong_sdk_example`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | char(36) | 主键 UUID |
| `tenant_id` | bigint | 租户 |
| `type` | varchar(16) | `COMPONENT`、`THEME`、`INTERACTION` |
| `title` | varchar(120) | 标题 |
| `description` | varchar(500) | 简介 |
| `cover_asset_id` | char(36) | 封面资源 |
| `meta` | varchar(120) | 版本或能力说明 |
| `body_md` | text | 详情 Markdown |
| `sort` | int | 管理端排序 |
| `pinned` | tinyint | 是否置顶 |
| `state` | varchar(16) | `DRAFT`、`PUBLISHED`、`OFFLINE` |
| `create_time` | datetime | 创建时间 |
| `update_time` | datetime | 更新时间 |

### 7.4 互动表

帖子和最佳实践的点赞、收藏不建议直接复用现有 `kong_reaction.work_id`，因为该字段约束指向作品。新增 `kong_sdk_reaction`，字段为 `tenant_id`、`user_id`、`target_type`、`target_id`、`kind`、`create_time`，唯一键为租户、用户、目标类型、目标 ID 和互动类型。

## 8. 服务端实现清单

1. 在 `Requests.java` 新增帖子、回复、可见性、最佳实践输入记录，并复用 UUID、长度和枚举校验。
2. 在 `AppCommunityController` 新增 SDK 帖子、回复、最佳实践、作者和我的接口。
3. 在 `AdminCommunityController` 新增最佳实践管理、帖子审核和回复隐藏接口，保留现有 SDK 使用说明接口。
4. 在 `CommunityService` 拆出 SDK 帖子服务逻辑，处理作者权限、可见性、幂等、通知和软删除。
5. 在 `KongCommunityMapper.java` 和 `KongCommunityMapper.xml` 增加查询、写入、互动和分页 SQL。
6. 新增数据库迁移脚本和回滚说明。已有租户初始化数据需要提供一条最佳实践示例或空列表。
7. 更新 `kong-desktop-v2.openapi.json`，生成接口文档后检查桌面端路径与服务端路径一致。
8. 增加服务层测试。至少覆盖未登录公开读取、私人帖子隔离、重复发布、重复点赞、回复通知、删除权限和分页搜索。

## 9. 后台管理对接

### 9.1 现有页面

`kong-admin/src/views/kong/operations/SdkGuide.vue` 已经对接

- `GET /kong/sdk-guide`
- `PUT /kong/sdk-guide`

页面路由为 `/kong/operations/sdk-guide`，权限标识为 `kong:sdk-guide:query` 和 `kong:sdk-guide:update`。这部分可直接保留。

当前页面只有 Markdown 编辑区和保存操作。设计文档要求预览功能，后台实现时在同一页面增加“编辑 / 预览”切换。预览内容必须使用与桌面端一致的安全 Markdown 规则，不解析原始 HTML。

### 9.2 需要新增的后台能力

第一阶段至少新增最佳实践管理。建议沿用运营中心的 Tab 页面，在 `src/api/kong/operations/index.ts` 添加以下 API 封装。

| 方法 | 后台路径 | 权限 |
| --- | --- | --- |
| GET | `/kong/sdk/examples` | `kong:sdk:example:query` |
| POST | `/kong/sdk/examples` | `kong:sdk:example:create` |
| PUT | `/kong/sdk/examples/{exampleId}` | `kong:sdk:example:update` |
| DELETE | `/kong/sdk/examples/{exampleId}` | `kong:sdk:example:delete` |
| PUT | `/kong/sdk/examples/{exampleId}/state` | `kong:sdk:example:publish` |
| PUT | `/kong/sdk/examples/sort` | `kong:sdk:example:update` |

第二阶段增加社区运营能力。

| 方法 | 后台路径 | 权限 |
| --- | --- | --- |
| GET | `/kong/sdk/posts` | `kong:sdk:post:query` |
| PUT | `/kong/sdk/posts/{postId}/state` | `kong:sdk:post:moderate` |
| GET | `/kong/sdk/replies` | `kong:sdk:reply:query` |
| PUT | `/kong/sdk/replies/{replyId}/state` | `kong:sdk:reply:moderate` |
| GET | `/kong/sdk/reports` | `kong:report:query` |

最佳实践编辑表单需要支持标题、类型、简介、封面、版本或能力说明、Markdown 正文、排序和发布状态。Markdown 预览使用和客户端相同的安全规则，不解析原始 HTML。

### 9.3 菜单和权限

- SDK 使用说明菜单继续使用 `KongSdkGuide`。
- 最佳实践可以作为运营中心的 `sdk-examples` 子菜单。
- 帖子和回复审核可以作为运营中心的 `sdk-community` 子菜单。
- 新增权限时同步修改 `kong-server/yudao/sql/mysql/kong-hub-system.sql` 和其他受支持数据库的初始化脚本。
- 权限命名使用现有 `kong:` 前缀，服务端 `@PreAuthorize` 和 `RequestGate.check` 使用同一字符串。

## 10. 桌面端调用约定

桌面端新增 `native-rebuild/ui/hub/sdk-community.js` 和对应样式文件。模块通过现有 `createApi` 调用服务端，不直接调用 `fetch`。

调用示例

```js
const list = await api.get('/sdk/posts', {
  category: route.category,
  pageNo: route.page,
  pageSize: 5,
  q: route.q
})

const post = await api.post('/sdk/posts', {
  category: form.category,
  title: form.title.trim(),
  bodyMd: form.bodyMd,
  visibility: 'PUBLIC'
})
```

- `GET /sdk-guide` 继续使用当前 `createApi` 的公开路径白名单。
- 受保护请求不要自行拼接 Authorization、tenant-id 或 Idempotency-Key。
- 帖子、回复、可见性和互动状态更新成功后重新拉取当前页面，避免本地计数与服务端不一致。
- 搜索输入使用防抖，筛选变化清除搜索并重置页码。
- Markdown 使用现有 `markdown-it`，关闭原始 HTML，链接按当前 Hub 规则处理。
- 详情页返回时保留列表筛选、搜索、页码和滚动位置。

## 11. 联调顺序

1. 先确认服务端公共路径、租户、登录和 `sdk-guide` 返回结构。
2. 服务端完成三张表、帖子列表和详情接口，桌面端先接入公开读取。
3. 服务端完成登录后的帖子发布、回复、点赞、收藏和我的接口，再接桌面端写操作。
4. 服务端完成最佳实践后台接口，后台先完成列表、编辑、预览和发布。
5. 最后接作者主页、关注和消息跳转，并完成权限和错误场景测试。
6. 使用同一租户分别以未登录、普通会员、创作者和后台管理员验收。

## 12. 验收要点

- 未登录能看到 SDK 社区入口、使用教程、创作者交流和最佳实践。
- 未登录不能调用作者主页、我的页面和任何写操作。
- 使用说明来自 `GET /app-api/kong/sdk-guide`，后台保存后桌面端刷新可见。
- 帖子每页 5 条，分类、搜索和页码组合查询正确。
- 私人帖子只对作者可见，删除后从公开列表消失。
- 回复只允许一层视觉缩进，自己回复的删除操作经过确认。
- 点赞、收藏、关注和发布请求重复提交不会产生重复数据。
- 帖子回复和点赞会生成消息，消息可读、可删、可跳转。
- 最佳实践卡片点击任意区域进入详情，后台下架后客户端不再展示。
- 任何 Markdown 展示都不解析原始 HTML，图片只能使用已核验的资产 URL。

## 13. 当前未决项

以下事项需要服务端和产品在开始编码前确认。

1. `POST /kong/sdk/posts` 是否允许所有会员，还是只允许 `creatorStatus=ACTIVE` 的创作者。本文档按所有已登录会员可发布处理。
2. “已解决”状态由作者操作还是后台审核设置。本文档先保留字段，第一阶段不开放桌面端修改。
3. 最佳实践是否允许点赞和收藏。接口按可选能力设计，页面第一阶段可以只展示保存数量。
4. 服务端全文搜索使用 MySQL `FULLTEXT` 还是 `LIKE`。页面协议不依赖具体实现。
5. 作者主页对未登录用户的可见范围。本文档遵循设计文档最新要求，未登录不请求作者资料接口。

