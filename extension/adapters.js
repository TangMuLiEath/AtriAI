// 平台适配器：每个平台描述「域名、卡片长什么样、ID 从哪取、提示词/视频从接口数据里怎么找」。
// 新加平台：在 PLATFORMS 加一项（域名、标签），在 adapters 加一项，再在 manifest 的 matches 加域名。

const PLATFORMS = {
  jimeng: { id: 'jimeng', label: '即梦', hosts: ['https://jimeng.jianying.com/'] },
};

// ---------- 通用 JSON 查找 ----------
function findObjectsByKeyValue(root, keys, value, depthLimit = 8) {
  const out = [];
  const seen = new WeakSet();
  function walk(node, depth) {
    if (!node || typeof node !== 'object' || depth > depthLimit || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }
    for (const k of keys) {
      if (node[k] !== undefined && String(node[k]) === value) {
        out.push(node);
        break;
      }
    }
    for (const k of Object.keys(node)) walk(node[k], depth + 1);
  }
  walk(root, 0);
  return out;
}

/** 深度遍历（含嵌套 JSON 字符串字段），对每个对象调用 visit，返回第一个非空结果 */
function deepFind(node, visit, depthLimit = 5) {
  if (!node || typeof node !== 'object') return null;
  const r = visit(node);
  if (r !== null && r !== undefined) return r;
  for (const k of Object.keys(node)) {
    const v = node[k];
    if (typeof v === 'string' && v.length > 2 && (v[0] === '{' || v[0] === '[')) {
      try {
        const r2 = deepFind(JSON.parse(v), visit, depthLimit - 1);
        if (r2 !== null && r2 !== undefined) return r2;
      } catch {
        // 不是 JSON
      }
    } else if (v && typeof v === 'object' && depthLimit > 0) {
      const r2 = deepFind(v, visit, depthLimit - 1);
      if (r2 !== null && r2 !== undefined) return r2;
    }
  }
  return null;
}

function extractPrompt(obj, promptKeys) {
  return deepFind(obj, (o) => {
    for (const k of promptKeys) {
      const v = o[k];
      if (typeof v === 'string' && v.trim().length >= 2) return v.trim();
    }
    return null;
  });
}

function firstString(obj, keys) {
  if (!obj || typeof obj !== 'object') return null;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return null;
}

/** 在对象里找"像视频地址"的字符串：键名含 video/play，或值是 mp4/webm 链接 */
function findVideoUrl(obj) {
  return deepFind(obj, (o) => {
    for (const k of Object.keys(o)) {
      const v = o[k];
      if (typeof v !== 'string' || !/^https?:\/\//.test(v)) continue;
      const keyLooksVideo = /video|play|media_url|main_url|download_url/i.test(k);
      const valLooksVideo = /\.(mp4|webm|m3u8)(\?|$)/i.test(v) || /\/video\//i.test(v);
      if (keyLooksVideo || valLooksVideo) {
        // 排除明显是封面/图片的
        if (!/\.(jpe?g|png|webp|gif)(\?|$)/i.test(v)) return v;
      }
    }
    return null;
  });
}

function toSeconds(v) {
  // 短视频一般 ≤ 10 分钟：超过 600 的数值按毫秒处理（7500 → 7.5）
  if (typeof v === 'number' && v > 0) return v > 600 ? Math.round(v / 1000 * 100) / 100 : Math.round(v * 100) / 100;
  if (typeof v === 'string' && /^\d+(\.\d+)?$/.test(v)) return toSeconds(Number(v));
  return null;
}

function findDuration(obj) {
  const d = deepFind(obj, (o) => {
    for (const k of ['duration', 'video_duration', 'duration_seconds', 'videoDuration']) {
      const s = toSeconds(o[k]);
      if (s) return s;
    }
    return null;
  });
  return d || null;
}

function findAspectRatio(obj) {
  const ratio = deepFind(obj, (o) => {
    for (const k of ['ratio', 'aspect_ratio', 'aspectRatio', 'image_ratio']) {
      const v = o[k];
      if (typeof v === 'string' && /^\d+(\.\d+)?:\d+(\.\d+)?$/.test(v)) return v;
      if (typeof v === 'number' && v > 0.2 && v < 5) return numberToRatio(v);
    }
    const w = Number(o.video_width || o.width), h = Number(o.video_height || o.height);
    if (w > 0 && h > 0) return numberToRatio(w / h);
    return null;
  });
  return ratio || null;
}

function numberToRatio(r) {
  const common = [[9, 16], [1, 1], [3, 4], [4, 3], [16, 9], [21, 9], [2, 3], [3, 2]];
  for (const [a, b] of common) if (Math.abs(a / b - r) < 0.03) return `${a}:${b}`;
  return `${Math.round(r * 100) / 100}`;
}

function findHasAudio(obj) {
  return deepFind(obj, (o) => {
    for (const k of ['has_audio', 'hasAudio', 'with_audio', 'audio']) {
      if (typeof o[k] === 'boolean') return o[k];
    }
    return null;
  });
}

// ---------- DOM 工具 ----------
function pickCardImage(card) {
  const imgs = [...card.querySelectorAll('img')].filter((img) => {
    const src = img.currentSrc || img.src || '';
    return src && !src.startsWith('data:') && !img.closest('[class*="avatar" i]');
  });
  if (!imgs.length) {
    // 视频作品卡片可能只有 <video>，回退取 poster
    const posters = [...card.querySelectorAll('video[poster]')]
      .map((v) => v.getAttribute('poster') || '')
      .filter((src) => src && !src.startsWith('data:'));
    if (posters.length) return posters[0];
    return null;
  }
  imgs.sort((a, b) => {
    const ar = (a.clientWidth || a.naturalWidth) * (a.clientHeight || a.naturalHeight);
    const br = (b.clientWidth || b.naturalWidth) * (b.clientHeight || b.naturalHeight);
    return br - ar;
  });
  return imgs[0].currentSrc || imgs[0].src;
}

/** 卡片是否是视频作品：有 <video>、有视频/时长类名、或出现时长文本 */
function detectVideo(card) {
  if (card.querySelector('video')) return true;
  if (card.querySelector('[class*="video" i], [class*="duration" i], [class*="play-icon" i], [class*="play-btn" i]')) return true;
  return /\b\d{1,2}:\d{2}\b/.test(card.textContent || '');
}

function idFromDetailHref(href) {
  // 同时兼容 /detail/<id> 与 /ai-tool/work-detail/<id>?query
  const m = href.match(/\/(?:work-)?detail\/([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : null;
}

/** 从 CDN 图片地址里抠出资源哈希：.../tos-cn-i-xxx/<hash>~tplv-...webp → <hash> */
function coverKeyFromUrl(url) {
  if (!url) return null;
  const m = String(url).match(/tos-cn-i-[^/]+\/([^~?]+)/);
  if (m && m[1].length >= 16) return m[1];
  return null;
}

function textOf(el, selector) {
  const n = el.querySelector(selector);
  const t = n ? (n.textContent || '').replace(/\s+/g, ' ').trim() : '';
  return t || null;
}

/**
 * 深度优先找「子树里有 coverKey 字符串」的对象。
 * 传了 promptKeys：要求该对象自身能提取出提示词（作品条目本身）；
 * 不传 promptKeys：要求该对象自身带作品 ID（可能是 commonAttr 这类子对象）。
 */
function findObjectByCoverKey(root, coverKey, promptKeys, depthLimit = 9) {
  if (!coverKey) return null;
  let found = null;
  const seen = new WeakSet();
  function walk(node, depth) {
    if (!node || typeof node !== 'object' || depth > depthLimit || seen.has(node)) return false;
    seen.add(node);
    if (Array.isArray(node)) {
      let any = false;
      for (const item of node) {
        if (walk(item, depth + 1)) any = true;
      }
      return any;
    }
    let hit = false;
    for (const k of Object.keys(node)) {
      const v = node[k];
      if (typeof v === 'string' && v.length >= 16 && v.includes(coverKey)) hit = true;
    }
    let childHit = false;
    for (const k of Object.keys(node)) {
      const v = node[k];
      if (v && typeof v === 'object' && walk(v, depth + 1)) childHit = true;
    }
    const any = hit || childHit;
    if (any && !found) {
      if (promptKeys) {
        if (extractPromptSmart(node)) found = node;
      } else if (objectId(node)) {
        found = node;
      }
    }
    return any;
  }
  walk(root, 0);
  return found;
}

/** 深度优先找「子树里有标题匹配（允许截断）」的对象；promptKeys 为 null 时只要求带作品 ID */
function findObjectByTitle(root, title, promptKeys, depthLimit = 9) {
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const target = norm(title);
  if (target.length < 2) return null;
  let found = null;
  const seen = new WeakSet();
  function walk(node, depth) {
    if (!node || typeof node !== 'object' || depth > depthLimit || seen.has(node)) return false;
    seen.add(node);
    if (Array.isArray(node)) {
      let any = false;
      for (const item of node) {
        if (walk(item, depth + 1)) any = true;
      }
      return any;
    }
    let hit = false;
    for (const k of ['title', 'titleName', 'postTitle']) {
      const v = node[k];
      if (typeof v === 'string' && v.trim().length >= 2) {
        const t = norm(v);
        if (t === target || t.includes(target) || target.includes(t)) hit = true;
      }
    }
    let childHit = false;
    for (const k of Object.keys(node)) {
      const v = node[k];
      if (v && typeof v === 'object' && walk(v, depth + 1)) childHit = true;
    }
    const any = hit || childHit;
    if (any && !found) {
      if (promptKeys) {
        if (extractPromptSmart(node)) found = node;
      } else if (objectId(node)) {
        found = node;
      }
    }
    return any;
  }
  walk(root, 0);
  return found;
}

/** 从作品对象里取作品 ID（顶层 id / item_id…，或 commonAttr.id / publishedItemId） */
function objectId(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const pick = (o, keys) => {
    for (const k of keys) {
      const v = o[k];
      if ((typeof v === 'string' || typeof v === 'number') && String(v).length >= 6) return String(v);
    }
    return null;
  };
  const direct = pick(obj, ['id', 'item_id', 'publishedItemId', 'published_item_id', 'work_id', 'draft_id']);
  if (direct) return direct;
  if (obj.commonAttr && typeof obj.commonAttr === 'object') {
    return pick(obj.commonAttr, ['id', 'publishedItemId', 'effectId']);
  }
  return null;
}

/** 找封面图 URL（coverUrl / cover_url / cover 等） */
function findCoverUrl(obj) {
  return deepFind(obj, (o) => {
    for (const k of ['coverUrl', 'cover_url', 'cover', 'posterUrl', 'poster_url', 'image_url', 'imageUrl']) {
      const v = o[k];
      if (typeof v === 'string' && /^https?:\/\//.test(v)) return v;
    }
    return null;
  });
}

function deepFirstString(obj, keys) {
  return deepFind(obj, (o) => firstString(o, keys));
}

const PROMPT_KEYS = ['prompt', 'text', 'description', 'prompt_text', 'input'];

/**
 * 提取提示词：先只找 prompt / prompt_text / input 这类明确字段，找不到再退到 text / description。
 * 分两轮是为了不让 author.description（作者简介）这类字段抢在 prompt 前面。
 */
function extractPromptSmart(obj) {
  return extractPrompt(obj, ['prompt', 'prompt_text', 'input']) || extractPrompt(obj, ['text', 'description']);
}

/** 从一个作品对象（接口返回的条目 / 详情页 _ROUTER_DATA 的 workDetail.value）提取保存用的 meta */
function metaFromWorkObject(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const prompt = extractPromptSmart(obj);
  if (!prompt) return null;
  const user = obj.user || obj.author_info || obj.author || null;
  return {
    prompt,
    negativePrompt: firstString(obj, ['negative_prompt', 'negativePrompt', 'userNegativePrompt']) || deepFirstString(obj, ['negative_prompt', 'negativePrompt', 'userNegativePrompt']),
    model: firstString(obj, ['model_name', 'modelName', 'model_version', 'model']) || deepFirstString(obj, ['modelName', 'model_name', 'model_version']) || (user ? firstString(user, ['model_name']) : null),
    title: firstString(obj, ['title']) || deepFirstString(obj, ['title']),
    author: firstString(obj, ['author_name', 'authorName', 'user_name', 'nickname', 'nick_name']) || (user ? firstString(user, ['name', 'nickname', 'user_name', 'authorName']) : null),
    videoUrl: findVideoUrl(obj),
    coverUrl: findCoverUrl(obj),
    duration: findDuration(obj),
    aspectRatio: findAspectRatio(obj),
    hasAudio: findHasAudio(obj),
  };
}

// ---------- 即梦 ----------
const jimeng = {
  id: 'jimeng',
  match(url) {
    return /^https:\/\/jimeng\.jianying\.com\//.test(url);
  },
  findCards(root) {
    const cards = [];
    const seenEls = new Set();
    const push = (c) => {
      if (!c || seenEls.has(c.el)) return;
      seenEls.add(c.el);
      cards.push(c);
    };

    // 1) 旧式链接卡片：整张卡片是 <a href="/work-detail/<id>">
    for (const a of root.querySelectorAll('a[href*="/detail/"], a[href*="/work-detail/"]')) {
      const href = a.getAttribute('href') || '';
      const externalId = idFromDetailHref(href);
      if (!externalId) continue;
      const imageUrl = pickCardImage(a);
      if (!imageUrl) continue;
      push({
        el: a,
        externalId,
        coverKey: coverKeyFromUrl(imageUrl),
        imageUrl,
        isVideo: detectVideo(a),
        sourceUrl: new URL(href, location.origin).toString(),
      });
    }

    // 2) 探索页「灵感」瀑布流卡片：div.feed-item-*，封面 img.cover-*，DOM 里没有作品 ID / 链接
    for (const el of root.querySelectorAll('[class*="feed-item-"]')) {
      if (seenEls.has(el)) continue;
      const imageUrl = pickCardImage(el);
      if (!imageUrl) continue;
      const coverKey = coverKeyFromUrl(imageUrl);
      if (!coverKey) continue;
      push({
        el,
        externalId: `img:${coverKey}`,
        coverKey,
        imageUrl,
        isVideo: detectVideo(el),
        sourceUrl: location.href,
        authorName: textOf(el, '[class*="username"]'),
      });
    }

    // 3) 探索页「短片」瀑布流卡片：div.masonry-card-*（视频，封面懒加载，可能还没有 img）
    for (const el of root.querySelectorAll('[class*="masonry-card-"]')) {
      if (seenEls.has(el)) continue;
      const imageUrl = pickCardImage(el);
      const title = textOf(el, '[class*="title"]');
      const coverKey = coverKeyFromUrl(imageUrl);
      if (!coverKey && !title) continue;
      push({
        el,
        externalId: coverKey ? `vid:${coverKey}` : `title:${String(title).slice(0, 80)}`,
        coverKey,
        imageUrl,
        isVideo: true,
        sourceUrl: location.href,
        title,
        authorName: textOf(el, '[class*="author-name"]'),
      });
    }
    return cards;
  },
  findMeta(cached, card) {
    const idKeys = ['draft_id', 'item_id', 'work_id', 'aigc_draft_id', 'draftId', 'id'];
    const c = typeof card === 'string' ? { externalId: card } : (card || {});
    let objs = [];
    if (c.externalId && !/^(img|vid|title):/.test(c.externalId)) {
      objs = findObjectsByKeyValue(cached, idKeys, c.externalId);
    }
    if (!objs.length && c.coverKey) {
      const hit = findObjectByCoverKey(cached, c.coverKey, PROMPT_KEYS);
      if (hit) objs = [hit];
    }
    if (!objs.length && c.title) {
      const hit = findObjectByTitle(cached, c.title, PROMPT_KEYS);
      if (hit) objs = [hit];
    }
    for (const obj of objs) {
      const meta = metaFromWorkObject(obj);
      if (meta) return meta;
    }
    return null;
  },
  /** 直接从一个作品对象取 meta（详情页 SSR 的 workDetail.value 用） */
  metaFromObject(obj) {
    return metaFromWorkObject(obj);
  },
  /** 接口缓存里没有提示词时用：按封面哈希找作品 ID，再去请求详情页 */
  findIdByCoverKey(cached, coverKey) {
    return objectId(findObjectByCoverKey(cached, coverKey, null));
  },
  findIdByTitle(cached, title) {
    return objectId(findObjectByTitle(cached, title, null));
  },
};

const adapters = [jimeng];

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    PLATFORMS,
    adapters,
    findObjectsByKeyValue,
    findObjectByCoverKey,
    findObjectByTitle,
    objectId,
    findCoverUrl,
    coverKeyFromUrl,
    extractPrompt,
    metaFromWorkObject,
    findVideoUrl,
    findDuration,
    findAspectRatio,
    numberToRatio,
    detectVideo,
    idFromDetailHref,
  };
} else {
  window.__pvAdapters = adapters;
  window.__pvPlatforms = PLATFORMS;
}
