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

type Sort = 'newest' | 'oldest' | 'favorite';

// ---------- 内联 SVG 图标（线性，1.5 描边） ----------
const svg = (inner: string, size = 16) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const ICON = {
  logo: svg('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 15l5-5 4 4 3-3 6 6"/>', 20),
  search: svg('<circle cx="11" cy="11" r="7"/><path d="M16.5 16.5L21 21"/>', 15),
  refresh: svg('<path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4v7h-7"/>', 15),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>', 16),
  copy: svg('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/>', 14),
  star: svg('<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z"/>', 14),
  download: svg('<path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M4 20h16"/>', 15),
  play: svg('<path d="M7 5v14l11-7z"/>', 18),
  empty: svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 15l5-5 4 4 3-3 6 6"/><path d="M8 8.5h.01"/>', 64),
  chevron: svg('<path d="M6 9l6 6 6-6"/>', 12),
};

const PLATFORM_LABELS: Record<string, string> = { jimeng: '即梦' };
const platformName = (p: string) => PLATFORM_LABELS[p] || p;

const TOKEN_KEY = 'pv_token';
const app = document.getElementById('app')!;
let token = localStorage.getItem(TOKEN_KEY) || '';
let items: Item[] = [];
let total = 0;
let meta: Meta = { platforms: [], models: [], tags: [] };
let showAllTags = false;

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

// ---------- 首次进入：填令牌 ----------
function renderGate(err = '') {
  app.innerHTML = `
    <div class="gate">
      <div class="brand">${ICON.logo}<h2>Prompt Vault</h2></div>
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
      await load(true);
    } catch (e) {
      renderGate((e as Error).message);
    }
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') document.getElementById('tokenGo')!.click();
  });
  input.focus();
}

// ---------- 顶栏 + 筛选 chips ----------
function renderShell() {
  app.innerHTML = `
    <div class="topbar">
      <div class="brand">${ICON.logo}<h1>Prompt Vault</h1></div>
      <div class="search">${ICON.search}<input id="q" type="search" placeholder="搜索提示词 / 标题 / 备注 / 作者 / 标签…" value="${escapeHtml(filters.q)}" aria-label="搜索" /></div>
      <div class="segmented" id="media" role="group" aria-label="媒体类型">
        <button data-v="" class="${filters.media === '' ? 'on' : ''}">全部</button>
        <button data-v="image" class="${filters.media === 'image' ? 'on' : ''}">图片</button>
        <button data-v="video" class="${filters.media === 'video' ? 'on' : ''}">视频</button>
      </div>
      <button class="icon-btn ${filters.favorite ? 'on' : ''}" id="fav" aria-label="只看收藏" title="只看收藏" aria-pressed="${filters.favorite}">${ICON.star}<span>收藏</span></button>
      <select id="sort" class="select" aria-label="排序">
        <option value="newest" ${filters.sort === 'newest' ? 'selected' : ''}>最新保存</option>
        <option value="oldest" ${filters.sort === 'oldest' ? 'selected' : ''}>最早保存</option>
        <option value="favorite" ${filters.sort === 'favorite' ? 'selected' : ''}>收藏优先</option>
      </select>
      <span class="count" id="count"></span>
      <div class="export">
        <button class="icon-btn" id="exportBtn" aria-label="导出" aria-haspopup="menu" aria-expanded="false" title="导出">${ICON.download}<span>导出</span></button>
        <div class="menu" id="exportMenu" role="menu" hidden>
          <a role="menuitem" href="${withToken('/api/export?format=json')}" download>JSON（完整备份）</a>
          <a role="menuitem" href="${withToken('/api/export?format=csv')}" download>CSV（表格）</a>
          <a role="menuitem" href="${withToken('/api/export?format=md')}" download>Markdown（可读文档）</a>
        </div>
      </div>
      <button class="icon-btn" id="reload" aria-label="刷新" title="刷新">${ICON.refresh}<span>刷新</span></button>
    </div>
    <div class="chips" id="chips"></div>
    <div class="grid" id="grid"></div>
    <div class="more" id="more"></div>`;

  const q = document.getElementById('q') as HTMLInputElement;
  let timer: number | undefined;
  q.addEventListener('input', () => {
    clearTimeout(timer);
    timer = window.setTimeout(async () => {
      filters.q = q.value.trim();
      await load(true);
    }, 250);
  });

  document.querySelectorAll<HTMLButtonElement>('#media button').forEach((b) => {
    b.onclick = async () => {
      filters.media = b.dataset.v as '' | 'image' | 'video';
      document.querySelectorAll('#media button').forEach((x) => x.classList.toggle('on', x === b));
      await load(true);
    };
  });

  document.getElementById('fav')!.onclick = async (e) => {
    filters.favorite = !filters.favorite;
    const b = e.currentTarget as HTMLElement;
    b.classList.toggle('on', filters.favorite);
    b.setAttribute('aria-pressed', String(filters.favorite));
    await load(true);
  };

  document.getElementById('sort')!.onchange = async (e) => {
    filters.sort = (e.target as HTMLSelectElement).value as Sort;
    localStorage.setItem('pv_sort', filters.sort);
    await load(true);
  };

  const exportBtn = document.getElementById('exportBtn')!;
  const exportMenu = document.getElementById('exportMenu')!;
  exportBtn.onclick = (e) => {
    e.stopPropagation();
    const open = exportMenu.hidden;
    exportMenu.hidden = !open;
    exportBtn.setAttribute('aria-expanded', String(open));
  };
  document.addEventListener('click', () => {
    exportMenu.hidden = true;
    exportBtn.setAttribute('aria-expanded', 'false');
  });

  renderChips();
  document.getElementById('reload')!.onclick = () => load(true);
}

function chipHtml(kind: 'platforms' | 'models' | 'tags', name: string, count: number, label?: string) {
  const on = filters[kind].has(name);
  return `<button class="chip ${on ? 'on' : ''}" data-kind="${kind}" data-name="${escapeHtml(name)}" aria-pressed="${on}">${escapeHtml(label || name)}<span class="n">${count}</span></button>`;
}

function renderChips() {
  const box = document.getElementById('chips');
  if (!box) return;
  const hasAnyFilter = filters.platforms.size || filters.models.size || filters.tags.size || filters.favorite || filters.media;
  const tags = showAllTags ? meta.tags : meta.tags.slice(0, 24);
  const groups: string[] = [];
  if (meta.platforms.length) {
    groups.push(`<div class="chip-group"><span class="chip-label">平台</span>${meta.platforms.map((p) => chipHtml('platforms', p.name, p.count, platformName(p.name))).join('')}</div>`);
  }
  if (meta.models.length) {
    groups.push(`<div class="chip-group"><span class="chip-label">模型</span>${meta.models.map((m) => chipHtml('models', m.name, m.count)).join('')}</div>`);
  }
  if (meta.tags.length) {
    const more = meta.tags.length > 24 && !showAllTags ? `<button class="chip ghost" id="moreTags">更多标签 ▾</button>` : '';
    groups.push(`<div class="chip-group"><span class="chip-label">标签</span>${tags.map((t) => chipHtml('tags', t.name, t.count)).join('')}${more}</div>`);
  }
  box.innerHTML = groups.length
    ? groups.join('') + (hasAnyFilter ? `<button class="chip ghost clear" id="clearFilters">清除筛选</button>` : '')
    : '';
  box.querySelectorAll<HTMLButtonElement>('.chip[data-kind]').forEach((c) => {
    c.onclick = async () => {
      const set = filters[c.dataset.kind as 'platforms' | 'models' | 'tags'];
      const name = c.dataset.name!;
      if (set.has(name)) set.delete(name);
      else set.add(name);
      await load(true);
    };
  });
  const moreTags = document.getElementById('moreTags');
  if (moreTags) moreTags.onclick = () => { showAllTags = true; renderChips(); };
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

// ---------- 卡片 ----------
function cardHtml(it: Item) {
  const metaParts = [escapeHtml(platformName(it.platform))];
  if (it.author) metaParts.push(escapeHtml(it.author));
  if (it.model) metaParts.push(escapeHtml(it.model));
  if (it.aspectRatio) metaParts.push(escapeHtml(it.aspectRatio));
  const meta = metaParts.join('<span class="sep">/</span>');
  const ratio = it.imageWidth && it.imageHeight ? `aspect-ratio:${(it.imageWidth / it.imageHeight).toFixed(4)}` : '';
  const thumb = it.imageUrl ? `<img loading="lazy" src="${mediaUrl(it, 'image')}" alt="" style="${ratio}" onerror="this.remove()" />` : `<div class="thumb-blank" style="${ratio}"></div>`;
  const video = it.mediaType === 'video'
    ? `<span class="badge">${ICON.play}${formatDuration(it.duration)}</span>${it.videoUrl ? `<video preload="none" muted playsinline loop src="${mediaUrl(it, 'video')}" poster="${mediaUrl(it, 'image')}"></video>` : ''}`
    : '';
  return `
    <div class="card ${it.mediaType === 'video' ? 'is-video' : ''}" data-id="${it.id}" role="button" tabindex="0" aria-label="查看详情">
      <div class="thumb">${thumb}${video}
        <div class="quick">
          <button class="qb" data-act="copy" aria-label="复制提示词" title="复制提示词">${ICON.copy}</button>
          <button class="qb ${it.favorite ? 'on' : ''}" data-act="fav" aria-label="收藏" title="${it.favorite ? '取消收藏' : '收藏'}">${ICON.star}</button>
        </div>
      </div>
      <div class="body">
        <div class="prompt">${escapeHtml(it.prompt)}</div>
        <div class="meta">${meta}</div>
        ${it.tags.length ? `<div class="tags">${it.tags.map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
      </div>
    </div>`;
}

function renderItems() {
  const grid = document.getElementById('grid');
  if (!grid) return;
  if (!items.length) {
    const filtered = filters.q || filters.platforms.size || filters.models.size || filters.tags.size || filters.favorite || filters.media;
    grid.innerHTML = filtered
      ? `<div class="empty">${ICON.empty}<div class="title">没有匹配的内容</div><div class="desc">换个关键词或清除筛选试试</div></div>`
      : `<div class="empty">
          ${ICON.empty}
          <div class="title">还没有内容</div>
          <div class="desc">三步开始收集：</div>
          <ol class="steps">
            <li>在 Edge / Chrome 安装 <b>Prompt Vault</b> 扩展（加载项目的 <code>extension/</code> 目录）</li>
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
        if ((target as HTMLElement).tagName === 'VIDEO') {
          // 点视频区域：打开详情播放，不在卡片里播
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
  if (count) count.textContent = `${total} 条`;

  const more = document.getElementById('more')!;
  if (offset + PAGE < total) {
    more.innerHTML = `<button class="btn" id="moreBtn">加载更多（${items.length} / ${total}）</button>`;
    document.getElementById('moreBtn')!.onclick = () => load(false);
  } else {
    more.innerHTML = '';
  }
}

async function copyPrompt(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast('已复制提示词');
  } catch {
    toast('复制失败，请手动选择复制');
  }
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

async function load(reset: boolean, reloadMeta = false) {
  if (reset) {
    offset = 0;
    items = [];
  }
  try {
    const params = new URLSearchParams({ limit: String(PAGE), offset: String(offset), sort: filters.sort });
    if (filters.platforms.size) params.set('platforms', [...filters.platforms].join(','));
    if (filters.models.size) params.set('models', [...filters.models].join(','));
    if (filters.tags.size) params.set('tags', [...filters.tags].join(','));
    if (filters.favorite) params.set('favorite', '1');
    if (filters.media) params.set('media', filters.media);
    if (filters.q) params.set('q', filters.q);
    const data = await api<{ total: number; items: Item[] }>(`/api/items?${params}`);
    items = reset ? data.items : items.concat(data.items);
    total = data.total;
    offset = items.length;
    if (!document.getElementById('grid')) renderShell();
    renderItems();
    if (reloadMeta || !meta.platforms.length) {
      meta = await api<Meta>('/api/meta');
      renderChips();
    }
  } catch (e) {
    if ((e as Error).message !== 'unauthorized') toast((e as Error).message);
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

  const mask = document.createElement('div');
  mask.className = 'mask';
  mask.innerHTML = `
    <div class="detail" role="dialog" aria-modal="true" aria-label="提示词详情">
      <div class="pic">${media}</div>
      <div class="info">
        <button class="close" id="dClose" aria-label="关闭（Esc）" title="关闭（Esc）">${ICON.close}</button>
        <div class="head">
          <h3>${it.title ? escapeHtml(it.title) : `#${it.id}`}</h3>
          <div class="sub">${metaHtml}${it.sourceUrl ? `<span class="sep">/</span><a href="${escapeHtml(it.sourceUrl)}" target="_blank" rel="noreferrer">原作品 ↗</a>` : ''}</div>
        </div>
        <div class="field">
          <div class="label-row"><label for="dPrompt">提示词</label><span class="count-hint" id="dPromptCount"></span></div>
          <textarea class="prompt" id="dPrompt">${escapeHtml(it.prompt)}</textarea>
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

  const promptTa = mask.querySelector('#dPrompt') as HTMLTextAreaElement;
  const countEl = mask.querySelector('#dPromptCount')!;
  const updateCount = () => { countEl.textContent = `${promptTa.value.length} 字`; };
  promptTa.addEventListener('input', updateCount);
  updateCount();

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

  mask.querySelector('#dCopy')!.addEventListener('click', () => copyPrompt(promptTa.value));
  mask.querySelector('#dCopyNeg')?.addEventListener('click', () => copyPrompt((mask.querySelector('#dNeg') as HTMLTextAreaElement).value));
  mask.querySelector('#dFav')!.addEventListener('click', async () => {
    const updated = await toggleFavorite(it);
    if (updated) close();
  });

  mask.querySelector('#dSave')!.addEventListener('click', async () => {
    try {
      const prompt = promptTa.value.trim();
      const tags = (mask.querySelector('#dTags') as HTMLInputElement).value.split(/[,，]/).map((t) => t.trim()).filter(Boolean);
      const note = (mask.querySelector('#dNote') as HTMLTextAreaElement).value.trim();
      const updated = await api<Item>(`/api/items/${it.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, tags, note }),
      });
      const idx = items.findIndex((x) => x.id === it.id);
      if (idx >= 0) items[idx] = updated;
      meta = await api<Meta>('/api/meta');
      renderChips();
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
      renderItems();
      close();
      toast('已删除');
    } catch (e) {
      toast((e as Error).message);
    }
  });
}

// ---------- 启动 ----------
if (!token) {
  renderGate();
} else {
  renderShell();
  load(true, true);
}
