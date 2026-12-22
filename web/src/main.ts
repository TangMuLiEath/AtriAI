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

function toast(msg: string) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1800);
}

// ---------- 首次进入：填令牌 ----------
function renderGate(err = '') {
  app.innerHTML = `
    <div class="gate">
      <h2>Prompt Vault</h2>
      <p style="color:#666;font-size:13px">输入服务器 .env 里的 ACCESS_TOKEN 进入提示词库。</p>
      <input id="tokenInput" type="password" placeholder="访问令牌" value="${escapeHtml(token)}" />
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
function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function renderShell() {
  app.innerHTML = `
    <div class="topbar">
      <h1>Prompt Vault</h1>
      <input id="q" type="search" placeholder="搜索提示词 / 备注 / 作者…" value="${escapeHtml(filterQuery)}" />
      <select id="platform">
        <option value="">全部平台</option>
        <option value="jimeng" ${filterPlatform === 'jimeng' ? 'selected' : ''}>即梦</option>
      </select>
      <select id="tag"></select>
      <span class="count" id="count"></span>
      <button class="btn" id="reload">刷新</button>
    </div>
    <div class="grid" id="grid"></div>
    <div id="more"></div>`;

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

function renderItems() {
  const grid = document.getElementById('grid');
  if (!grid) return;
  if (!items.length) {
    grid.innerHTML = `<div class="empty" style="column-span:all">还没有内容。到即梦页面，点图片左下角的「保存提示词」试试。</div>`;
    return;
  }
  grid.innerHTML = items
    .map(
      (it) => `
    <div class="card" data-id="${it.id}">
      ${it.imageUrl ? `<img loading="lazy" src="${imageUrl(it)}" alt="" />` : ''}
      <div class="body">
        <div class="prompt">${escapeHtml(it.prompt)}</div>
        <div class="meta">
          <span>${it.platform === 'jimeng' ? '即梦' : escapeHtml(it.platform)}${it.author ? ' · ' + escapeHtml(it.author) : ''}</span>
          <span>${it.model ? escapeHtml(it.model) : ''}</span>
        </div>
        ${it.tags.map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('')}
      </div>
    </div>`,
    )
    .join('');
  grid.querySelectorAll<HTMLElement>('.card').forEach((el) => {
    el.onclick = () => openDetail(Number(el.dataset.id));
  });

  const more = document.getElementById('more')!;
  if (offset + PAGE < total) {
    more.innerHTML = `<div style="text-align:center;padding:10px 0 40px"><button class="btn" id="moreBtn">加载更多（${items.length} / ${total}）</button></div>`;
    document.getElementById('moreBtn')!.onclick = () => load(false);
  } else {
    more.innerHTML = '';
  }
  const count = document.getElementById('count');
  if (count) count.textContent = `${total} 条`;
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
  const mask = document.createElement('div');
  mask.className = 'mask';
  mask.innerHTML = `
    <div class="detail">
      <div class="pic">${it.imageUrl ? `<img src="${imageUrl(it)}" alt="" />` : '<div class="empty">没有图片</div>'}</div>
      <div class="info">
        <div>
          <h3>${it.title ? escapeHtml(it.title) : `#${it.id}`}</h3>
          <div style="font-size:12px;color:#8a919f">
            ${it.platform === 'jimeng' ? '即梦' : escapeHtml(it.platform)}
            ${it.author ? ' · ' + escapeHtml(it.author) : ''}
            ${it.model ? ' · ' + escapeHtml(it.model) : ''}
            ${it.sourceUrl ? ` · <a href="${escapeHtml(it.sourceUrl)}" target="_blank" rel="noreferrer">原作品 ↗</a>` : ''}
          </div>
        </div>
        <div>
          <label>提示词</label>
          <textarea class="prompt" id="dPrompt">${escapeHtml(it.prompt)}</textarea>
        </div>
        ${it.negativePrompt ? `<div><label>负向提示词</label><textarea id="dNeg">${escapeHtml(it.negativePrompt)}</textarea></div>` : ''}
        <div>
          <label>标签（逗号分隔）</label>
          <input type="text" id="dTags" value="${escapeHtml(it.tags.join(', '))}" />
        </div>
        <div>
          <label>备注</label>
          <textarea class="note" id="dNote">${escapeHtml(it.note || '')}</textarea>
        </div>
        <div class="actions">
          <button class="btn primary" id="dCopy">复制提示词</button>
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
  mask.addEventListener('click', (e) => {
    if (e.target === mask) close();
  });
  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') close();
  }
  document.addEventListener('keydown', onKey);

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
