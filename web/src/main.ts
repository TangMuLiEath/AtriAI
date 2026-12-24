import './style.css';

interface Item {
  id: number;
  platform: string;
  externalId: string;
  mediaType: 'image' | 'video';
  prompt: string;
  negativePrompt: string | null;
  model: string | null;
  aspectRatio: string | null;
  duration: number | null;
  hasAudio: boolean | null;
  imageUrl: string | null;
  videoUrl: string | null;
  imageWidth: number | null;
  imageHeight: number | null;
  sourceUrl: string | null;
  title: string | null;
  author: string | null;
  note: string | null;
  tags: string[];
  favorite: boolean;
  createdAt: string;
}

interface Meta {
  platforms: { name: string; count: number }[];
  models: { name: string; count: number }[];
  tags: { name: string; count: number }[];
}

interface UsageSummary { today: number; total: number; calls: number; promptTokens: number; completionTokens: number }
interface AssistResult {
  prompt: string;
  negativePrompt: string | null;
  references: { id: number; title: string }[];
  model: string;
  librarySize: number;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
  usageSummary: UsageSummary;
  priceIn: number;
  priceOut: number;
}

const fmtK = (n: number) => (n >= 10000 ? `${(n / 10000).toFixed(1)}万` : n.toLocaleString());
const fmtCny = (yuan: number) => (yuan < 0.01 ? `≈ ¥${yuan.toFixed(3)}` : `≈ ¥${yuan.toFixed(2)}`);
/** 按单价（元 / 百万 token）估算费用，单价为 0 时返回空 */
function estCost(u: { promptTokens: number; completionTokens: number }, priceIn: number, priceOut: number) {
  if (!priceIn && !priceOut) return '';
  return fmtCny((u.promptTokens * priceIn + u.completionTokens * priceOut) / 1_000_000);
}

type Sort = 'newest' | 'oldest' | 'favorite';
const SORT_LABELS: Record<Sort, string> = { newest: '最新保存', oldest: '最早保存', favorite: '收藏优先' };
const APP_NAME = 'AtriAI';
const APP_VERSION = 'v0.3';

// ---------- 内联 SVG 图标（线性，1.5 描边） ----------
const svg = (inner: string, size = 16) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const ICON = {
  // 字母 A + 星芒
  logo: `<svg width="28" height="28" viewBox="0 0 32 32" fill="none" aria-hidden="true">
    <defs><linearGradient id="pvGrad" x1="0" y1="0" x2="32" y2="32"><stop offset="0" stop-color="#2f6f5e"/><stop offset="1" stop-color="#1f3d35"/></linearGradient></defs>
    <path d="M8 26L16 5l8 21" stroke="url(#pvGrad)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M11 18h10" stroke="url(#pvGrad)" stroke-width="2" stroke-linecap="round"/>
    <path d="M25 6v5M22.5 8.5h5" stroke="url(#pvGrad)" stroke-width="1.4" stroke-linecap="round"/>
  </svg>`,
  search: svg('<circle cx="11" cy="11" r="7"/><path d="M16.5 16.5L21 21"/>', 16),
  refresh: svg('<path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4v7h-7"/>', 15),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>', 16),
  copy: svg('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/>', 14),
  star: svg('<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z"/>', 14),
  download: svg('<path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M4 20h16"/>', 15),
  play: svg('<path d="M7 5v14l11-7z"/>', 18),
  all: svg('<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/>', 16),
  image: svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 15l5-5 4 4 3-3 6 6"/><path d="M8 8.5h.01"/>', 16),
  video: svg('<rect x="3" y="5" width="13" height="14" rx="2"/><path d="M16 10l5-3v10l-5-3z"/>', 16),
  tag: svg('<path d="M20 13l-7 7-9-9V4h7l9 9z"/><path d="M7.5 7.5h.01"/>', 14),
  menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>', 16),
  chevronLeft: svg('<path d="M15 6l-6 6 6 6"/>', 16),
  chevron: svg('<path d="M6 9l6 6 6-6"/>', 14),
  check: svg('<path d="M5 12l5 5L20 7"/>', 14),
  link: svg('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"/>', 16),
  plus: svg('<path d="M12 5v14M5 12h14"/>', 16),
  shuffle: svg('<path d="M16 3h5v5"/><path d="M4 20L21 3"/><path d="M21 16v5h-5"/><path d="M15 15l6 6"/><path d="M4 4l5 5"/>', 16),
  spark: svg('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>', 16),
  // 细线枝叶 + 画框（黛绿）
  empty: `<svg width="96" height="96" viewBox="0 0 64 64" fill="none" aria-hidden="true">
    <defs><linearGradient id="pvGradE" x1="0" y1="0" x2="64" y2="64"><stop offset="0" stop-color="#2f6f5e"/><stop offset="1" stop-color="#1f3d35"/></linearGradient></defs>
    <rect x="8" y="12" width="48" height="40" rx="3" stroke="url(#pvGradE)" stroke-width="1.4"/>
    <path d="M8 44c8-8 13-14 18-20" stroke="url(#pvGradE)" stroke-width="1.4" stroke-linecap="round"/>
    <path d="M26 24c-6-1-9-5-9-10 6 1 9 5 9 10z" stroke="url(#pvGradE)" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M18 32c-6 0-10-4-10-9 6 0 10 4 10 9z" stroke="url(#pvGradE)" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M26 24c1-6 5-9 10-9-1 6-5 9-10 9z" stroke="url(#pvGradE)" stroke-width="1.2" stroke-linejoin="round"/>
    <circle cx="34" cy="30" r="1.8" stroke="#b08d57" stroke-width="1.2"/>
    <path d="M26 24c4 2 8 4 12 6" stroke="#b08d57" stroke-width="1" stroke-linecap="round" stroke-opacity="0.8"/>
    <path d="M46 8v6M43 11h6" stroke="#b08d57" stroke-width="1.2" stroke-linecap="round"/>
  </svg>`,
};

const PLATFORM_LABELS: Record<string, string> = { jimeng: '即梦', manual: '手动录入' };
const MANUAL_PLATFORM = 'manual';
const IMAGE_MAX_BYTES = 30 * 1024 * 1024;
const RATIO_OPTIONS = ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3', '21:9'];
const platformName = (p: string) => PLATFORM_LABELS[p] || p;

const TOKEN_KEY = 'pv_token';
const SIDEBAR_KEY = 'pv_sidebar_collapsed';
const app = document.getElementById('app')!;
let token = localStorage.getItem(TOKEN_KEY) || '';
let items: Item[] = [];
let total = 0;
let meta: Meta = { platforms: [], models: [], tags: [] };
let sidebarCollapsed = localStorage.getItem(SIDEBAR_KEY) === '1';
let drawerOpen = false;
let loading = false;
let connectionOk: boolean | null = null;
let aiEnabled: boolean | null = null;

const filters = {
  q: '',
  platforms: new Set<string>(),
  models: new Set<string>(),
  tags: new Set<string>(),
  favorite: false,
  media: '' as '' | 'image' | 'video',
  sort: (localStorage.getItem('pv_sort') || 'newest') as Sort,
};
let offset = 0;
const PAGE = 60;

// ---------- API ----------
async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) },
  });
  if (res.status === 401) {
    localStorage.removeItem(TOKEN_KEY);
    token = '';
    renderGate('令牌无效，请重新输入');
    throw new Error('unauthorized');
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

const withToken = (path: string) => `${path}${path.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`;
const mediaUrl = (item: Item, kind: 'image' | 'video') =>
  kind === 'image' ? (item.imageUrl ? withToken(item.imageUrl) : '') : item.videoUrl ? withToken(item.videoUrl) : '';

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function formatDuration(sec: number | null) {
  if (!sec) return '';
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

let toastTimer: number | undefined;
function toast(msg: string) {
  let el = document.querySelector<HTMLElement>('.toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  requestAnimationFrame(() => el!.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el?.classList.remove('show'), 1800);
}

function brandHtml(withSub = true) {
  return `<div class="brand">${ICON.logo}<div class="brand-text"><span class="brand-name">${APP_NAME}</span>${withSub ? '<span class="brand-sub">提示词 AI 创作平台</span>' : ''}</div></div>`;
}

// ---------- 首次进入：填令牌 ----------
function renderGate(err = '') {
  app.className = 'gate-wrap';
  app.innerHTML = `
    <div class="gate glass">
      ${brandHtml()}
      <p>输入服务器 .env 里的 ACCESS_TOKEN 进入提示词库。</p>
      <input id="tokenInput" type="password" placeholder="访问令牌" value="${escapeHtml(token)}" autocomplete="off" />
      <div class="err">${escapeHtml(err)}</div>
      <button class="btn primary" id="tokenGo">进入</button>
    </div>`;
  const input = document.getElementById('tokenInput') as HTMLInputElement;
  document.getElementById('tokenGo')!.onclick = async () => {
    token = input.value.trim();
    try {
      await api('/api/items?limit=1');
      localStorage.setItem(TOKEN_KEY, token);
      connectionOk = true;
      renderShell();
      await load(true, true);
    } catch (e) {
      renderGate((e as Error).message);
    }
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') document.getElementById('tokenGo')!.click();
  });
  input.focus();
}

// ---------- 整体布局：侧边栏 + 主区 ----------
function navActive(): 'all' | 'image' | 'video' | 'fav' {
  if (filters.favorite) return 'fav';
  if (filters.media === 'image') return 'image';
  if (filters.media === 'video') return 'video';
  return 'all';
}

function renderShell() {
  app.className = 'layout' + (sidebarCollapsed ? ' collapsed' : '');
  app.innerHTML = `
    <aside class="sidebar glass" id="sidebar" aria-label="导航">
      <div class="side-top">
        ${brandHtml()}
        <button class="icon-btn ghost collapse-btn" id="collapseBtn" aria-label="${sidebarCollapsed ? '展开侧边栏' : '折叠侧边栏'}" title="${sidebarCollapsed ? '展开侧边栏' : '折叠侧边栏'}">${ICON.chevronLeft}</button>
      </div>
      <nav class="nav" id="nav">
        ${[['all', '全部提示词', ICON.all], ['image', '图片', ICON.image], ['video', '视频', ICON.video], ['fav', '收藏', ICON.star]]
          .map(([k, label, icon]) => `<button class="nav-item ${navActive() === k ? 'on' : ''}" data-nav="${k}" title="${label}"><span class="nav-icon">${icon}</span><span class="nav-label">${label}</span></button>`)
          .join('')}
      </nav>
      <div class="side-section">
        <div class="side-title"><span class="nav-icon">${ICON.tag}</span><span class="nav-label">标签</span></div>
        <div class="side-tags" id="sideTags"></div>
      </div>
      <div class="side-tools">
        <div class="side-title"><span class="nav-icon">${ICON.download}</span><span class="nav-label">导出</span></div>
        <a class="nav-item" href="${withToken('/api/export?format=json')}" download title="导出 JSON"><span class="nav-icon">${svg('<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>', 16)}</span><span class="nav-label">JSON</span></a>
        <a class="nav-item" href="${withToken('/api/export?format=csv')}" download title="导出 CSV"><span class="nav-icon">${svg('<path d="M3 6h18v12H3z"/><path d="M3 10h18M9 6v12"/>', 16)}</span><span class="nav-label">CSV</span></a>
        <a class="nav-item" href="${withToken('/api/export?format=md')}" download title="导出 Markdown"><span class="nav-icon">${svg('<path d="M4 5h16v14H4z"/><path d="M7 9v6M10 9l2 6 2-6M17 9v6"/>', 16)}</span><span class="nav-label">Markdown</span></a>
        <button class="nav-item" id="reload" title="刷新"><span class="nav-icon">${ICON.refresh}</span><span class="nav-label">刷新</span></button>
        <button class="nav-item" id="randomBtn" title="按当前筛选条件随机抽一条"><span class="nav-icon">${ICON.shuffle}</span><span class="nav-label">随机抽一条</span></button>
        <button class="nav-item" id="copyAddr" title="复制服务器地址（填到扩展设置里）"><span class="nav-icon">${ICON.link}</span><span class="nav-label">复制服务器地址</span></button>
      </div>
      <div class="side-foot">
        <span class="dot ${connectionOk === null ? '' : connectionOk ? 'ok' : 'bad'}" id="statusDot"></span>
        <span class="nav-label">${APP_NAME} ${APP_VERSION}</span>
      </div>
    </aside>

    <div class="main">
      <header class="toolbar glass">
        <button class="icon-btn ghost drawer-btn" id="drawerBtn" aria-label="打开菜单">${ICON.menu}</button>
        <div class="search"><span class="search-icon">${ICON.search}</span><input id="q" type="search" placeholder="搜索提示词 / 标题 / 备注 / 作者 / 标签…" value="${escapeHtml(filters.q)}" aria-label="搜索" /></div>
        <div class="dropdown" id="sort">
          <button class="dropdown-btn" id="sortBtn" aria-haspopup="listbox" aria-expanded="false" aria-label="排序方式"><span id="sortLabel">${SORT_LABELS[filters.sort]}</span>${ICON.chevron}</button>
          <div class="dropdown-menu" id="sortMenu" role="listbox" aria-label="排序方式" hidden>
            ${(Object.keys(SORT_LABELS) as Sort[]).map((k) => `<button class="dropdown-option" role="option" data-sort="${k}" aria-selected="${filters.sort === k}">${SORT_LABELS[k]}${filters.sort === k ? ICON.check : ''}</button>`).join('')}
          </div>
        </div>
        <span class="count" id="count"></span>
        ${aiEnabled ? `<button class="btn accent ai-btn" id="aiBtn" title="参考库里的提示词，让 AI 帮你写一版">${ICON.spark}<span class="lbl">AI 助手</span></button>` : ''}
        <button class="btn primary new-btn" id="newBtn" title="手动添加一条提示词（可带封面图）">${ICON.plus}<span class="lbl">手动添加</span></button>
      </header>
      <div class="chips" id="chips"></div>
      <div class="grid" id="grid"></div>
      <div class="more" id="more"></div>
    </div>`;

  bindShell();
  renderSidebarTags();
  renderChips();
}

function bindShell() {
  const q = document.getElementById('q') as HTMLInputElement;
  let timer: number | undefined;
  q.addEventListener('input', () => {
    clearTimeout(timer);
    timer = window.setTimeout(async () => {
      filters.q = q.value.trim();
      await load(true);
    }, 250);
  });

  const sortWrap = document.getElementById('sort')!;
  const sortBtn = document.getElementById('sortBtn') as HTMLButtonElement;
  const sortMenu = document.getElementById('sortMenu') as HTMLElement;
  const setSortOpen = (open: boolean) => {
    sortWrap.classList.toggle('open', open);
    sortMenu.hidden = !open;
    sortBtn.setAttribute('aria-expanded', String(open));
  };
  sortBtn.onclick = (e) => {
    e.stopPropagation();
    setSortOpen(sortMenu.hidden);
  };
  sortMenu.querySelectorAll<HTMLButtonElement>('.dropdown-option').forEach((opt) => {
    opt.onclick = async (e) => {
      e.stopPropagation();
      filters.sort = opt.dataset.sort as Sort;
      localStorage.setItem('pv_sort', filters.sort);
      (document.getElementById('sortLabel') as HTMLElement).textContent = SORT_LABELS[filters.sort];
      sortMenu.querySelectorAll<HTMLElement>('.dropdown-option').forEach((o) => {
        const on = o.dataset.sort === filters.sort;
        o.setAttribute('aria-selected', String(on));
        o.innerHTML = SORT_LABELS[o.dataset.sort as Sort] + (on ? ICON.check : '');
      });
      setSortOpen(false);
      await load(true);
    };
  });
  document.addEventListener('click', (e) => {
    if (!sortWrap.contains(e.target as Node)) setSortOpen(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !sortMenu.hidden) {
      setSortOpen(false);
      sortBtn.focus();
    }
  });

  document.querySelectorAll<HTMLButtonElement>('#nav .nav-item[data-nav]').forEach((b) => {
    b.onclick = async () => {
      const nav = b.dataset.nav as 'all' | 'image' | 'video' | 'fav';
      filters.favorite = nav === 'fav';
      filters.media = nav === 'image' ? 'image' : nav === 'video' ? 'video' : '';
      closeDrawer();
      await load(true);
    };
  });

  document.getElementById('collapseBtn')!.onclick = () => {
    sidebarCollapsed = !sidebarCollapsed;
    localStorage.setItem(SIDEBAR_KEY, sidebarCollapsed ? '1' : '0');
    app.classList.toggle('collapsed', sidebarCollapsed);
  };

  document.getElementById('drawerBtn')!.onclick = () => {
    drawerOpen = !drawerOpen;
    app.classList.toggle('drawer-open', drawerOpen);
  };
  document.addEventListener('click', (e) => {
    if (!drawerOpen) return;
    if (!(e.target as HTMLElement).closest('.sidebar') && !(e.target as HTMLElement).closest('#drawerBtn')) closeDrawer();
  });

  document.getElementById('reload')!.onclick = () => load(true, true);
  document.getElementById('randomBtn')!.onclick = () => randomPick();
  document.getElementById('copyAddr')!.onclick = () => copyAddress();
  document.getElementById('newBtn')!.onclick = () => openEditor();
  const aiBtn = document.getElementById('aiBtn');
  if (aiBtn) aiBtn.onclick = () => openAssist();
}

function closeDrawer() {
  drawerOpen = false;
  app.classList.remove('drawer-open');
}

function renderNavState() {
  const active = navActive();
  document.querySelectorAll<HTMLButtonElement>('#nav .nav-item[data-nav]').forEach((b) => b.classList.toggle('on', b.dataset.nav === active));
}

function renderSidebarTags() {
  const box = document.getElementById('sideTags');
  if (!box) return;
  const tags = meta.tags.slice(0, 30);
  box.innerHTML = tags.length
    ? tags.map((t) => `<button class="side-tag ${filters.tags.has(t.name) ? 'on' : ''}" data-tag="${escapeHtml(t.name)}" title="${escapeHtml(t.name)}（${t.count}）"><span class="nav-label">${escapeHtml(t.name)}</span><span class="n">${t.count}</span></button>`).join('')
    : '<span class="nav-label side-empty">保存后出现的标签会显示在这里</span>';
  box.querySelectorAll<HTMLButtonElement>('.side-tag').forEach((b) => {
    b.onclick = async () => {
      const name = b.dataset.tag!;
      if (filters.tags.has(name)) filters.tags.delete(name);
      else filters.tags.add(name);
      closeDrawer();
      await load(true);
    };
  });
}

function chipHtml(kind: 'platforms' | 'models', name: string, count: number, label?: string) {
  const on = filters[kind].has(name);
  return `<button class="chip ${on ? 'on' : ''}" data-kind="${kind}" data-name="${escapeHtml(name)}" aria-pressed="${on}">${escapeHtml(label || name)}<span class="n">${count}</span></button>`;
}

function renderChips() {
  const box = document.getElementById('chips');
  if (!box) return;
  const hasAnyFilter = filters.platforms.size || filters.models.size || filters.tags.size || filters.favorite || filters.media;
  const groups: string[] = [];
  if (meta.platforms.length) groups.push(`<div class="chip-group"><span class="chip-label">平台</span>${meta.platforms.map((p) => chipHtml('platforms', p.name, p.count, platformName(p.name))).join('')}</div>`);
  if (meta.models.length) groups.push(`<div class="chip-group"><span class="chip-label">模型</span>${meta.models.map((m) => chipHtml('models', m.name, m.count)).join('')}</div>`);
  if (hasAnyFilter) groups.push(`<button class="chip ghost clear" id="clearFilters">清除筛选</button>`);
  box.innerHTML = groups.length ? groups.join('') : '';
  box.querySelectorAll<HTMLButtonElement>('.chip[data-kind]').forEach((c) => {
    c.onclick = async () => {
      const set = filters[c.dataset.kind as 'platforms' | 'models'];
      const name = c.dataset.name!;
      if (set.has(name)) set.delete(name);
      else set.add(name);
      await load(true);
    };
  });
  const clear = document.getElementById('clearFilters');
  if (clear) clear.onclick = async () => {
    filters.platforms.clear();
    filters.models.clear();
    filters.tags.clear();
    filters.favorite = false;
    filters.media = '';
    await load(true);
  };
}

/** 卡片标题：有标题用标题，否则取提示词第一行 */
function itemTitle(it: Item) {
  if (it.title) return it.title;
  return (it.prompt.split(/\r?\n/)[0] || '').replace(/^\s*(提示词|prompt)\s*[:：]\s*/i, '').trim() || `#${it.id}`;
}

// ---------- 卡片 ----------
function cardHtml(it: Item, index: number) {
  const metaParts = [escapeHtml(platformName(it.platform))];
  if (it.author) metaParts.push(escapeHtml(it.author));
  if (it.model) metaParts.push(escapeHtml(it.model));
  if (it.aspectRatio) metaParts.push(escapeHtml(it.aspectRatio));
  const meta = metaParts.join('<span class="sep">/</span>');
  const thumb = it.imageUrl ? `<img loading="lazy" src="${mediaUrl(it, 'image')}" alt="" onerror="this.remove()" />` : `<div class="thumb-blank"></div>`;
  const video = it.mediaType === 'video'
    ? `<span class="badge">${ICON.play}${formatDuration(it.duration)}</span>${it.videoUrl ? `<video preload="none" muted playsinline loop src="${mediaUrl(it, 'video')}" poster="${mediaUrl(it, 'image')}"></video>` : ''}`
    : '';
  return `
    <div class="card glass ${it.mediaType === 'video' ? 'is-video' : ''}" data-id="${it.id}" role="button" tabindex="0" aria-label="查看详情" style="--i:${Math.min(index, 24)}">
      <div class="thumb">${thumb}${video}
        <div class="quick">
          <button class="qb" data-act="copy" aria-label="复制提示词" title="复制提示词">${ICON.copy}</button>
          <button class="qb ${it.favorite ? 'on' : ''}" data-act="fav" aria-label="收藏" title="${it.favorite ? '取消收藏' : '收藏'}">${ICON.star}</button>
        </div>
      </div>
      <div class="body">
        <div class="title" title="${escapeHtml(itemTitle(it))}">${escapeHtml(itemTitle(it))}</div>
        <div class="meta">${meta}</div>
        ${it.tags.length ? `<div class="tags">${it.tags.map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
      </div>
    </div>`;
}

function skeletonHtml() {
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += `<div class="card skeleton" style="--i:${i}"><div class="thumb"></div><div class="body"><div class="sk-line w90"></div><div class="sk-line w60"></div><div class="sk-line w40"></div></div></div>`;
  }
  return out;
}

function renderItems() {
  renderNavState();
  renderSidebarTags();
  const grid = document.getElementById('grid');
  if (!grid) return;
  if (loading && !items.length) {
    grid.innerHTML = skeletonHtml();
    return;
  }
  if (!items.length) {
    const filtered = filters.q || filters.platforms.size || filters.models.size || filters.tags.size || filters.favorite || filters.media;
    grid.innerHTML = filtered
      ? `<div class="empty glass">${ICON.empty}<div class="title">没有匹配的内容</div><div class="desc">换个关键词或清除筛选试试</div></div>`
      : `<div class="empty glass">
          ${ICON.empty}
          <div class="title">还没有内容</div>
          <div class="desc">三步开始收集，或点右上角「手动添加」直接录入：</div>
          <ol class="steps">
            <li>在 Edge / Chrome 安装 <b>${APP_NAME} 提示词助手</b> 扩展（加载项目的 <code>extension/</code> 目录）</li>
            <li>扩展设置里填服务器地址和访问令牌，点「保存并测试连接」</li>
            <li>打开即梦的灵感页，鼠标移到图片或视频上，点左下角「保存提示词」</li>
          </ol>
        </div>`;
  } else {
    grid.innerHTML = items.map(cardHtml).join('');
    grid.querySelectorAll<HTMLElement>('.card').forEach((el) => {
      const open = () => openDetail(Number(el.dataset.id));
      el.onclick = (e) => {
        const target = e.target as HTMLElement;
        const act = target.closest<HTMLElement>('[data-act]');
        if (act) {
          e.stopPropagation();
          const it = items.find((x) => x.id === Number(el.dataset.id))!;
          if (act.dataset.act === 'copy') copyPrompt(it.prompt);
          else toggleFavorite(it, act);
          return;
        }
        open();
      };
      el.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open();
        }
      };
      const v = el.querySelector('video');
      if (v) {
        el.addEventListener('mouseenter', () => { v.play().catch(() => {}); el.classList.add('playing'); });
        el.addEventListener('mouseleave', () => { v.pause(); v.currentTime = 0; el.classList.remove('playing'); });
      }
    });
  }

  const count = document.getElementById('count');
  if (count) count.textContent = loading ? '加载中…' : `${total} 条`;

  const more = document.getElementById('more')!;
  if (!loading && offset + PAGE < total) {
    more.innerHTML = `<button class="btn" id="moreBtn">加载更多（${items.length} / ${total}）</button>`;
    document.getElementById('moreBtn')!.onclick = () => load(false);
  } else {
    more.innerHTML = '';
  }
}

/** 复制文本：优先 Clipboard API；http 站点（非安全上下文）不可用时退回 execCommand */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 继续尝试兼容方案 */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

async function copyAddress() {
  toast((await copyText(location.origin)) ? '已复制服务器地址' : `复制失败，地址：${location.origin}`);
}

async function copyPrompt(text: string) {
  toast((await copyText(text)) ? '已复制提示词' : '复制失败，请手动选择复制');
}

async function toggleFavorite(it: Item, btn?: HTMLElement): Promise<Item | null> {
  try {
    const updated = await api<Item>(`/api/items/${it.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ favorite: !it.favorite }),
    });
    const idx = items.findIndex((x) => x.id === it.id);
    if (idx >= 0) items[idx] = updated;
    btn?.classList.toggle('on', updated.favorite);
    if (filters.favorite && !updated.favorite) {
      items.splice(idx, 1);
      total -= 1;
    }
    renderItems();
    toast(updated.favorite ? '已收藏' : '已取消收藏');
    return updated;
  } catch (e) {
    toast((e as Error).message);
    return null;
  }
}

function setConnection(ok: boolean) {
  connectionOk = ok;
  const dot = document.getElementById('statusDot');
  if (dot) {
    dot.classList.toggle('ok', ok);
    dot.classList.toggle('bad', !ok);
  }
}

function queryParams(limit: number, offset: number) {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset), sort: filters.sort });
  if (filters.platforms.size) params.set('platforms', [...filters.platforms].join(','));
  if (filters.models.size) params.set('models', [...filters.models].join(','));
  if (filters.tags.size) params.set('tags', [...filters.tags].join(','));
  if (filters.favorite) params.set('favorite', '1');
  if (filters.media) params.set('media', filters.media);
  if (filters.q) params.set('q', filters.q);
  return params;
}

/** 随机抽一条：按当前筛选条件，在 [0, total) 随机取偏移量取 1 条 */
async function randomPick() {
  if (!total) { toast('当前筛选下没有内容'); return; }
  try {
    const k = Math.floor(Math.random() * total);
    const data = await api<{ total: number; items: Item[] }>(`/api/items?${queryParams(1, k)}`);
    const picked = data.items[0];
    if (!picked) { toast('没有抽到内容'); return; }
    if (!items.some((x) => x.id === picked.id)) items.push(picked);
    openDetail(picked.id);
  } catch (e) {
    toast((e as Error).message);
  }
}

async function load(reset: boolean, reloadMeta = false) {
  if (reset) {
    offset = 0;
    items = [];
    loading = true;
    renderItems();
  }
  try {
    const data = await api<{ total: number; items: Item[] }>(`/api/items?${queryParams(PAGE, offset)}`);
    items = reset ? data.items : items.concat(data.items);
    total = data.total;
    offset = items.length;
    setConnection(true);
    renderItems();
    if (reloadMeta || !meta.platforms.length) {
      meta = await api<Meta>('/api/meta');
      renderChips();
      renderSidebarTags();
    }
    if (aiEnabled === null) {
      try {
        const st = await api<{ enabled: boolean; model: string }>('/api/assist/status');
        aiEnabled = st.enabled;
        if (aiEnabled) {
          const tb = document.querySelector('.toolbar #count');
          if (tb && !document.getElementById('aiBtn')) {
            tb.insertAdjacentHTML('afterend', `<button class="btn accent ai-btn" id="aiBtn" title="参考库里的提示词，让 AI 帮你写一版">${ICON.spark}<span class="lbl">AI 助手</span></button>`);
            document.getElementById('aiBtn')!.onclick = () => openAssist();
          }
        }
      } catch { aiEnabled = false; }
    }
  } catch (e) {
    if ((e as Error).message !== 'unauthorized') {
      setConnection(false);
      toast((e as Error).message);
    }
  } finally {
    loading = false;
    renderItems();
  }
}

// ---------- 详情 ----------
async function openDetail(id: number) {
  const it = items.find((x) => x.id === id);
  if (!it) return;
  const metaParts = [escapeHtml(platformName(it.platform))];
  if (it.author) metaParts.push(escapeHtml(it.author));
  if (it.model) metaParts.push(escapeHtml(it.model));
  if (it.aspectRatio) metaParts.push(escapeHtml(it.aspectRatio));
  if (it.mediaType === 'video') metaParts.push(`视频 ${formatDuration(it.duration)}${it.hasAudio === null ? '' : it.hasAudio ? ' · 有声' : ' · 无声'}`);
  const metaHtml = metaParts.join('<span class="sep">/</span>');

  const media = it.mediaType === 'video' && it.videoUrl
    ? `<video controls playsinline src="${mediaUrl(it, 'video')}" poster="${mediaUrl(it, 'image')}"></video>`
    : it.imageUrl ? `<img src="${mediaUrl(it, 'image')}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'placeholder',textContent:'图片加载失败'}))" />` : '<div class="placeholder">没有媒体文件</div>';

  const showTitle = Boolean(it.title) || it.prompt.includes('\n');
  const mask = document.createElement('div');
  mask.className = 'mask';
  mask.innerHTML = `
    <div class="detail glass" role="dialog" aria-modal="true" aria-label="提示词详情">
      <div class="pic">${media}</div>
      <div class="info">
        <button class="icon-btn ghost close" id="dClose" aria-label="关闭（Esc）" title="关闭（Esc）">${ICON.close}</button>
        <div class="head">
          ${showTitle ? `<h3>${escapeHtml(itemTitle(it))}</h3>` : ''}
          <div class="sub">${metaHtml}${it.sourceUrl ? `<span class="sep">/</span><a href="${escapeHtml(it.sourceUrl)}" target="_blank" rel="noreferrer">原作品 ↗</a>` : ''}</div>
        </div>
        <div class="field">
          <div class="label-row"><label>提示词</label><span class="count-hint"><span id="dPromptCount"></span><button class="link-btn" id="dEditBtn" title="编辑提示词">编辑</button></span></div>
          <div class="prompt-text" id="dPromptText">${escapeHtml(it.prompt)}</div>
          <div id="dEditBox" hidden>
            <textarea class="prompt" id="dPromptEdit">${escapeHtml(it.prompt)}"></textarea>
            <div class="tp-actions"><button class="btn" id="dWrapVar" title="选中一段文字后点它，变成 {{变量}}">设为变量</button><button class="btn primary" id="dEditSave">保存提示词</button><button class="btn" id="dEditCancel">取消</button></div>
          </div>
        </div>
        <div class="field" id="tpField">
          <div class="label-row"><label>变量模板</label><span class="count-hint" id="tpHint"></span></div>
          <div class="field-hint" id="tpTip">把要替换的词写成 <code>{{名称}}</code>（可带默认值 <code>{{名称=默认值}}</code>），填好下面的值即可生成新提示词</div>
          <div id="tpVars"></div>
          <div class="prompt-text tp-result" id="tpResult" hidden></div>
          <div class="tp-actions" id="tpActions" hidden><button class="btn" id="tpCopy">${ICON.copy}复制结果</button><button class="btn primary" id="tpSave">另存为新条目</button><button class="btn" id="tpReset">清空变量值</button></div>
        </div>
        ${it.negativePrompt ? `<div class="field"><label for="dNeg">负向提示词</label><textarea id="dNeg">${escapeHtml(it.negativePrompt)}</textarea></div>` : ''}
        <div class="field">
          <label for="dTags">标签（逗号分隔，可从已有标签里选）</label>
          <input type="text" id="dTags" list="tagList" value="${escapeHtml(it.tags.join(', '))}" />
          <datalist id="tagList">${meta.tags.map((t) => `<option value="${escapeHtml(t.name)}"></option>`).join('')}</datalist>
        </div>
        <div class="field">
          <label for="dNote">备注</label>
          <textarea class="note" id="dNote">${escapeHtml(it.note || '')}</textarea>
        </div>
        <div class="actions">
          <button class="btn primary" id="dCopy">${ICON.copy}复制提示词</button>
          ${it.negativePrompt ? `<button class="btn" id="dCopyNeg">${ICON.copy}复制负向提示词</button>` : ''}
          <button class="btn" id="dFav">${ICON.star}${it.favorite ? '取消收藏' : '收藏'}</button>
          <button class="btn" id="dSave">保存修改</button>
          <button class="btn danger" id="dDelete">删除</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(mask);

  const countEl = mask.querySelector('#dPromptCount')!;
  countEl.textContent = `${it.prompt.length} 字`;

  // ---- 编辑提示词 / 设为变量 ----
  const editBox = mask.querySelector('#dEditBox') as HTMLElement;
  const editText = mask.querySelector('#dPromptEdit') as HTMLTextAreaElement;
  mask.querySelector('#dEditBtn')!.addEventListener('click', () => {
    editText.value = it.prompt;
    editBox.hidden = false;
    editText.focus();
  });
  mask.querySelector('#dEditCancel')!.addEventListener('click', () => { editBox.hidden = true; });
  mask.querySelector('#dWrapVar')!.addEventListener('click', () => {
    const s = editText.selectionStart, e = editText.selectionEnd;
    if (s === e) { toast('先选中要变成变量的文字'); return; }
    editText.setRangeText(`{{${editText.value.slice(s, e).trim()}}}`, s, e, 'select');
  });
  mask.querySelector('#dEditSave')!.addEventListener('click', async () => {
    const prompt = editText.value.trim();
    if (!prompt) { toast('提示词不能为空'); return; }
    try {
      const updated = await api<Item>(`/api/items/${it.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt }) });
      const idx = items.findIndex((x) => x.id === it.id);
      if (idx >= 0) items[idx] = updated;
      renderItems();
      close();
      openDetail(it.id);
      toast('提示词已更新');
    } catch (e) { toast((e as Error).message); }
  });

  // ---- 变量模板：{{名称}} / {{名称=默认值}} ----
  const varBox = mask.querySelector('#tpVars') as HTMLElement;
  const resultEl = mask.querySelector('#tpResult') as HTMLElement;
  const actionsEl = mask.querySelector('#tpActions') as HTMLElement;
  const varKey = (name: string) => `pv_var_${name}`;
  const templateSource = it.prompt;
  const varsOf = (prompt: string) => {
    const map = new Map<string, string>();
    for (const m of prompt.matchAll(/\{\{([^{}=]+?)(?:=([^{}]*?))?\}\}/g)) {
      const name = m[1].trim();
      if (name && !map.has(name)) map.set(name, (m[2] ?? '').trim());
    }
    return map;
  };
  const renderTemplate = () => {
    const source = it.prompt;
    const vars = varsOf(source);
    const has = vars.size > 0;
    (mask.querySelector('#tpTip') as HTMLElement).hidden = has;
    (mask.querySelector('#tpHint') as HTMLElement).textContent = has ? `${vars.size} 个变量` : '';
    actionsEl.hidden = resultEl.hidden = !has;
    if (!has) { varBox.innerHTML = ''; return; }
    varBox.innerHTML = [...vars].map(([name, def]) => {
      const saved = localStorage.getItem(varKey(name));
      const val = saved ?? def;
      return `<div class="var-row"><span class="var-name" title="${escapeHtml(name)}">${escapeHtml(name)}${def ? `<em>=${escapeHtml(def)}</em>` : ''}</span><input type="text" data-var="${escapeHtml(name)}" value="${escapeHtml(val)}" placeholder="${def ? '' : '填写替换值'}" /></div>`;
    }).join('');
    varBox.querySelectorAll<HTMLInputElement>('[data-var]').forEach((inp) => {
      inp.addEventListener('input', () => { localStorage.setItem(varKey(inp.dataset.var!), inp.value); updateResult(); });
    });
    updateResult();
    function updateResult() {
      let text = source;
      varBox.querySelectorAll<HTMLInputElement>('[data-var]').forEach((inp) => { text = text.split(`{{${inp.dataset.var}}}`).join(inp.value).split(`{{${inp.dataset.var}=${vars.get(inp.dataset.var!)}}}`).join(inp.value); });
      resultEl.textContent = text;
    }
  };
  renderTemplate();
  const templateResult = () => resultEl.hidden ? it.prompt : resultEl.textContent || '';
  mask.querySelector('#tpCopy')!.addEventListener('click', () => copyPrompt(templateResult()));
  mask.querySelector('#tpReset')!.addEventListener('click', () => {
    for (const name of varsOf(templateSource).keys()) localStorage.removeItem(varKey(name));
    renderTemplate();
  });
  mask.querySelector('#tpSave')!.addEventListener('click', async () => {
    const prompt = templateResult().trim();
    if (!prompt) { toast('请先填写变量值'); return; }
    if (/\{\{[^{}]+\}\}/.test(prompt)) { toast('还有变量没有填写'); return; }
    const btn = mask.querySelector('#tpSave') as HTMLButtonElement;
    btn.disabled = true;
    try {
      const fd = new FormData();
      fd.append('meta', JSON.stringify({
        platform: it.platform, externalId: `template-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        prompt, negativePrompt: it.negativePrompt, model: it.model, aspectRatio: it.aspectRatio,
        title: it.title, note: it.note, tags: it.tags, sourceUrl: it.sourceUrl,
        imageWidth: it.imageWidth, imageHeight: it.imageHeight,
      }));
      if (it.imageUrl) {
        try {
          const blob = await (await fetch(mediaUrl(it, 'image'))).blob();
          if (blob.type.startsWith('image/')) fd.append('image', blob, 'cover');
        } catch { /* 封面复制失败时仍然保存文字 */ }
      }
      await api('/api/items', { method: 'POST', body: fd });
      toast('已另存为新条目');
      meta = await api<Meta>('/api/meta');
      renderChips();
      renderSidebarTags();
      await load(true);
      close();
    } catch (e) {
      toast((e as Error).message);
      btn.disabled = false;
    }
  });

  const close = () => {
    mask.querySelector('video')?.pause();
    mask.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  mask.addEventListener('click', (e) => {
    if (e.target === mask) close();
  });
  document.addEventListener('keydown', onKey);
  mask.querySelector('#dClose')!.addEventListener('click', close);

  mask.querySelector('#dCopy')!.addEventListener('click', () => copyPrompt(it.prompt));
  mask.querySelector('#dCopyNeg')?.addEventListener('click', () => copyPrompt((mask.querySelector('#dNeg') as HTMLTextAreaElement).value));
  mask.querySelector('#dFav')!.addEventListener('click', async () => {
    const updated = await toggleFavorite(it);
    if (updated) close();
  });

  mask.querySelector('#dSave')!.addEventListener('click', async () => {
    try {
      const tags = (mask.querySelector('#dTags') as HTMLInputElement).value.split(/[,，]/).map((t) => t.trim()).filter(Boolean);
      const note = (mask.querySelector('#dNote') as HTMLTextAreaElement).value.trim();
      const updated = await api<Item>(`/api/items/${it.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tags, note }),
      });
      const idx = items.findIndex((x) => x.id === it.id);
      if (idx >= 0) items[idx] = updated;
      meta = await api<Meta>('/api/meta');
      renderChips();
      renderSidebarTags();
      renderItems();
      toast('已保存修改');
    } catch (e) {
      toast((e as Error).message);
    }
  });

  mask.querySelector('#dDelete')!.addEventListener('click', async () => {
    if (!confirm('确定删除这条记录？')) return;
    try {
      await api(`/api/items/${it.id}`, { method: 'DELETE' });
      items = items.filter((x) => x.id !== it.id);
      total -= 1;
      meta = await api<Meta>('/api/meta');
      renderChips();
      renderSidebarTags();
      renderItems();
      close();
      toast('已删除');
    } catch (e) {
      toast((e as Error).message);
    }
  });
}

// ---------- AI 助手：参考库里的提示词生成新提示词 ----------
function openAssist() {
  let media: 'image' | 'video' = filters.media || 'image';
  const pickedTags = new Set<string>(filters.tags);
  let history: { role: 'user' | 'assistant'; content: string }[] = [];
  let lastGoal = '';

  const mask = document.createElement('div');
  mask.className = 'mask';
  mask.innerHTML = `
    <div class="assist glass" role="dialog" aria-modal="true" aria-label="AI 助手">
      <button class="icon-btn ghost close" id="aClose" aria-label="关闭（Esc）" title="关闭（Esc）">${ICON.close}</button>
      <div class="head">
        <h3>AI 助手</h3>
        <div class="sub">参考你库里风格相近的提示词来写新版；只发送提示词文字，不发送图片</div>
      </div>
      <div class="field">
        <div class="label-row"><label for="aGoal">你想做什么？</label><span class="count-hint" id="aGoalHint">描述越具体越好</span></div>
        <textarea class="note" id="aGoal" placeholder="例如：菲比啾比在雨夜的温馨小木屋里烤火，窗外有怪物，吉卜力水彩风"></textarea>
      </div>
      <div class="row2">
        <div class="field">
          <label>类型</label>
          <div class="seg" id="aMedia"><button type="button" data-v="image">图片</button><button type="button" data-v="video">视频</button></div>
        </div>
        <div class="field">
          <label for="aModel">目标模型（可选）</label>
          <input type="text" id="aModel" list="assistModelList" placeholder="如 seedream5.5" />
          <datalist id="assistModelList">${meta.models.map((m) => `<option value="${escapeHtml(m.name)}"></option>`).join('')}</datalist>
        </div>
      </div>
      <div class="field">
        <label>参考标签（可选，默认带入当前筛选）</label>
        <div class="tagpick" id="aTags"></div>
      </div>
      <div class="tp-actions assist-go">
        <button class="btn primary" id="aGo">${ICON.spark}生成提示词</button>
        <span class="count-hint" id="aInfo"></span>
      </div>
      <div class="usage" id="aUsage"></div>
      <div class="err" id="aErr"></div>
      <div id="aResult" hidden>
        <div class="label-row"><label for="aPrompt">生成结果（可编辑）</label><span class="count-hint" id="aCount"></span></div>
        <textarea class="prompt" id="aPrompt"></textarea>
        <div class="field"><label for="aNeg">负向提示词</label><textarea class="note" id="aNeg"></textarea></div>
        <div class="refs" id="aRefs"></div>
        <div class="tp-actions">
          <button class="btn primary" id="aSave">保存到库</button>
          <button class="btn" id="aCopy">${ICON.copy}复制</button>
          <button class="btn" id="aAgain">换一版</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(mask);

  const goalTa = mask.querySelector('#aGoal') as HTMLTextAreaElement;
  const errEl = mask.querySelector('#aErr') as HTMLElement;
  const infoEl = mask.querySelector('#aInfo') as HTMLElement;
  const resultBox = mask.querySelector('#aResult') as HTMLElement;
  const promptTa = mask.querySelector('#aPrompt') as HTMLTextAreaElement;
  const negTa = mask.querySelector('#aNeg') as HTMLTextAreaElement;
  const goBtn = mask.querySelector('#aGo') as HTMLButtonElement;

  const renderTags = () => {
    const box = mask.querySelector('#aTags') as HTMLElement;
    box.innerHTML = meta.tags.length
      ? meta.tags.slice(0, 24).map((t) => `<button type="button" class="chip ${pickedTags.has(t.name) ? 'on' : ''}" data-tag="${escapeHtml(t.name)}">${escapeHtml(t.name)}</button>`).join('')
      : '<span class="count-hint">库里还没有标签</span>';
    box.querySelectorAll<HTMLButtonElement>('.chip[data-tag]').forEach((b) => {
      b.onclick = () => {
        const n = b.dataset.tag!;
        if (pickedTags.has(n)) pickedTags.delete(n); else pickedTags.add(n);
        renderTags();
      };
    });
  };
  renderTags();

  const renderMedia = () => mask.querySelectorAll<HTMLButtonElement>('#aMedia button').forEach((b) => b.classList.toggle('on', b.dataset.v === media));
  renderMedia();
  mask.querySelectorAll<HTMLButtonElement>('#aMedia button').forEach((b) => { b.onclick = () => { media = b.dataset.v as 'image' | 'video'; renderMedia(); }; });

  const renderUsage = (last?: { u: AssistResult['usage']; cost: string }, summary?: UsageSummary, priceIn = 0, priceOut = 0) => {
    const el = mask.querySelector('#aUsage') as HTMLElement;
    const parts: string[] = [];
    if (last) parts.push(`本次 ${fmtK(last.u.totalTokens)} tokens${last.cost ? `（${last.cost}）` : ''}`);
    if (summary && summary.calls) {
      const cost = summary.promptTokens || summary.completionTokens ? estCost(summary, priceIn, priceOut) : '';
      parts.push(`今日 ${fmtK(summary.today)} · 累计 ${fmtK(summary.total)} tokens / ${summary.calls} 次${cost ? `（${cost}）` : ''}`);
    }
    el.textContent = parts.join('　');
    el.hidden = !parts.length;
  };
  api<{ enabled: boolean; model: string; priceIn: number; priceOut: number; usage: UsageSummary }>('/api/assist/status')
    .then((st) => renderUsage(undefined, st.usage, st.priceIn, st.priceOut))
    .catch(() => {});

  const close = () => {
    mask.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
  mask.querySelector('#aClose')!.addEventListener('click', close);

  const run = async (fresh: boolean) => {
    const goal = goalTa.value.trim();
    if (!goal && !lastGoal) { toast('先描述一下你想做什么'); goalTa.focus(); return; }
    const usedGoal = goal || lastGoal;
    const previous = !fresh && !resultBox.hidden ? { prompt: promptTa.value.trim(), negativePrompt: negTa.value.trim() || null } : null;
    errEl.textContent = '';
    goBtn.disabled = true;
    goBtn.textContent = '正在翻你的提示词库并思考…';
    try {
      const res = await api<AssistResult>('/api/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          goal: usedGoal, media, tags: [...pickedTags], model: (mask.querySelector('#aModel') as HTMLInputElement).value.trim() || undefined,
          previous, history: previous ? history : [],
        }),
      });
      history = previous ? [...history, { role: 'user', content: usedGoal }, { role: 'assistant', content: res.prompt }] : [];
      lastGoal = usedGoal;
      promptTa.value = res.prompt;
      negTa.value = res.negativePrompt || '';
      resultBox.hidden = false;
      (mask.querySelector('#aCount') as HTMLElement).textContent = `${res.prompt.length} 字`;
      infoEl.textContent = `参考了库里 ${res.librarySize} 条中的 ${res.references.length} 条 · ${res.model}`;
      renderUsage({ u: res.usage, cost: estCost(res.usage, res.priceIn, res.priceOut) }, res.usageSummary, res.priceIn, res.priceOut);
      const refs = mask.querySelector('#aRefs') as HTMLElement;
      refs.innerHTML = `<span class="count-hint">参考了：</span>${res.references.map((r) => `<button type="button" class="chip ref" data-id="${r.id}" title="打开这条提示词">#${r.id} ${escapeHtml(r.title)}</button>`).join('') || '<span class="count-hint">无（库为空时按通用经验写）</span>'}`;
      refs.querySelectorAll<HTMLButtonElement>('.ref').forEach((b) => {
        b.onclick = async () => {
          const id = Number(b.dataset.id);
          let target = items.find((x) => x.id === id);
          if (!target) { try { target = await api<Item>(`/api/items/${id}`); items.push(target); } catch { toast('这条记录不存在'); return; } }
          openDetail(id);
        };
      });
      goalTa.value = '';
      goalTa.placeholder = '继续调整，例如：更偏赛璐璐、镜头再推近一点、加雨夜氛围（留空则换一版）';
      (mask.querySelector('#aGoalHint') as HTMLElement).textContent = `上一版基于：${usedGoal.slice(0, 30)}${usedGoal.length > 30 ? '…' : ''}`;
    } catch (e) {
      errEl.textContent = (e as Error).message;
    } finally {
      goBtn.disabled = false;
      goBtn.innerHTML = `${ICON.spark}生成提示词`;
    }
  };
  goBtn.onclick = () => run(resultBox.hidden || !goalTa.value.trim());
  mask.querySelector('#aAgain')!.addEventListener('click', () => run(true));
  promptTa.addEventListener('input', () => { (mask.querySelector('#aCount') as HTMLElement).textContent = `${promptTa.value.length} 字`; });
  mask.querySelector('#aCopy')!.addEventListener('click', () => copyPrompt(promptTa.value.trim()));
  mask.querySelector('#aSave')!.addEventListener('click', async () => {
    const prompt = promptTa.value.trim();
    if (!prompt) { toast('提示词为空'); return; }
    const btn = mask.querySelector('#aSave') as HTMLButtonElement;
    btn.disabled = true;
    try {
      const fd = new FormData();
      fd.append('meta', JSON.stringify({
        platform: MANUAL_PLATFORM, externalId: `ai-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        prompt, negativePrompt: negTa.value.trim() || null,
        model: (mask.querySelector('#aModel') as HTMLInputElement).value.trim() || null,
        tags: [...pickedTags], note: lastGoal ? `AI 生成：${lastGoal}` : null,
        mediaType: media,
      }));
      await api('/api/items', { method: 'POST', body: fd });
      toast('已保存到库');
      meta = await api<Meta>('/api/meta');
      renderChips();
      renderSidebarTags();
      await load(true);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      btn.disabled = false;
    }
  });
  goalTa.focus();
}

// ---------- 手动添加（封面图支持选择 / 拖拽 / 粘贴） ----------
function openEditor() {
  interface Pending { file: File; width: number; height: number; url: string }
  let pending: Pending | null = null;

  const mask = document.createElement('div');
  mask.className = 'mask';
  mask.innerHTML = `
    <div class="detail editor glass" role="dialog" aria-modal="true" aria-label="手动添加提示词">
      <div class="pic editor-pic">
        <div class="dropzone" id="dz" tabindex="0" role="button" aria-label="封面图：点击选择文件，或拖拽、粘贴图片">
          <input type="file" id="dzFile" accept="image/*" hidden />
          <div class="dz-empty" id="dzEmpty">
            ${ICON.image}
            <div>点击选择或拖拽图片到此处</div>
            <div>截图后可直接 <kbd>Ctrl</kbd> + <kbd>V</kbd> 粘贴</div>
            <div class="hint">作为这条提示词的封面图，可不填</div>
          </div>
          <img id="dzPreview" alt="" hidden />
          <button class="qb dz-remove" id="dzRemove" aria-label="移除图片" title="移除图片" hidden>${ICON.close}</button>
        </div>
      </div>
      <div class="info">
        <button class="icon-btn ghost close" id="eClose" aria-label="关闭（Esc）" title="关闭（Esc）">${ICON.close}</button>
        <div class="head">
          <h3>手动添加提示词</h3>
          <div class="sub">来源标记为「手动录入」；卡片标题默认取提示词第一行</div>
        </div>
        <div class="field">
          <div class="label-row"><label for="ePrompt">提示词</label><span class="count-hint" id="ePromptCount"></span></div>
          <textarea class="prompt" id="ePrompt" placeholder="粘贴或输入提示词…"></textarea>
          <div class="field-hint">写成 <code>{{名称}}</code> 或 <code>{{名称=默认值}}</code> 的词会作为变量，详情里可一键替换生成新提示词</div>
        </div>
        <div class="field">
          <label for="eNeg">负向提示词（可选）</label>
          <textarea class="note" id="eNeg"></textarea>
        </div>
        <div class="row2">
          <div class="field">
            <label for="eModel">模型（可选）</label>
            <input type="text" id="eModel" list="modelList" placeholder="如 图片 3.0" />
            <datalist id="modelList">${meta.models.map((m) => `<option value="${escapeHtml(m.name)}"></option>`).join('')}</datalist>
          </div>
          <div class="field">
            <label for="eRatio">画面比例（可选）</label>
            <input type="text" id="eRatio" list="ratioList" placeholder="如 3:4" />
            <datalist id="ratioList">${RATIO_OPTIONS.map((r) => `<option value="${r}"></option>`).join('')}</datalist>
          </div>
        </div>
        <div class="field">
          <label for="eTags">标签（逗号分隔，可从已有标签里选）</label>
          <input type="text" id="eTags" list="editorTagList" />
          <datalist id="editorTagList">${meta.tags.map((t) => `<option value="${escapeHtml(t.name)}"></option>`).join('')}</datalist>
        </div>
        <div class="field">
          <label for="eNote">备注（可选）</label>
          <textarea class="note" id="eNote"></textarea>
        </div>
        <div class="actions">
          <button class="btn primary" id="eSave">${ICON.check}保存</button>
          <button class="btn" id="eCancel">取消</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(mask);

  const dz = mask.querySelector('#dz') as HTMLElement;
  const fileInput = mask.querySelector('#dzFile') as HTMLInputElement;
  const empty = mask.querySelector('#dzEmpty') as HTMLElement;
  const preview = mask.querySelector('#dzPreview') as HTMLImageElement;
  const removeBtn = mask.querySelector('#dzRemove') as HTMLButtonElement;
  const promptTa = mask.querySelector('#ePrompt') as HTMLTextAreaElement;
  const countEl = mask.querySelector('#ePromptCount')!;
  const saveBtn = mask.querySelector('#eSave') as HTMLButtonElement;

  const updateCount = () => { countEl.textContent = `${promptTa.value.length} 字`; };
  promptTa.addEventListener('input', updateCount);
  updateCount();

  const clearPending = () => {
    if (pending) URL.revokeObjectURL(pending.url);
    pending = null;
  };
  const setImage = (file: File) => {
    if (!file.type.startsWith('image/')) { toast('只支持图片文件'); return; }
    if (file.size > IMAGE_MAX_BYTES) { toast('图片不能超过 30MB'); return; }
    const url = URL.createObjectURL(file);
    const probe = new Image();
    probe.onload = () => {
      clearPending();
      pending = { file, width: probe.naturalWidth, height: probe.naturalHeight, url };
      preview.src = url;
      preview.hidden = false;
      empty.hidden = true;
      removeBtn.hidden = false;
      dz.classList.add('has');
      toast(`已添加封面图 ${probe.naturalWidth} × ${probe.naturalHeight}`);
    };
    probe.onerror = () => {
      URL.revokeObjectURL(url);
      toast('图片无法读取，请换一张');
    };
    probe.src = url;
  };

  dz.onclick = () => fileInput.click();
  fileInput.onchange = () => {
    if (fileInput.files?.[0]) setImage(fileInput.files[0]);
    fileInput.value = '';
  };
  dz.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
  });
  removeBtn.onclick = (e) => {
    e.stopPropagation();
    clearPending();
    preview.removeAttribute('src');
    preview.hidden = true;
    empty.hidden = false;
    removeBtn.hidden = true;
    dz.classList.remove('has');
  };
  ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('over'); }));
  dz.addEventListener('drop', (e) => {
    const f = (e as DragEvent).dataTransfer?.files?.[0];
    if (f) setImage(f);
  });
  // 全局粘贴：剪贴板里有图片就作为封面图（文本框里粘贴文字不受影响）
  const onPaste = (e: ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    let image: File | null = null;
    let hasText = false;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.kind === 'file' && it.type.startsWith('image/') && !image) image = it.getAsFile();
      else if (it.kind === 'string' && it.type === 'text/plain') hasText = true;
    }
    if (!image) return;
    const inTextField = (e.target as HTMLElement | null)?.closest?.('textarea, input');
    if (inTextField && hasText) return;
    e.preventDefault();
    setImage(image);
  };
  document.addEventListener('paste', onPaste);

  const close = () => {
    clearPending();
    mask.remove();
    document.removeEventListener('paste', onPaste);
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);
  mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
  mask.querySelector('#eClose')!.addEventListener('click', close);
  mask.querySelector('#eCancel')!.addEventListener('click', close);

  saveBtn.addEventListener('click', async () => {
    const prompt = promptTa.value.trim();
    if (!prompt) { toast('请填写提示词'); promptTa.focus(); return; }
    const val = (id: string) => (mask.querySelector(id) as HTMLInputElement | HTMLTextAreaElement).value.trim();
    const tags = val('#eTags').split(/[,，]/).map((t) => t.trim()).filter(Boolean);
    saveBtn.disabled = true;
    saveBtn.textContent = '保存中…';
    try {
      const fd = new FormData();
      fd.append('meta', JSON.stringify({
        platform: MANUAL_PLATFORM,
        externalId: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        prompt,
        negativePrompt: val('#eNeg') || null,
        model: val('#eModel') || null,
        aspectRatio: val('#eRatio') || null,
        note: val('#eNote') || null,
        tags,
        imageWidth: pending?.width ?? null,
        imageHeight: pending?.height ?? null,
      }));
      if (pending) fd.append('image', pending.file, pending.file.name || 'cover.png');
      const hadImage = !!pending;
      await api<{ duplicated: boolean; item: Item | null }>('/api/items', { method: 'POST', body: fd });
      close();
      toast(hadImage ? '已添加（含封面图）' : '已添加');
      meta = await api<Meta>('/api/meta');
      renderChips();
      renderSidebarTags();
      await load(true);
    } catch (e) {
      toast((e as Error).message);
      saveBtn.disabled = false;
      saveBtn.innerHTML = `${ICON.check}保存`;
    }
  });

  promptTa.focus();
}

// ---------- 启动 ----------
if (!token) {
  renderGate();
} else {
  renderShell();
  load(true, true);
}
