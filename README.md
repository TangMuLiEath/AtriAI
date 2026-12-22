# Prompt Vault｜提示词库

把即梦等平台上看到的图片和对应提示词一键存进自己的库，以后创作时按图找提示词。

三部分：

| 目录 | 作用 |
|---|---|
| `extension/` | Edge / Chrome 扩展（MV3）。在即梦页面每张图片左下角注入「保存提示词」按钮 |
| `server/` | Node + Fastify 后端，MySQL 存提示词，磁盘存图片 |
| `web/` | 提示词库管理页（瀑布流浏览、大图、复制、标签、搜索） |

## 工作原理

扩展分两层脚本跑在即梦页面里：

1. **`hook-main.js`**（页面主世界）：拦截页面自己发出的 `fetch` / `XHR`，把接口返回的 JSON 转发给扩展。列表接口里本来就带着每条作品的提示词，所以**不用点进详情页**就能拿到。
2. **`content.js`**（隔离世界）：缓存这些接口数据，用 `MutationObserver` 给每个作品卡片加按钮；点击时按作品 ID 从缓存里查提示词，下载封面图，一起 POST 到服务器。

接口数据里找不到提示词时（页面改版、数据没加载），会弹一个手动输入框兜底，图片照存。

加新平台：在 `extension/adapters.js` 里加一个适配器（卡片选择器、ID 取法、提示词字段），再在 `manifest.json` 的 `content_scripts.matches` 加域名。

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

- 依赖即梦当前页面结构（`a[href*="/detail/"]` 卡片）和接口字段名。平台改版后按钮可能不出现或抓不到提示词，需要改 `adapters.js`。
- 没有域名，目前用 `IP:8080` 访问；以后加域名只需改 Nginx `server_name` 和扩展里的服务器地址。
- 视频类作品只存封面图和提示词。
