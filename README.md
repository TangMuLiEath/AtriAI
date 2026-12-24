# AtriAI · 提示词 AI 创作平台

把即梦等平台上看到的图片、视频和对应提示词一键存进自己的库，以后创作时按画面找提示词。

三部分：

| 目录 | 作用 |
|---|---|
| `extension/` | Edge / Chrome 扩展（MV3）。在即梦页面每张图片左下角注入「保存提示词」按钮 |
| `server/` | Node + Fastify 后端，MySQL 存提示词，磁盘存图片 |
| `web/` | 提示词库管理页（瀑布流浏览、大图、复制、标签、搜索） |

## 功能

### 采集（扩展）
- 即梦探索页瀑布流（灵感图片卡片、短片视频卡片）与详情弹窗：卡片左下角「保存提示词」按钮，详情弹窗右下角悬浮「保存提示词」按钮，一键存提示词 + 封面；视频作品额外下载视频文件（≤300MB）、时长、比例、是否有声
- 从页面自己的接口响应里取数据，不用点进详情页；接口里没有提示词时按封面哈希 / 标题反查作品 ID，再取作品详情页的 SSR 数据兜底；还取不到才弹手动输入框
- 同一作品重复保存会去重（卡片用封面哈希当去重标识，详情页用作品 ID）

### 管理页
- 瀑布流浏览，视频卡片悬停预览、显示时长角标；卡片悬停可直接复制提示词 / 收藏
- 筛选：关键词（提示词/标题/备注/作者/标签）、平台多选、模型多选、标签多选、图片/视频、只看收藏；排序：最新/最早/收藏优先
- 详情：视频播放、字数统计、复制负向提示词、标签联想、编辑备注
- 导出：JSON（完整备份）/ CSV / Markdown
- 手动添加：右上角「手动添加」直接录入提示词，封面图支持选择文件、拖拽、Ctrl+V 粘贴截图；来源标记为「手动录入」，可填标题、负向提示词、模型、比例、标签、备注
- 变量模板：提示词里写成 `{{名称}}` 或 `{{名称=默认值}}`，详情里填值即可生成新提示词，可复制或「另存为新条目」（自动带上封面与标签）
- 随机抽一条：侧边栏「随机抽一条」按当前筛选条件随机打开一条
- AI 助手：在 `.env` 填 `AI_API_KEY`（默认 DeepSeek，任何 OpenAI 兼容接口均可）后，右上角出现「AI 助手」：描述想做的图/视频，后端从库里挑风格相近的提示词做参考，生成正向 + 负向提示词，可继续追问调整、复制、一键保存到库；只发送提示词文字，不发送图片。每次调用的 token 用量记录在 `ai_usage` 表，面板显示本次 / 今日 / 累计消耗；在 `.env` 填 `AI_PRICE_IN` / `AI_PRICE_OUT`（元 / 百万 token）后额外显示费用估算

## 工作原理

扩展分两层脚本跑在即梦页面里：

1. **`hook-main.js`**（页面主世界）：拦截页面自己发出的 `fetch` / `XHR`，把接口返回的 JSON 转发给扩展。
2. **`content.js`**（隔离世界）：缓存这些接口数据，用 `MutationObserver` 给每个作品卡片加按钮。探索页瀑布流卡片本身没有链接和作品 ID，只有封面图 `img.cover-*`：从 CDN 地址里抠出资源哈希（`tos-cn-i-xxx/<hash>~tplv-...`）当去重标识，先按哈希在接口缓存里找提示词；找不到就按哈希 / 标题从缓存里拿作品 ID，再 `fetch` 该作品的 `/ai-tool/work-detail/<id>` 页面，解析 SSR 的 `window._ROUTER_DATA.loaderData['...work-detail...'].workDetail.value`（含 prompt / 标题 / 作者 / 模型 / 比例 / 视频地址）兜底。详情弹窗（SPA 打开）右下角另有悬浮按钮，直接从弹窗 DOM 的 `[class*="prompt-value"]` 抓提示词，同样有 SSR 兜底。
3. **`adapters.js`**：平台适配层。`jimeng.findCards` 认三种卡片（旧式 `<a href="/work-detail/<id>">`、灵感瀑布流 `div.feed-item-*`、短片瀑布流 `div.masonry-card-*`）；`findMeta` 按作品 ID / 封面哈希 / 标题三种方式匹配缓存对象；`metaFromObject` 把单个作品对象（如 `workDetail.value`）转成保存用 meta。

接口数据里找不到提示词时（页面改版、数据没加载），会弹一个手动输入框兜底，图片照存。

加新平台：在 `extension/adapters.js` 的 `PLATFORMS` 加域名和标签、在 `adapters` 加一个适配器（卡片选择器、ID 取法、字段提取），再在 `manifest.json` 的 `content_scripts.matches` 加域名。管理页的平台名映射在 `web/src/main.ts` 的 `PLATFORM_LABELS`。

## 数据

- 表 `prompt_item`：提示词、模型、比例、时长、媒体类型、收藏、标签（JSON）等；老库启动时自动补列
- 图片 `data/images/`，视频 `data/videos/`
- 备份：`mysqldump prompt_vault` + 打包 `data/`；或管理页「导出 → JSON」

## 本地开发

```bash
cd server && npm install && npm run check   # 后端类型检查
cd web    && npm install && npm run check   # 管理页类型检查
```

扩展不用构建：Edge 打开 `edge://extensions` → 开发人员模式 → 加载压缩的扩展 → 选 `extension/` 目录。改了脚本点一下刷新。

## 服务器部署（Ubuntu 24.04 + Docker + 宿主机 MySQL）

服务器已准备好：MySQL 8（`127.0.0.1:3306`，库 `prompt_vault`，账号 `promptvault`）、Nginx 已在跑、8080 端口空闲。

### 1. 拉代码、填配置

```bash
cd /opt && git clone <仓库地址> prompt-vault && cd prompt-vault
cp .env.example .env
vi .env      # 填 DB_PASS 和 ACCESS_TOKEN
```

`ACCESS_TOKEN` 生成一串随机字符串即可：`openssl rand -hex 24`。

### 2. 启动

```bash
docker compose up -d --build
docker compose logs -f app      # 看到 "prompt-vault 已启动 :3001" 即可 Ctrl+C
curl -H "Authorization: Bearer <ACCESS_TOKEN>" http://127.0.0.1:3001/api/items?limit=1
```

MySQL 跑在宿主机，容器里通过 `host.docker.internal`（host-gateway）访问 `127.0.0.1:3306`，已在 compose 里配好。

### 3. Nginx

```bash
cp deploy/nginx/prompt-vault.conf /etc/nginx/conf.d/prompt-vault.conf
nginx -t && systemctl reload nginx
```

### 4. 腾讯云安全组放通 8080

控制台 → 轻量云服务器 → 防火墙 → 添加规则：TCP 8080，来源 `0.0.0.0/0`。

### 5. 浏览器扩展设置

Edge 加载 `extension/` 目录后，扩展设置页填：

- 服务器地址：`http://<服务器公网IP>:8080`
- 访问令牌：`.env` 里的 `ACCESS_TOKEN`

点「保存并测试连接」，提示连接成功即可。

管理页：浏览器打开 `http://<服务器公网IP>:8080`，首次输入同一个令牌。

## 数据与备份

- 图片：`data/images/`（compose 挂载到宿主机 `./data`）
- 提示词：MySQL `prompt_vault.prompt_item`

备份：`mysqldump prompt_vault` + 打包 `data/` 目录。

## 更新

```bash
git pull && docker compose up -d --build
```

## 已知限制

- 依赖即梦当前页面结构（探索页瀑布流卡片的 `feed-item-*` / `masonry-card-*` 类名、封面 `img.cover-*`、详情弹窗 `prompt-value` / `prompt-tags` 类名）和接口字段名。CSS Modules 哈希后缀会变，匹配用的是前缀，平台改版后按钮可能不出现或抓不到提示词，需要改 `adapters.js` / `content.js`。
- 目前只有即梦一个适配器；可灵等平台需按上面的方式新增。
- 没有域名，目前用 `IP:8080` 访问；以后加域名只需改 Nginx `server_name` 和扩展里的服务器地址。
- 批量选择/批量打标签尚未实现，可先导出 CSV 处理。
