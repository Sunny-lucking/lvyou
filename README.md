# 培歌行 · 行天下

> 行天下，从一条好路线开始。

一个小红书风格的旅游攻略 Web 项目：瀑布流刷攻略、看**带路线和通行时间的地图**、把走过的路发布成攻略，还有一个能排行程的 **AI 旅行助手**。

- 前端：Vue 3 + Vite + TypeScript（无 UI 框架，手写设计系统）
- 后端：Node.js + Express（独立服务，JSON 文件存储）
- 地图：高德地图 JS API（未配置 Key 时自动降级为内置 SVG 路线示意图）
- AI：默认内置 Mock 流式回答；填 `AI_API_KEY` 即接入真实大模型（任何 OpenAI 兼容服务），失败自动回退 Mock

![首页](shots/e2e-home.png)

## 功能

| 模块 | 说明 |
| --- | --- |
| 发现页 | 双列 / 四列瀑布流卡片、封面自动生成插画、分类标签筛选、搜索、最热/最新排序；**滚动到底自动加载下一页**（每页 12 篇）+ 手机端**下拉刷新** |
| 攻略详情 | 图文正文（支持 `##` 小标题、列表、加粗）、作者信息与关注按钮、点赞/收藏/分享、**评论区（文字 + 最多 9 张图片，支持预览/删除，主评论下可回复且回复也支持图文）**、相关推荐 |
| 作者主页 | `/user/:id`：头像昵称简介、攻略数/获赞/粉丝/关注四项统计，**关注 / 取关**、**私信**，攻略、粉丝、关注三个页签 |
| 私信 | 从作者主页点「私信」开启会话；消息列表显示最后一条与未读数，聊天页气泡对话、4 秒轮询新消息，底部 Tab 带未读红点；**支持文字、语音、图片、表情贴图**（语音：录制、计时、进度播放且同一时刻只播一条；图片：上传前压缩、按原比例展示、点击全屏预览；表情：面板内置 72 个 emoji 可插入输入框，另有 32 个大贴图点击直接发送） |
| 路线卡片 | 地图上标出起终点与途经点；**每一段可以单独指定交通方式**（步行/骑行/公交/驾车），地图按段用不同颜色绘制、在段中点标出「骑行 11 分钟」这类标签；下方按段拆开列出换乘/行驶细节，并汇总总距离与总耗时 |
| 发布攻略 | 封面/正文/基本信息，**最多上传 20 张图片**（首张自动作为封面，可拖动排序、一键设为封面），按顺序添加地点后逐段选择交通工具并实时预览路线，加标签后发布即出现在首页 |
| AI 助手 | SSE 流式逐字输出、推荐问题、引用社区攻略卡片；**接入真实模型时会把检索到的攻略作为上下文喂给模型**，让回答基于社区真实路线 |
| AI 对话记录 | **刷新不丢、支持多个会话**：左侧栏/抽屉切换、重命名、删除；登录后存服务端（跨设备同步），未登录存浏览器本地，登录时自动把本地记录迁到账号 |
| 我的 | 个人主页：**可改昵称、简介、上传头像**，发布数 / 获赞 / 粉丝 / 关注数（点粉丝、关注可看列表），我的攻略可删除，收藏列表（跟账号走） |
| 登录 | 邮箱验证码登录（不用密码），配置 SMTP 后真的发邮件；发布和收藏会校验登录态，未登录自动跳登录页 |
| 推荐流 | 首页默认「推荐」：按浏览/点赞/收藏/评论/关注/搜索与标签点击构建兴趣画像，结合标签城市相似度、内容热度、发布时间和多样性重排；每张卡片显示推荐理由，未登录时退化为热门 + 新鲜探索 |
| 数据后台 | `/admin`：管理员密码登录的**只读数据看板**。总览指标、近 7 天趋势、热门攻略、城市/标签分布，以及攻略/用户/评论/私信/AI 对话的分页检索与详情；桌面侧栏、手机横向标签，两种尺寸都可用 |

### 界面预览

| 攻略详情（路线 + 通行时间） | AI 旅行助手 |
| --- | --- |
| ![详情](shots/e2e-detail.png) | ![AI](shots/e2e-chat.png) |

手机端（390px）：

| 手机首页 | 手机详情 | 手机发布 | 我的 |
| --- | --- | --- | --- |
| ![手机首页](shots/m-home.png) | ![手机详情](shots/m-detail.png) | ![手机发布](shots/m-publish.png) | ![我的](shots/m-me.png) |

## 移动端适配

整个站点按手机 App 的形态设计（桌面宽屏下才展开侧栏和营销区）：

- **顶部栏**：52px 紧凑导航，手机上只留 Logo 和头像（导航交给底部 Tab 栏）
- **底部 Tab 栏**：发现 / AI 助手 / 消息 / 我的，右下角是悬浮的红色「＋」发布按钮；
  详情页和发布页会自动隐藏 Tab 栏，让位给各自的操作条
- **首页**：没有营销大标题，进来就是搜索框 + 吸顶分类条，下面 2 列瀑布流；
  排序并进分类条（最热/最新），不再和右侧控件抢位置
- **详情页**：图片全宽出血、正文 21px 标题，底部固定操作条
  （点赞 / 收藏 / 看路线 / 分享），「看路线」直接滚到路线卡片
- **发布页**：分区式表单（图片 / 标题正文 / 基本信息 / 路线 / 标签），
  用灰色分隔条代替卡片边框，底部固定发布条
- **AI 对话**：整屏聊天，输入框贴在底部并适配安全区
- **图片上传**：手机上是一屏 3 列的**方形缩略图**（像 App 的相册网格），点图片弹出底部操作面板
  （查看大图 / 设为封面 / 前移 / 后移 / 删除），添加时可选「拍照」或「从相册多选」，
  删除按钮常驻缩略图右上角，不用悬停
- **上传前压缩**：浏览器内把照片压到 1600px / JPEG 0.85，手机拍的 8MB 大图变成几百 KB，
  上传更快，也不会撞上后端限制
- **输入体验**：移动端输入框统一 16px，避免 iOS 聚焦自动放大；页脚在手机上隐藏，更像原生 App
- **详情页图集**：横向滑动 + 圆点 + 页码，支持手势
- **数据后台**：手机上顶部标签可横向滑动，指标卡两列、表格自动变成卡片列表、详情页从底部弹出，同样适合手机查看

## 快速开始

```bash
# 1. 安装依赖（npm workspaces，一次装完前后端）
npm install

# 2. 在 .env 里配置 MySQL（见下方「MySQL 配置」）
#    MYSQL_HOST / MYSQL_PORT / MYSQL_USER / MYSQL_PASSWORD / MYSQL_DATABASE

# 3. 如果已有旧版 server/data/db.json，把历史数据迁移到 MySQL（可重复执行）
npm run migrate

# 4. 启动（后端 8787 + 前端 5173 同时起）
npm run dev
```

打开 <http://localhost:5173> 即可。首次连接会自动创建 `peigexing` 数据库和全部数据表，并写入 58 篇示例攻略（10 篇精写 + 48 篇按城市生成），不需要手动建库建表。

也可以分开启动：

```bash
npm run dev:server   # 后端 http://localhost:8787
npm run dev:web      # 前端 http://localhost:5173（已配置 /api 代理）
```

## MySQL 配置

项目所有业务数据都存放在 MySQL（默认数据库名 `peigexing`），在 `.env` 中配置：

```env
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=root
MYSQL_PASSWORD=你的密码
MYSQL_DATABASE=peigexing
MYSQL_POOL_LIMIT=10
```

- 首次连接会自动执行 `CREATE DATABASE IF NOT EXISTS` 并建表，无需手工初始化。
- 如果本地还有旧版 `server/data/db.json`，执行 `npm run migrate` 可把用户、攻略、会话、私信、AI 对话等数据一次性导入 MySQL；脚本可重复执行，不会重复插入。
- 忘记 MySQL 密码时，需要先用 MySQL Installer 或管理员方式重置本机账号密码，再来启动项目。

## 数据后台

访问 `/admin` 即可查看全站数据。后台采用独立的登录态（不复用普通用户验证码登录），需要先在 `.env` 里配置管理员密码：

```env
ADMIN_PASSWORD=换成你自己的强密码
# 可选：登录令牌有效期，单位小时，默认 12
ADMIN_SESSION_HOURS=12
```

重启后端后打开 `/admin`，输入该密码即可进入；未配置密码时页面会提示如何启用，所有后台接口也会拒绝访问。

- **总览**：攻略/用户/评论/私信/AI 对话/会话数量，累计浏览与互动，近 7 天活跃趋势，热门攻略，城市与标签分布，最新内容动态
- **列表与详情**：攻略、用户、评论、私信会话、AI 对话均支持分页，攻略/评论支持搜索，点任意一行可查看完整详情
- **系统**：运行环境、MySQL 表概况、高德/AI/邮件等能力配置状态
- 后台**只读**，不会修改或删除业务数据；接口用 HMAC 签名的临时令牌鉴权，密码变更会让旧令牌立即失效

手机端直接访问同一个 `/admin` 地址即可，布局会自动切换。

## 不配置任何 Key 也能完整跑

项目默认处于**演示模式**，所有功能可用：

- 路线：后端用坐标插值 + 分段算法生成一条"像路"的折线和步骤，距离/耗时按各交通方式的速度估算
- 地图：用内置 SVG 画出路线示意图、起终点、途经点编号、里程与时长图例
- AI：Mock 回答会读取社区里的真实攻略数据，给出路线、交通、花费、避坑建议

界面上会明确标注「演示路线」和「Mock 回答」，不会假装是真实数据。

## 接入高德地图（可选，推荐）

1. 到 <https://console.amap.com/dev/key/app> 创建一个「Web 服务」类型的 Key 和「Web 端（JS API）」类型的 Key；
2. 在仓库根目录 `.env` 里填写：

```ini
# 浏览器里画地图
VITE_AMAP_KEY=你的JS_API_Key
# JS API 若开启了安全密钥，需要一起填（否则可与 Key 相同或留空）
VITE_AMAP_SECURITY_CODE=你的安全密钥

# 后端算路线 / 地点搜索
AMAP_WEB_SERVICE_KEY=你的Web服务Key
```

3. 重启 `npm run dev`。

配置后：

- 详情页地图切换为高德真实底图，路线是真实道路
- 驾车/公交/步行/骑行 调用高德路径规划接口，通行时间来自高德
- 发布页的地点搜索使用高德 POI 搜索，能搜到全国任意地点

任何一步失败都会自动回退到演示模式，不会白屏。

> **两种 Key 的分工**：只有「Web端(JS API)」Key 能在浏览器里画底图；「Web服务」Key 只能后端用。
> 如果只配了 Web服务 Key，后端仍会返回**真实路线和真实耗时**，前端地图自动降级成 SVG 示意图，
> 并在图例上标注「高德真实路线 · 底图需 Web端(JS API) Key」。后端启动时会自动识别 Key 类型。
>
> 另外个人 Key 的并发配额较低，后端对高德请求做了**全局串行 + 失败重试 + 10 分钟路线缓存**，
> 避免详情页一次算四种交通方式时触发 `CUQPS_HAS_EXCEEDED_THE_LIMIT(10021)`。

## 接入真实 AI（可选）

默认走内置 Mock；填上 Key 即接入真实大模型（任意 OpenAI 兼容服务）。

当前推荐**免费**方案是智谱 GLM（永久免费、国内直连、OpenAI 兼容；Key 格式为 `32位十六进制.16位随机串`，要整段复制）：

```ini
# 到 https://open.bigmodel.cn 注册并实名，在「API Keys」新建 Key，点复制按钮取完整 Key
AI_API_KEY=你的完整智谱Key
AI_BASE_URL=https://open.bigmodel.cn/api/paas/v4
AI_MODEL=glm-4-flash
```

> 模型选择：`glm-4-flash` 永久免费、响应快，实测稳定；`glm-4.7-flash` 能力更强但高峰期经常报 `429 1305 该模型当前访问量过大`，遇到限流可切回 `glm-4-flash`（或稍后重试）。

其他免费/试用额度方案（同样只改这三项，均无需要额外请求头）：

| 服务 | BASE_URL | 模型示例 | 免费额度（以官网为准） |
| --- | --- | --- | --- |
| 智谱 GLM（最推荐） | `https://open.bigmodel.cn/api/paas/v4` | `glm-4.7-flash` | Flash 系列永久免费；新用户另送 2000 万 tokens |
| 魔搭 ModelScope | `https://api-inference.modelscope.cn/v1` | `Qwen/Qwen3.5-35B-A3B` | 每日约 2000 次调用（需绑阿里云账号并实名） |
| 火山方舟（豆包） | `https://ark.cn-beijing.volces.com/api/v3` | 控制台创建的模型/接入点 ID | Doubao Lite 每日免费额度（需在控制台手动开通模型） |
| 阿里云百炼 | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus` / `qwen-flash` | 新用户每模型 100 万 tokens，90 天有效 |
| 硅基流动 | `https://api.siliconflow.cn/v1` | 见官网免费模型列表 | 注册送 2000 万 tokens，部分小模型永久免费 |

部分服务商需要额外的请求头，用 `AI_EXTRA_HEADERS` 传 JSON 即可（例如旧版 opencode.ai 的 `x-opencode-session`，代码会自动补）：

填好后**先验证 Key 再重启**（不用重启服务，直接跑）：

```bash
npm run ai:test -- "大理两天怎么玩"
```

它会打印首字延迟、总耗时、流式块数，并把失败原因翻译成中文：

| 报错 | 含义 |
| --- | --- |
| `401` | Key 无效或过期 |
| `402` | 余额不足 |
| `403` | 没有该模型的权限 |
| `404` | `AI_BASE_URL` 少写 `/v1`，或模型名不对 |
| `429` | 请求太频繁 / 额度用尽 |
| `ECONNREFUSED`、`ENOTFOUND` | 地址或端口不对、解析不了域名 |

验证通过后重启 `npm run dev`，聊天页右上角徽标会从「Mock 回答」变成「**已接入模型**」。

### 真实模式下做了什么

- **检索增强**：先把问题里提到的城市/标签/天数拿去社区攻略里检索，取最相关的 3 篇，
  作为 system 上下文喂给模型，要求它优先参考这些真实路线，并在回答里点出《标题》；
  同时把这几篇作为「参考攻略」卡片返回给前端（和 Mock 模式同一套检索逻辑）
- **推理模型支持**：`deepseek-reasoner` 这类会先返回 `reasoning_content`，
  前端单独渲染成可折叠的「推理中」区块，不混进正文
- **失败降级**：上游 4xx/5xx/超时会自动回退 Mock 回答，并在聊天页顶部提示
  「真实模型调用失败，已用内置回答：<原因>」，不会白屏
- **超时与重试**：默认 60 秒超时（`AI_TIMEOUT_MS` 可调），5xx/429 自动重试 2 次；
  地址端口写错这类错误直接失败，不让用户干等

### 换其他服务商

只改 `AI_BASE_URL` + `AI_MODEL` 即可，都是 OpenAI 兼容协议：

| 服务 | BASE_URL | 模型示例 |
| --- | --- | --- |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` / `deepseek-reasoner` |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` |
| Moonshot | `https://api.moonshot.cn/v1` | `moonshot-v1-8k` |
| 通义千问 | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus` / `qwen-flash` |
| 智谱 GLM | `https://open.bigmodel.cn/api/paas/v4` | `glm-4.7-flash`（免费） / `glm-4-plus` |
| opencode-go | `https://opencode.ai/inference/go/v1` | `deepseek-v4.1-flash`（需 `x-opencode-session` 头，代码会自动补；订阅到期会报 403） |

## 目录结构

```
lvyouxianmu/
├─ package.json          # npm workspaces + 一键 dev/build
├─ .env / .env.example   # 前后端共用配置
├─ server/               # Express 后端
│  ├─ src/
│  │  ├─ index.js        # 入口：路由挂载、静态托管、种子兜底
│  │  ├─ config.js       # 读取根目录 .env
│  │  ├─ db.js           # JSON 文件存储（原子写）
│  │  ├─ seed-data.js    # 10 篇精写种子攻略 + POI 池
│  │  ├─ seed-extra.js   # 48 篇按城市生成的示例攻略（16 城 × 3 主题）
│  │  ├─ lib/
│  │  │  ├─ amap.js      # 高德路径规划 / POI 搜索
│  │  │  ├─ mock-route.js# 演示模式下的模拟路线生成
│  │  │  ├─ ai-mock.js   # Mock 回答生成
│  │  │  ├─ ai-retrieval.js # 攻略检索：给真实模型提供上下文
│  │  │  └─ geo.js       # 距离 / 耗时 / 模式元数据
│  │  └─ routes/         # guides / route-api / ai / ai-chats / upload / auth / users / messages
│  ├─ data/db.json       # 运行时数据（已 gitignore）
│  └─ uploads/           # 用户上传的图片与语音
├─ web/                  # Vue 3 前端
│  └─ src/
│     ├─ views/          # 首页 / 详情 / 发布 / AI 对话 / 消息
│     ├─ components/     # 卡片、封面插画、路线地图、时间轴、语音气泡…
│     ├─ api/            # 请求封装 + SSE 客户端
│     ├─ lib/            # 录音（MediaRecorder）、语音播放、图片压缩
│     ├─ stores/         # 登录态、未读消息、AI 对话记录（服务端 / 本地双存储）
│     └─ styles/global.css
├─ scripts/smoke.mjs     # 接口冒烟测试
└─ scripts/e2e.mjs       # 真实浏览器端到端测试 + 截图
```

## API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查（含高德/AI 是否已配置） |
| GET | `/api/admin/config` | 后台是否启用（公开，不含敏感信息） |
| POST | `/api/admin/login` | `{ password }` → 管理员令牌（需配置 `ADMIN_PASSWORD`） |
| GET | `/api/admin/overview` | 后台总览指标与趋势（需管理员令牌） |
| GET | `/api/admin/guides\|users\|comments\|conversations\|ai-chats` | 后台各实体分页列表，支持 `q` 搜索与 `limit/offset` |
| GET | `/api/admin/guides/:id\|users/:id\|conversations/:id\|ai-chats/:id` | 后台实体详情 |
| GET | `/api/admin/system` | 后台系统状态与数据表概况 |
| GET | `/api/config` | 前端启动配置（地图是否可用、交通方式列表） |
| GET | `/api/guides?q=&tag=&city=&author=&sort=recommend\|hot\|new&limit=12&offset=0` | 攻略列表（分页，返回 `total` / `hasMore`；`sort=recommend` 为个性化推荐并附 `reason`） |
| POST | `/api/recommend/event` | `{ type: 'tag'\|'search', value }` 埋点搜索/标签兴趣（需登录；浏览/点赞/收藏/评论/关注已自动记录） |
| GET | `/api/guides/:id` | 攻略详情（浏览量 +1） |
| POST | `/api/guides` | 发布攻略 |
| DELETE | `/api/guides/:id` | 删除攻略 |
| POST | `/api/guides/:id/like` | 点赞 / 取消点赞 |
| GET | `/api/guides/:id/comments` | 攻略评论列表（主评论最新在前，回复按时间正序挂在 `replies` 下） |
| POST | `/api/guides/:id/comments` | 发表评论 `{ text, images[] }`；回复加 `parentId`、`replyToId`（需登录，文字 ≤500 字，图片 ≤9 张） |
| DELETE | `/api/comments/:id` | 删除自己的评论（主评论会连同其下回复一起删除，同时清理评论图片） |
| GET | `/api/tags` | 标签与城市聚合 |
| POST | `/api/route` | `{ stops[], modes[] }` → 按段返回距离、耗时、折线、逐步指引 |
| GET | `/api/places?keyword=&city=` | 地点联想搜索 |
| POST | `/api/ai/chat` | SSE 流式对话（`sources` / `meta` / `thinking` / `delta` / `done` 事件） |
| GET | `/api/ai/status` | 当前是 Mock 还是真实模型、用的哪个模型 |
| GET | `/api/ai/conversations` | AI 对话记录列表（需登录） |
| POST | `/api/ai/conversations` | 新建对话 |
| GET | `/api/ai/conversations/:id` | 单个对话的完整消息 |
| PATCH | `/api/ai/conversations/:id` | 改名 / 覆盖消息（流式结束后保存一次） |
| DELETE | `/api/ai/conversations/:id` | 删除对话 |
| POST | `/api/upload` | 图片上传：单张用 `file` 字段，多张用 `files` 字段（≤20 张，单张 ≤8MB） |
| POST | `/api/upload/voice` | 语音上传（`file` 字段，audio/*，≤4MB），返回 `/uploads/xxx.webm` |
| POST | `/api/auth/code` | 发送邮箱验证码（演示模式直接返回 `devCode`） |
| POST | `/api/auth/login` | `{ email, code }` → `{ token, user }` |
| GET | `/api/auth/me` | 用 `Authorization: Bearer <token>` 换回当前用户 |
| PATCH | `/api/auth/profile` | 改昵称 / 简介 / 头像（`{ name?, bio?, avatar? }`，avatar 传 `/uploads/...` 或 null） |
| POST | `/api/auth/logout` | 退出登录 |
| POST | `/api/guides/:id/favorite` | `{ on: boolean }` 收藏 / 取消收藏（需登录） |
| GET | `/api/users/:id` | 用户主页资料：昵称、简介、头像、攻略/获赞/粉丝/关注统计、`isFollowing` |
| POST | `/api/users/:id/follow` | `{ on: boolean }` 关注 / 取关（需登录，不能关注自己） |
| GET | `/api/users/:id/followers` | 粉丝列表 |
| GET | `/api/users/:id/following` | 关注列表 |
| GET | `/api/conversations` | 我的私信会话列表（含每人未读数） |
| POST | `/api/conversations` | `{ userId }` 开始 / 继续和某人的私信 |
| GET | `/api/conversations/:id` | 会话详情 + 全部消息（读的同时标记已读） |
| POST | `/api/conversations/:id/messages` | `{ text }` / `{ audio: { url, duration } }` / `{ image: { url, width, height } }` / `{ sticker: "😀" }`，可组合；贴图只接受纯 emoji（不能夹带文字） |
| GET | `/api/messages/unread` | 未读总数（底部 Tab 红点） |

### 登录与权限

- 登录方式：**邮箱 + 6 位验证码**，验证码 10 分钟有效，同一邮箱 5 次错误后作废
- 没有接邮件服务时（默认演示模式），验证码会直接显示在登录页并打印在服务端日志里
- 登录成功后返回一个随机 token，前端存 `localStorage`，30 天有效
- 需要登录的地方：发布攻略、收藏、我的页面；未登录访问会跳 `/login?redirect=...`，
  登录后自动回到原页面
- 攻略的作者信息取自登录用户，删除攻略只允许作者本人

### 接入真实邮箱（登录验证码）

不配 SMTP 时是**演示模式**：验证码直接显示在登录页。配置后就会真的发邮件，
登录页只提示「验证码已发送到 xxx」，不再返回验证码。

在根目录 `.env` 里填 SMTP（以 QQ 邮箱为例）：

```ini
SMTP_HOST=smtp.qq.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=你的邮箱@qq.com
SMTP_PASS=授权码          # 设置-账户里开启 SMTP 后生成的授权码，不是登录密码
MAIL_FROM=你的邮箱@qq.com  # 多数服务商要求与 SMTP_USER 一致
MAIL_FROM_NAME=培歌行
```

其它常见服务商：

| 服务 | SMTP_HOST | SMTP_PORT | 说明 |
| --- | --- | --- | --- |
| QQ 邮箱 | smtp.qq.com | 465 | 需要授权码 |
| 163 邮箱 | smtp.163.com | 465 | 需要客户端授权码 |
| 阿里云邮件推送 | smtpdm.aliyun.com | 465 | 发信地址要先在控制台验证 |
| 腾讯企业邮 | smtp.exmail.qq.com | 465 | 用邮箱账号 + 客户端专用密码 |

改完重启 `npm run dev`，登录页顶部提示会变成「验证码会发到你的邮箱」。

**先别急着登录，用命令行验证一下配置**（不用重启，改了 `.env` 直接跑）：

```bash
npm run mail:test -- 934778945@qq.com
```

它会打印当前读到的主机/端口/账号、实际连一次 SMTP，并把失败原因翻译成中文：

| 报错 | 含义 |
| --- | --- |
| `EAUTH` / `535` | 授权码错了，或者用了邮箱登录密码 |
| `ECONNREFUSED` | 端口写错，或本地没有 SMTP 服务 |
| `ETIMEDOUT` / `ESOCKET` | 465 要 `SMTP_SECURE=true`，587/25 要 `false` |
| `501` / `EENVELOPE` | `MAIL_FROM` 必须和 `SMTP_USER` 完全一致 |

成功会打印 `messageId` 和 `accepted`；收件箱没看到就先翻垃圾邮件。

**没有邮箱也能本地验证发信链路**：项目带了一个极简 SMTP 收信服务器，

```bash
node scripts/smtp-catcher.mjs   # 监听 127.0.0.1:2525，邮件正文写到 scripts/.smtp-inbox.txt
```

再开一个配了 SMTP 的后端实例即可：

```bash
PORT=8799 SMTP_HOST=127.0.0.1 SMTP_PORT=2525 SMTP_SECURE=false \
SMTP_USER=test@example.com SMTP_PASS=test MAIL_FROM=test@example.com \
node server/src/index.js
```

**限流**：同一邮箱 60 秒一次、每小时 5 次，超出返回 429；
发信失败会作废当次验证码并返回 502，避免用户拿着收不到的码干等。

### 路线数据结构（分段交通）

```jsonc
{
  "mode": "bicycling",                                  // 默认/主交通方式
  "modes": ["bicycling", "bicycling", "transit"],       // 长度 = stops.length - 1
  "stops": [
    { "name": "大理古城", "lng": 100.1647, "lat": 25.6935 },
    { "name": "才村码头", "lng": 100.169,  "lat": 25.71   },
    { "name": "喜洲古镇", "lng": 100.123,  "lat": 25.845  },
    { "name": "双廊古镇", "lng": 100.185,  "lat": 25.908  }
  ]
}
```

`POST /api/route` 会逐段算路，返回 `legs[]`，每段带自己的
`mode / modeLabel / color / distance / duration / polyline / steps`：

```jsonc
{
  "mixed": true,
  "modeLabel": "混合交通",
  "distance": 54000, "duration": 7140,
  "legs": [
    { "index": 1, "mode": "bicycling", "from": {...}, "to": {...},
      "distance": 2700, "duration": 660, "polyline": [...], "steps": [...] },
    ...
  ]
}
```

前端据此把每段画成不同颜色（步行用虚线），并在段中点标出「骑行 11 分钟」。
老数据只有统一 `mode` 时，会自动展开成每段相同，不需要迁移。

## 测试

```bash
# 需要后端在跑
node scripts/smoke.mjs

# 需要后端 + 前端都在跑；会真实点一遍搜索、切交通方式、AI 对话、发布攻略、移动端布局
node scripts/e2e.mjs

# 后台页面：需要后端在跑，桌面/手机两种视口逐页切换并截图
node scripts/admin-smoke.mjs http://localhost:8787 你的管理员密码
```

e2e 依赖本机已安装的 Microsoft Edge，路径写在 `scripts/e2e.mjs` 顶部，可按需修改。

> e2e 的登录流程是从登录页读取**演示模式**返回的验证码，所以跑测试时请把 `.env` 里的 SMTP 留空；
> 配了真实邮箱后，验证码会发到邮箱，测试脚本读不到。

## 生产部署

```bash
npm run build      # 构建前端到 web/dist
npm start          # 后端会自动托管 dist，访问 http://localhost:8787
```

## 数据说明

- 数据存放在 MySQL 的 `peigexing` 库中，连接配置见 `.env` 的 `MYSQL_*`
- 表结构：`guides`（攻略）、`users`（用户/关注/收藏）、`sessions`（登录 token）、
  `conversations` + `messages`（私信）、`ai_chats`（AI 对话）、`app_stats`（统计）
- 嵌套字段（图片、标签、路线、统计、消息附件等）用 MySQL 的 `JSON` 列保存，对外 API 结构保持不变
- 旧版 `server/data/db.json` 可用 `npm run migrate` 一次性导入；导入后原文件仍保留作备份
- 重置攻略：`npm run seed:force`（只重置 `guides` 表，不动用户和登录数据）
- 图片存在 `server/uploads/`，通过 `/uploads/xxx` 访问；一篇攻略最多 20 张，第一张即封面
- 删除攻略时会连带删除它引用的图片文件，不会在 uploads 里留垃圾

## 已知限制

- 演示模式的路线是按直线插值出来的**示意**，不代表真实道路
- 邮件登录需要自己配 SMTP；没配时验证码直接显示在页面上（仅适合本地/演示）
- 只做了邮箱验证码登录，没有密码登录、第三方登录、找回密码
- 高德 JS API 需要联网；离线时地图会自动回退到 SVG 示意图
