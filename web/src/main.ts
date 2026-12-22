import './style.css';

interface Item {
  id: number;
  platform: string;
  externalId: string;
  prompt: string;
  negativePrompt: string | null;
  model: string | null;
  imageUrl: string | null;
  imageWidth: number | null;
  imageHeight: number | null;
  sourceUrl: string | null;
  title: string | null;
  author: string | null;
  note: string | null;
  tags: string[];
  createdAt: string;
}

// ---------- 内联 SVG 图标（线性，1.5 描边） ----------
const svg = (inner: string, size = 16) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const ICON = {
  logo: svg('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 15l5-5 4 4 3-3 6 6"/>', 20),
  search: svg('<circle cx="11" cy="11" r="7"/><path d="M16.5 16.5L21 21"/>', 15),
  refresh: svg('<path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4v7h-7"/>', 15),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>', 16),
  copy: svg('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/>', 14),
  empty: svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 15l5-5 4 4 3-3 6 6"/><path d="M8 8.5h.01"/>', 64),
};

const TOKEN_KEY = 'pv_token';
const app = document.getElementById('app')!;
let token = localStorage.getItem(TOKEN_KEY) || '';
let items: Item[] = [];
let total = 0;
let allTags: string[] = [];
let filterPlatform = localStorage.getItem('pv_platform') || '';
let filterQuery = '';
let filterTag = '';
let offset = 0;
const PAGE = 60;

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

function imageUrl(item: Item) {
  return item.imageUrl ? `${item.imageUrl}?token=${encodeURIComponent(token)}` : '';
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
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

// ---------- 列表 ----------
function renderShell() {
  app.innerHTML = `
    <div class="topbar">
      <div class="brand">${ICON.logo}<h1>Prompt Vault</h1></div>
      <div class="search">${ICON.search}<input id="q" type="search" placeholder="搜索提示词 / 备注 / 作者…" value="${escapeHtml(filterQuery)}" aria-label="搜索" /></div>
      <select id="platform" class="select" aria-label="平台筛选">
        <option value="">全部平台</option>
        <option value="jimeng" ${filterPlatform === 'jimeng' ? 'selected' : ''}>即梦</option>
      </select>
      <select id="tag" class="select" aria-label="标签筛选"></select>
      <span class="count" id="count"></span>
      <button class="icon-btn" id="reload" aria-label="刷新" title="刷新">${ICON.refresh}刷新</button>
    </div>
    <div class="grid" id="grid"></div>
    <div class="more" id="more"></div>`;

  const q = document.getElementById('q') as HTMLInputElement;
  let timer: number | undefined;
  q.addEventListener('input', () => {
    clearTimeout(timer);
    timer = window.setTimeout(async () => {
      filterQuery = q.value.trim();
      await load(true);
    }, 250);
  });

  const platform = document.getElementById('platform') as HTMLSelectElement;
  platform.addEventListener('change', async () => {
    filterPlatform = platform.value;
    localStorage.setItem('pv_platform', filterPlatform);
    await load(true);
  });

  renderTagSelect();
  document.getElementById('reload')!.onclick = () => load(true);
}

function renderTagSelect() {
  const sel = document.getElementById('tag') as HTMLSelectElement | null;
  if (!sel) return;
  sel.innerHTML = `<option value="">全部标签</option>` + allTags.map((t) => `<option value="${escapeHtml(t)}" ${filterTag === t ? 'selected' : ''}>${escapeHtml(t)}</option>`).join('');
  sel.onchange = async () => {
    filterTag = sel.value;
    await load(true);
  };
}

function platformName(p: string) {
  return p === 'jimeng' ? '即梦' : p;
}

function renderItems() {
  const grid = document.getElementById('grid');
  if (!grid) return;
  if (!items.length) {
    const hint = filterQuery || filterPlatform || filterTag ? '换个条件试试' : '到即梦页面，点图片左下角的「保存提示词」';
    grid.innerHTML = `
      <div class="empty">
        ${ICON.empty}
        <div class="title">还没有内容</div>
        <div class="desc">${escapeHtml(hint)}</div>
      </div>`;
  } else {
    grid.innerHTML = items.map(cardHtml).join('');
    grid.querySelectorAll<HTMLElement>('.card').forEach((el) => {
      const open = () => openDetail(Number(el.dataset.id));
      el.onclick = open;
      el.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open();
        }
      };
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

function cardHtml(it: Item) {
  const metaParts = [escapeHtml(platformName(it.platform))];
  if (it.author) metaParts.push(escapeHtml(it.author));
  if (it.model) metaParts.push(escapeHtml(it.model));
  const meta = metaParts.join('<span class="sep">/</span>');
  return `
    <div class="card" data-id="${it.id}" role="button" tabindex="0" aria-label="查看详情">
      <div class="thumb">${it.imageUrl ? `<img loading="lazy" src="${imageUrl(it)}" alt="" onerror="this.remove()" />` : ''}</div>
      <div class="body">
        <div class="prompt">${escapeHtml(it.prompt)}</div>
        <div class="meta">${meta}</div>
        ${it.tags.length ? `<div class="tags">${it.tags.map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
      </div>
    </div>`;
}

async function load(reset: boolean) {
  if (reset) {
    offset = 0;
    items = [];
  }
  try {
    const params = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
    if (filterPlatform) params.set('platform', filterPlatform);
    if (filterQuery) params.set('q', filterQuery);
    if (filterTag) params.set('tag', filterTag);
    const data = await api<{ total: number; items: Item[] }>(`/api/items?${params}`);
    items = reset ? data.items : items.concat(data.items);
    total = data.total;
    offset = items.length;
    if (!document.getElementById('grid')) renderShell();
    renderItems();
    if (!allTags.length) {
      const t = await api<{ tags: string[] }>('/api/tags');
      allTags = t.tags;
      renderTagSelect();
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
  const meta = metaParts.join('<span class="sep">/</span>');

  const mask = document.createElement('div');
  mask.className = 'mask';
  mask.innerHTML = `
    <div class="detail" role="dialog" aria-modal="true" aria-label="提示词详情">
      <div class="pic">${it.imageUrl ? `<img src="${imageUrl(it)}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'placeholder',textContent:'图片加载失败'}))" />` : '<div class="placeholder">没有图片</div>'}</div>
      <div class="info">
        <button class="close" id="dClose" aria-label="关闭（Esc）" title="关闭（Esc）">${ICON.close}</button>
        <div class="head">
          <h3>${it.title ? escapeHtml(it.title) : `#${it.id}`}</h3>
          <div class="sub">${meta}${it.sourceUrl ? `<span class="sep">/</span><a href="${escapeHtml(it.sourceUrl)}" target="_blank" rel="noreferrer">原作品 ↗</a>` : ''}</div>
        </div>
        <div class="field">
          <label for="dPrompt">提示词</label>
          <textarea class="prompt" id="dPrompt">${escapeHtml(it.prompt)}</textarea>
        </div>
        ${it.negativePrompt ? `<div class="field"><label for="dNeg">负向提示词</label><textarea id="dNeg">${escapeHtml(it.negativePrompt)}</textarea></div>` : ''}
        <div class="field">
          <label for="dTags">标签（逗号分隔）</label>
          <input type="text" id="dTags" value="${escapeHtml(it.tags.join(', '))}" />
        </div>
        <div class="field">
          <label for="dNote">备注</label>
          <textarea class="note" id="dNote">${escapeHtml(it.note || '')}</textarea>
        </div>
        <div class="actions">
          <button class="btn primary" id="dCopy">${ICON.copy}复制提示词</button>
          <button class="btn" id="dSave">保存修改</button>
          <button class="btn danger" id="dDelete">删除</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(mask);

  const close = () => {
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

  mask.querySelector('#dCopy')!.addEventListener('click', async () => {
    const text = (mask.querySelector('#dPrompt') as HTMLTextAreaElement).value;
    try {
      await navigator.clipboard.writeText(text);
      toast('已复制');
    } catch {
      toast('复制失败，请手动选择复制');
    }
  });

  mask.querySelector('#dSave')!.addEventListener('click', async () => {
    try {
      const prompt = (mask.querySelector('#dPrompt') as HTMLTextAreaElement).value.trim();
      const tags = (mask.querySelector('#dTags') as HTMLInputElement).value.split(/[,，]/).map((t) => t.trim()).filter(Boolean);
      const note = (mask.querySelector('#dNote') as HTMLTextAreaElement).value.trim();
      const updated = await api<Item>(`/api/items/${it.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, tags, note }),
      });
      const idx = items.findIndex((x) => x.id === it.id);
      if (idx >= 0) items[idx] = updated;
      allTags = [...new Set([...allTags, ...tags])];
      renderItems();
      renderTagSelect();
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
  load(true);
}
