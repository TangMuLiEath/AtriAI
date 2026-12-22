// 运行在即梦页面的隔离 world：缓存接口响应、给卡片注入按钮、执行保存。
(function () {
  const adapters = window.__pvAdapters || [];
  const adapter = adapters.find((a) => a.match(location.href));
  if (!adapter) return;

  const CHANNEL = 'PROMPT_VAULT_RESPONSE';
  const MAX_CACHE = 150;
  const cache = new Map(); // url → parsed json
  const marked = new WeakMap(); // card el → state {status}

  // ---------- 1. 接收 MAIN world 转发过来的接口响应 ----------
  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.channel !== CHANNEL || typeof data.text !== 'string') return;
    try {
      const json = JSON.parse(data.text);
      cache.set(data.url || `#${cache.size}`, json);
      if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
      refreshPendingCards();
    } catch {
      // 非 JSON，忽略
    }
  });

  function cachedData() {
    return [...cache.values()];
  }

  // ---------- 2. 样式 ----------
  const style = document.createElement('style');
  style.textContent = `
    .pv-save-btn{position:absolute;left:8px;bottom:8px;z-index:2147483000;display:inline-flex;align-items:center;gap:4px;
      padding:4px 10px;border-radius:999px;border:1px solid rgba(255,255,255,.35);background:rgba(17,17,17,.72);
      color:#fff;font:12px/1.4 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;cursor:pointer;
      backdrop-filter:blur(6px);transition:background .15s,transform .15s;user-select:none}
    .pv-save-btn:hover{background:rgba(0,0,0,.9);transform:translateY(-1px)}
    .pv-save-btn[data-status="saving"]{opacity:.7;cursor:wait}
    .pv-save-btn[data-status="saved"],.pv-save-btn[data-status="exists"]{background:rgba(22,140,84,.9);border-color:transparent}
    .pv-save-btn[data-status="error"]{background:rgba(200,50,50,.9)}
    .pv-toast{position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647;padding:10px 16px;border-radius:8px;
      background:rgba(20,20,20,.92);color:#fff;font:13px/1.4 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;max-width:70vw}
    .pv-editor-mask{position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.45)}
    .pv-editor{position:fixed;left:50%;top:20%;transform:translateX(-50%);z-index:2147483647;width:min(560px,90vw);background:#fff;border-radius:12px;
      padding:16px;display:flex;flex-direction:column;gap:10px;color:#222;font:14px/1.5 -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;box-shadow:0 12px 40px rgba(0,0,0,.3)}
    .pv-editor textarea{min-height:160px;resize:vertical;border:1px solid #ddd;border-radius:8px;padding:10px;font:13px/1.5 inherit}
    .pv-editor-actions{display:flex;gap:8px;justify-content:flex-end}
    .pv-editor-actions button{padding:8px 14px;border-radius:8px;border:1px solid #ddd;background:#fff;cursor:pointer;font-size:13px}
    .pv-editor-actions button.primary{background:#1f6feb;border-color:#1f6feb;color:#fff}
  `;
  (document.head || document.documentElement).appendChild(style);

  // ---------- 3. 给卡片注入按钮 ----------
  function decorate() {
    if (!document.body) return;
    let cards;
    try {
      cards = adapter.findCards(document.body);
    } catch {
      return;
    }
    for (const card of cards) {
      if (marked.has(card.el)) continue;
      if (!card.el.style.position || card.el.style.position === 'static') card.el.style.position = 'relative';
      const btn = document.createElement('div');
      btn.className = 'pv-save-btn' + (card.isVideo ? ' pv-video' : '');
      btn.textContent = card.isVideo ? '▶ 保存视频提示词' : '保存提示词';
      btn.title = '保存到 Prompt Vault';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        saveCard(card, btn);
      });
      card.el.appendChild(btn);
      marked.set(card.el, { btn, card });
    }
  }

  function refreshPendingCards() {
    // 接口数据到达后，把没拿到提示词的卡片状态刷新一下（目前仅用于文案提示）
    for (const state of marked.values()) {
      if (state.btn.dataset.status === 'noprompt') state.btn.dataset.status = '';
    }
  }

  const observer = new MutationObserver(() => {
    if (decorate.pending) return;
    decorate.pending = true;
    requestAnimationFrame(() => {
      decorate.pending = false;
      decorate();
    });
  });
  function start() {
    observer.observe(document.body, { childList: true, subtree: true });
    decorate();
  }
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start);

  // ---------- 4. 保存流程 ----------
  function getConfig() {
    return new Promise((resolve) => {
      chrome.storage.local.get({ serverUrl: '', token: '' }, (cfg) => resolve(cfg));
    });
  }

  function toast(msg, ms = 2200) {
    const el = document.createElement('div');
    el.className = 'pv-toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), ms);
  }

  function setStatus(btn, status, text) {
    btn.dataset.status = status;
    if (text) btn.textContent = text;
  }

  function dataUrlToBlob(dataUrl) {
    const [head, b64] = dataUrl.split(',');
    const mime = /data:([^;]+)/.exec(head)?.[1] || 'application/octet-stream';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  async function fetchImage(imageUrl) {
    try {
      const res = await fetch(imageUrl, { credentials: 'include' });
      if (res.ok) return await res.blob();
    } catch {
      // 走 background 兜底
    }
    const reply = await chrome.runtime.sendMessage({ type: 'fetchImage', url: imageUrl });
    if (reply && reply.ok && reply.dataUrl) return dataUrlToBlob(reply.dataUrl);
    throw new Error(reply?.error || '图片下载失败');
  }

  const VIDEO_MAX_BYTES = 300 * 1024 * 1024;
  async function fetchVideo(videoUrl) {
    const res = await fetch(videoUrl, { credentials: 'include' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const len = Number(res.headers.get('content-length') || '0');
    if (len > VIDEO_MAX_BYTES) throw new Error(`视频 ${(len / 1048576).toFixed(0)}MB 超过 300MB 限制`);
    return await res.blob();
  }

  function manualPrompt(defaultText) {
    return new Promise((resolve) => {
      const mask = document.createElement('div');
      mask.className = 'pv-editor-mask';
      const box = document.createElement('div');
      box.className = 'pv-editor';
      box.innerHTML = `
        <div style="font-weight:600">没从页面接口里抓到提示词，手动填一下</div>
        <div style="color:#666;font-size:12px">通常是因为卡片数据还没加载或页面改版。可以先点进作品详情看看提示词再粘进来。</div>
        <textarea placeholder="粘贴提示词…"></textarea>
        <div class="pv-editor-actions">
          <button data-act="cancel">取消</button>
          <button data-act="ok" class="primary">保存</button>
        </div>`;
      const ta = box.querySelector('textarea');
      ta.value = defaultText || '';
      mask.addEventListener('click', () => { mask.remove(); box.remove(); resolve(null); });
      box.querySelector('[data-act="cancel"]').addEventListener('click', () => { mask.remove(); box.remove(); resolve(null); });
      box.querySelector('[data-act="ok"]').addEventListener('click', () => { mask.remove(); box.remove(); resolve(ta.value.trim()); });
      document.body.appendChild(mask);
      document.body.appendChild(box);
      ta.focus();
    });
  }

  async function saveCard(card, btn) {
    const state = marked.get(card.el) || {};
    if (state.busy) return;
    state.busy = true;
    marked.set(card.el, state);
    setStatus(btn, 'saving', '保存中…');
    try {
      const cfg = await getConfig();
      if (!cfg.serverUrl || !cfg.token) {
        setStatus(btn, 'error', '先去设置');
        toast('请先在扩展设置里填写服务器地址和访问令牌');
        chrome.runtime.openOptionsPage();
        return;
      }
      const meta = adapter.findMeta(cachedData(), card.externalId);
      let prompt = meta?.prompt || '';
      if (!prompt) {
        prompt = await manualPrompt('');
        if (!prompt) {
          setStatus(btn, '', '保存提示词');
          return;
        }
      }

      let blob = null;
      try {
        blob = await fetchImage(card.imageUrl);
      } catch (e) {
        toast(`封面下载失败（${e.message}），将只保存提示词`);
      }

      // 视频作品：从接口数据里取视频地址并下载
      const wantVideo = card.isVideo || !!meta?.videoUrl;
      let videoBlob = null;
      if (wantVideo && meta?.videoUrl) {
        setStatus(btn, 'saving', '下载视频中…');
        try {
          videoBlob = await fetchVideo(meta.videoUrl);
        } catch (e) {
          toast(`视频下载失败（${e.message}），将保存封面和提示词`, 3500);
        }
      } else if (wantVideo) {
        toast('这是视频作品，但没抓到视频地址，将保存封面和提示词', 3500);
      }

      const width = card.el.querySelector('img')?.naturalWidth || null;
      const height = card.el.querySelector('img')?.naturalHeight || null;
      const fd = new FormData();
      fd.append('meta', JSON.stringify({
        platform: adapter.id,
        externalId: card.externalId,
        prompt,
        mediaType: videoBlob ? 'video' : 'image',
        negativePrompt: meta?.negativePrompt || null,
        model: meta?.model || null,
        aspectRatio: meta?.aspectRatio || null,
        duration: meta?.duration || null,
        hasAudio: meta?.hasAudio ?? null,
        sourceUrl: card.sourceUrl,
        title: meta?.title || null,
        author: meta?.author || null,
        imageWidth: width,
        imageHeight: height,
      }));
      if (blob) fd.append('image', blob, 'cover.bin');
      if (videoBlob) {
        setStatus(btn, 'saving', '上传视频中…');
        fd.append('video', videoBlob, 'video.bin');
      }

      const res = await fetch(cfg.serverUrl.replace(/\/$/, '') + '/api/items', {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.token}` },
        body: fd,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setStatus(btn, json.duplicated ? 'exists' : 'saved', json.duplicated ? '已在库中' : '已保存 ✓');
      toast(json.duplicated ? '这条之前已经保存过了' : '已保存到 Prompt Vault');
    } catch (e) {
      setStatus(btn, 'error', '保存失败');
      toast(`保存失败：${e.message}`, 4000);
    } finally {
      const s = marked.get(card.el);
      if (s) s.busy = false;
    }
  }
})();
