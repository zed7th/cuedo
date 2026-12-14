# 配置飞书提醒与 OIDC 登录

两项集成可以分别开启。未配置时，任务、评论、邀请和密码登录均可使用。网页入口是「全局设置 → 账号与通知」。部署者设置应用凭据，每位成员自行绑定身份。

## 部署准备

1. 首次启动按 [README](../README.md) 用密码创建管理员。保留该账号，方便身份服务维护期间登录。升级已有实例前备份 SQLite 和附件。服务启动会增建 `identities`、`item_comments`、`feishu_deliveries` 表。
2. 参照 [.env.example](../.env.example) 在服务器环境变量中设置 `CUEDO_PUBLIC_URL=https://tasks.example.com`，替换为浏览器实际访问的站点源，含非默认端口，路径为根目录。开发可用 HTTP 的 localhost 或 127.0.0.1。反向代理需传递正确的 Host 和 X-Forwarded-Proto。请在同一浏览器、同一域名开始授权和接收回调。
3. 按需设置以下变量，凭据仅交给服务端。修改后重新创建容器，可用 `docker compose up -d --build cuedo`。普通进程重新启动即可。授权状态保存在单进程内存中，有效期 10 分钟。重启或同时发起多次授权后，请从最新一次操作继续。

登录和消息链接只读取部署环境中的站点源。回调采用 GET，精确匹配路径，末尾不加斜杠。避免记录回调请求的完整查询参数、授权头和密钥。

## 飞书私聊

1. 在飞书开放平台创建企业自建应用，启用机器人能力。为网页授权设置重定向 URL `https://tasks.example.com/api/v1/auth/feishu/callback`。按[飞书授权码说明](https://open.feishu.cn/document/store-app-development/development-configuration/authenticate-and-authorize/get-authorization-code)配置网页授权，申请用户身份的 `contact:user.base:readonly` 来读取本人基础身份。CueDo 使用 PKCE S256。
2. 申请应用身份的 `im:message:send_as_bot`，设置应用可用范围覆盖团队成员，发布版本并完成企业审批。检查机器人对收件人可用。详见[发送消息接口](https://open.feishu.cn/document/uAjLw4CM/ukTMukTMukTM/reference/im-v1/message/create?lang=en-US)。无需群 Webhook 或事件订阅。
3. 在 CueDo 服务端配置 `CUEDO_FEISHU_APP_ID`、`CUEDO_FEISHU_APP_SECRET`。如需限制企业，另设 `CUEDO_FEISHU_TENANT_KEY`，授权时与飞书返回的租户核对。更换应用后需解绑旧身份并重新授权。
4. 每位收件人登录自己的 CueDo 账号，点击「绑定飞书」，用本人飞书账号完成授权。返回「账号与通知」，点击「给我发测试消息」。该按钮只向当前绑定人发送测试私聊。
5. 两名成员加入同一空间。甲在任务说明或评论中输入 `@`，选中乙，保存。乙应收到一条私聊，打开链接应定位到对应空间和任务。用未加入空间的账号访问同一链接，仍需通过空间权限验证。

### 收件人与消息内容

- 绑定时读取该应用下的 [Open ID](https://open.feishu.cn/document/faq/trouble-shooting/how-to-obtain-openid)。用户授权令牌只用来确认本人身份。后续通过[应用的 tenant_access_token](https://open.feishu.cn/document/uAjLw4CM/ukTMukTMukTM/authentication-management/access-token/tenant_access_token)发私聊。私聊含发起人、空间名、提醒原因、任务标题和链接，评论正文、说明与附件保留在 CueDo 内。
- 默认开启提及与 Cue，指派提醒可自行开启。标题、说明、进展、要点、评论中的 `@账号` 均可触发。代码、链接、邮箱、转义的 `\@账号`、自己、Agent 收件人和空间外账号跳过。任务编辑按字段计算新增提及。同一事件对同一收件人最多入队一次，优先级为提及、Cue、指派。Git 同步和历史恢复不发提醒。
- 未绑定或已关闭对应提醒时跳过。入队后会在投递前再检查成员资格、应用与开关。解绑清除该绑定的队列，删除评论取消尚未发出的对应提醒。已经送达或正在发送的消息无法撤回。
- SQLite 队列与主操作解耦。后台约每 5 秒扫描，网络、限流及部分凭证错误使用相同 uuid 在约 10 秒、1 分钟、5 分钟、15 分钟后重试。发送失败不会撤销任务或评论。个人设置可刷新最近一次投递状态。处理队列时会清理超过 30 天的已结束记录。

## OIDC 单点登录

在身份提供方创建使用授权码流程的应用，回调配置为 `https://tasks.example.com/api/v1/auth/oidc/callback`。需要支持 HTTPS Discovery、JWKS、RS256 签名 ID Token、PKCE S256 和 `openid profile`。服务端参考[OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html)校验发行方、受众、有效期和 nonce，并启用 [openid-client 的签名校验](https://github.com/panva/openid-client/blob/main/docs/functions/enableNonRepudiationChecks.md)。

| 环境变量 | 值 |
| --- | --- |
| `CUEDO_OIDC_ISSUER` | 与 Discovery 中的 issuer 完全一致，保留租户路径，勿填发现文档的完整 URL |
| `CUEDO_OIDC_CLIENT_ID` | 身份提供方分配的客户端 ID |
| `CUEDO_OIDC_CLIENT_SECRET` | 客户端密钥，公共客户端使用 none 时可留空 |
| `CUEDO_OIDC_CLIENT_AUTH` | 默认 client_secret_basic，也支持 client_secret_post、none |
| `CUEDO_OIDC_NAME` | 可选，登录按钮上显示的名称，默认 OIDC |

已有用户先用密码登录，在「账号与通知」绑定 OIDC，退出后从登录页验证。新成员从空间邀请链接进入，填写姓名和账号后选择单点登录加入。已绑定的成员可以从邀请页「已有账号登录」进入，登录后确认加入。打开任务链接时登录成功会返回原任务。

身份按 issuer 与 sub 关联，同名账号或相同邮箱不会自动合并。陌生身份从普通登录页无法注册。邀请回调会再次检查撤销、过期、额度及角色。仅有 OIDC 登录方式的账号不能自行解绑，更换发行方前需先规划账号迁移。CueDo 退出只结束本站会话。

## 验收与排查

| 现象 | 检查项 |
| --- | --- |
| 无登录按钮或绑定按钮不可用 | 查看「账号与通知」的配置提示，核实环境变量已传入服务进程 |
| 提示授权过期 | 保持同一浏览器和站点，检查 HTTPS、Cookie、回调路径与时钟，重新发起 |
| OIDC 验证失败 | 对照 issuer、客户端认证方式、重定向地址、Discovery 和 JWKS，核对签名算法 |
| 飞书授权失败 | 核实应用 ID、密钥、回调 URL、基础信息权限及可选租户限制 |
| 绑定成功但没有私聊 | 收件人自测，检查机器人权限、可用范围、版本审批、个人开关及空间成员身份。查看最近投递的 HTTP 状态或飞书错误码 |
| 任务链接跳回首页 | 确认当前账号加入了目标空间，代理将站点路由交给 CueDo SPA |

本地执行 `bun test packages/server/tests/connections.test.ts packages/server/tests/feishu-comments.test.ts`，使用临时数据库、模拟飞书 HTTP 和本地签名的 OIDC 令牌。真实租户审批、回调与私聊送达需要在配置完应用后按上文复核。
