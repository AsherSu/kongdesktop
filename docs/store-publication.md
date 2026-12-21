# 商城投稿、七牛直传与管理员审核

「发布桌面」支持桌面模板、壁纸和组件。作品说明、资源标识、审核状态由 `kong-server` 保存。客户端直接将文件上传到七牛 Kodo，后台和商城也直接从公开资源域名读取文件。业务服务器只向七牛查询对象信息。

## 接入顺序

1. 在已有 Yudao 数据库执行 [kong.sql](../kong-server/yudao/sql/mysql/kong.sql) 中的 `CREATE TABLE IF NOT EXISTS kong_store_publication`。新环境先初始化 Yudao，再执行整个 `kong.sql` 建立桌面业务表。
2. 在同一个库执行 [kong-store-menu.sql](../kong-server/yudao/sql/mysql/kong-store-menu.sql)。该脚本在现有 `/system` 目录下添加「商城投稿审核」，可以重复执行。若自定义过后台系统管理的路由，先确认脚本里的父菜单路径。
3. 给 `kong-server` 进程设置下表中的环境变量，使用 `mysql-redis` 配置启动新版服务。其他环境请同时启用 `kong.enabled` 并配置相同的 `kong.qiniu` 属性。参考 [服务端配置](../kong-server/yudao/yudao-server/src/main/resources/application-mysql-redis.yaml) 和 [本机启动说明](../kong-server/yudao/script/idea/README-mysql-redis.md)。
4. 构建并运行新版 `kong-admin`，重新登录管理后台。在「系统管理 → 商城投稿审核」查看待审作品。
5. 给客户端配置相同的公开域名，重新构建桌面端。请同时更新程序和配套的 `ui` 目录，程序会校验页面资源的完整性。

| 环境变量 | 填写内容 | 使用位置 |
| --- | --- | --- |
| `QINIU_ACCESS_KEY` | 七牛 AccessKey，默认留空 | 仅服务端 |
| `QINIU_SECRET_KEY` | 七牛 SecretKey，默认留空 | 仅服务端 |
| `QINIU_PUBLIC_ORIGIN` | 已绑定 `kongdesktop` 空间且证书有效的 HTTPS 下载域名，例如 `https://cdn.example.com` | 服务端和客户端构建 |
| `QINIU_BUCKET` | 默认 `kongdesktop` | 服务端 |
| `QINIU_REGION` | 默认 `z2`，也接受 `cn-south-1` | 服务端 |
| `QINIU_PUBLICATION_PREFIX` | 默认 `publications`，单段目录名，支持 1 至 48 位字母、数字、下划线和短横线 | 服务端 |

域名只填协议和主机名，不带端口、路径或查询参数。请使用七牛空间绑定的访问域名。CNAME 目标、S3 API 地址和 HTTP 测试图片地址都不能直接填入此项。不要将 AK、SK 放到桌面端、前端环境变量或仓库里。正式域名应允许直接读取原文件，避免强制跳转、自动转码和更改下载字节的图片处理规则。

华南广东（`z2`）使用以下三条网络连接。如果环境限制外网访问，可按发起方检查 HTTPS 出站连接。

| 发起方 | 目标 | 传输内容 |
| --- | --- | --- |
| 桌面客户端 | `https://up-z2.qiniup.com/` | 每个文件单独直传，携带限定对象名的短期上传凭证 |
| `kong-server` | `https://rs-z2.qiniuapi.com/stat/{encodedEntry}` | 带签名的空请求体 POST，只查询对象信息 |
| 桌面客户端和管理员浏览器 | `QINIU_PUBLIC_ORIGIN` | 读取封面、壁纸或模板包 |

### 客户端构建

按照 [Windows 构建说明](../BUILDING.md) 准备工具链。在 Visual Studio 的 x64 开发者 PowerShell 中，从仓库根目录执行以下命令。先把示例域名换成真实值。

```powershell
Set-Location native-rebuild
$env:QINIU_PUBLIC_ORIGIN = 'https://cdn.example.com'
cmake --preset windows-release "-DQINIU_PUBLIC_ORIGIN=$env:QINIU_PUBLIC_ORIGIN"
cmake --build --preset windows-release --target KongdesktopShell
```

此参数会进入原生下载白名单和 WebView 的图片安全策略。更换域名后需重新配置 CMake 并编译。域名为空时客户端仍能启动，无法显示远程封面或下载投稿资源。服务端缺少七牛配置时，文件投稿会显示配置提示。没有自选封面的组件只需提交样式参数，可以用来先验证登录和审核。

账号和商城接口共用 [客户端后端配置](../native-rebuild/ui/service-endpoints.js) 中的 `BACKEND_ORIGIN`。修改后需重新构建客户端。七牛资源域名独立配置。

## 发布与审核时序

```mermaid
sequenceDiagram
    autonumber
    actor U as 投稿用户
    participant C as 桌面客户端
    participant S as kong-server
    participant DB as MySQL
    participant Q as 七牛 Kodo
    actor A as 管理员
    U->>C: 进入发布桌面
    alt 未登录
        C-->>U: 请先登录，提供登录入口
    else 已登录
        C->>S: GET /api/store/publications/mine?page=1
        S->>DB: 按当前账号查询已提交的作品
        S-->>C: 作品、审核状态、总数
        opt 保存当前桌面
            C-->>U: 弹窗请求模板名称
            U->>C: 确认名称
            C->>C: 保存不含个人待办的本地模板并选中
        end
        U->>C: 点击发布到商城
        C->>C: 整理公开副本，处理自选封面
        C->>S: POST /api/store/uploads，发送作品和文件描述
        S->>DB: 校验账号及设备，创建 UPLOADING 记录
        S-->>C: 投稿 ID、对象名和短期上传凭证
        loop 每个需要上传的文件
            C->>Q: HTTPS 表单直传文件
            Q-->>C: key 和 hash
        end
        C->>S: POST /api/store/publications，提交 ID 和哈希
        loop 每个已登记的对象
            S->>Q: stat 查询大小、类型和哈希
            Q-->>S: 对象元数据
        end
        alt 校验成功
            S->>DB: UPLOADING 变为 PENDING
            S-->>C: 返回作品并刷新我的发布
            A->>S: 通过 kong-admin 查询待审作品
            S->>DB: 校验管理员权限并查询 PENDING
            S-->>A: 待审列表和资源链接
            opt 检查封面或原文件
                A->>Q: 直接读取公开资源
            end
            A->>S: 确认通过或拒绝
            S->>DB: 记录 APPROVED 或 REJECTED 及审核人和时间
            C->>S: 刷新发布记录或重新进入商城
            S-->>C: 本人可查审核结果，商城只展示审核通过的投稿
            opt 获取已通过的模板或壁纸
                C->>Q: 通过 HTTPS 下载原文件
                C->>C: 校验长度和 Etag，安装模板或导入壁纸
            end
        else 对象校验失败
            S-->>C: 返回错误，保留表单内容
        end
    end
```

若客户端直传失败，客户端会停止本次提交，保留草稿，不调用确认接口。无文件组件跳过两处文件循环。

## 对象目录和限制

服务器使用上海时间、12 位随机后缀和从登录会话取得的用户 UUID 生成作品目录。文件名区分封面和原始资源。不同类型的作品使用不同的子目录。

```text
publications/
  wallpaper/20261218153020-v7K6R0Jq4ZeA-46a69f1a-5d50-44ea-b4a5-10c31737feb3/
    cover.webp
    wallpaper.jpg
  template/{yyyyMMddHHmmss}-{随机后缀}-{用户UUID}/
    cover.webp
    template.zip
  widget/{yyyyMMddHHmmss}-{随机后缀}-{用户UUID}/
    cover.webp
```

- 自选封面为可选项。客户端接受不超过 100 MiB 的 JPG、PNG 或 WebP，在本地居中裁剪为 720 × 405 的 WebP 后上传。模板库里的本地封面不会自动发布。
- 壁纸可使用自行导入的图片或视频，最大 1 GiB。官方受保护的壁纸不能作为个人壁纸投稿。
- 公开模板包也设为最大 1 GiB。客户端单独生成 `community-v1` 副本，包含支持的布局、样式和所用本地壁纸。排除个人待办、相册文件、整理器、Dock 快捷方式和计时事件，天气城市重置为自动。官方壁纸只保留引用，使用者需在本机提前获取相应壁纸。
- 组件使用服务端目录中的基础样式及校验过的参数。没有自选封面时不会在七牛生成空目录。
- 上传凭证有效期一小时，每个凭证仅允许写入指定对象一次，并限制 MIME 和字节数。上传中断需重新提交。确认接口可用同一个投稿 ID 重试，避免重复入审。

## 接口和权限

| 接口 | 调用者 | 用途 |
| --- | --- | --- |
| `POST /api/store/uploads` | 已登录桌面用户 | 提交 `type`、`listing`、可选 `asset` 和 `cover` 描述，领取直传凭证 |
| `POST /api/store/publications` | 投稿人 | 提交 `id`、可选 `assetHash` 和 `coverHash`，完成入审 |
| `GET /api/store/publications/mine?page=1` | 已登录桌面用户 | 查询个人已提交作品，每页 50 条 |
| `GET /admin-api/kong/store/pending?pageNo=1&pageSize=20` | 管理员 | 分页查看待审作品 |
| `PUT /admin-api/kong/store/{id}/published?published=true` | 管理员 | `true` 通过，`false` 拒绝 |
| `GET /lume/store/{templates,wallpapers,widgets}/manifest.json` | 商城 | 按类型查询清单。路径中选取一个分类名 |

桌面接口使用当前设备的 Bearer 令牌，只向业务服务发送。七牛直传使用独立上传凭证。审核接口复用后台登录和权限控制，要求 `kong.admin-tenant-id` 指定租户（默认 `1`）的 `super_admin` 角色和 `kong:content:publish` 权限。仅允许审核 `PENDING` 记录，重复审核返回冲突。普通桌面用户没有审核入口。

## 手动验收

**还没配置七牛时，可以先验收完整的审核流程。** 建表、添加菜单并启动新版服务和管理后台后，使用桌面账号进入「发布桌面 → 桌面组件」。选择一个样式，保留默认封面，填写名称、署名和介绍，售价填 `0`。提交后在「已发布」确认状态为「待审核」。用管理员在「系统管理 → 商城投稿审核」通过这件作品，回到桌面客户端刷新「已发布」，再重新进入商城查看。这个流程只提交组件参数，不会写入七牛空间。

| 操作 | 预期结果 |
| --- | --- |
| 退出账号后打开「发布桌面」 | 显示「请先登录」，点击「去登录」打开账号设置 |
| 登录后点击「保存当前桌面」，先取消再输入名称保存 | 取消时不写入。保存后自动选中新模板，不包含个人待办 |
| 发布一件不带封面的组件 | 服务端出现待审核记录。刷新或重启客户端后仍能看到，商城暂时不可见 |
| 给个人壁纸添加自选封面再发布 | 七牛 `wallpaper` 下同一目录包含 `cover.webp` 和 `wallpaper.*`，业务接口只传 JSON |
| 发布一份使用个人壁纸的模板 | 七牛 `template` 下出现 `template.zip`。可从后台检查包内的 `template.json` 和壁纸资源 |
| 切换桌面账号 | 读取新账号的发布记录，之前账号的草稿和记录不会出现 |
| 用管理员通过一件、拒绝另一件 | 待审列表移除两件作品。作者刷新后分别看到「已通过」「已拒绝」。商城只显示通过的投稿 |
| 删除作者本机模板，刷新历史，再从商城获取通过的作品 | 历史仍存在。模板进入「我的桌面」，壁纸进入壁纸库，组件可以保存和应用 |
| 上传期间断网或选择超限文件 | 给出错误提示，已填写内容保留，未完成的投稿不会进入待审列表 |

### 可见性与运维

**公开空间的文件上传成功后，持有链接的人即可访问。** 审核控制商城展示。被拒绝或上传后未确认的文件不会自动删除。对象路径含用户 UUID，请勿上传含隐私的壁纸、封面或文件。当前售价沿用模拟交易，尚未接入真实支付或付费下载鉴权。

排查失败上传时，可用下列只读查询列出凭证已过期且未完成提交的记录。按 `bucket` 和完整对象名核对，确认没有引用后再按运营策略清理。请勿对整个 `publications` 前缀设置统一短期过期规则。

```sql
SELECT id, bucket, asset_key, cover_key, expires_at
FROM kong_store_publication
WHERE review_status = 'UPLOADING' AND expires_at < UNIX_TIMESTAMP()
ORDER BY expires_at;
```
