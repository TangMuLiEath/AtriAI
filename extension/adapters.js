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

/** 卡片是否是视频作品：有 <video>、有播放图标类名、或出现时长文本 */
function detectVideo(card) {
  if (card.querySelector('video')) return true;
  if (card.querySelector('[class*="play" i], [class*="video" i], [class*="duration" i]')) return true;
  return /\b\d{1,2}:\d{2}\b/.test(card.textContent || '');
}

function idFromDetailHref(href) {
  // 同时兼容 /detail/<id> 与 /ai-tool/work-detail/<id>?query
  const m = href.match(/\/(?:work-)?detail\/([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : null;
}

// ---------- 即梦 ----------
const jimeng = {
  id: 'jimeng',
  match(url) {
    return /^https:\/\/jimeng\.jianying\.com\//.test(url);
  },
  findCards(root) {
    const cards = [];
    for (const a of root.querySelectorAll('a[href*="/detail/"], a[href*="/work-detail/"]')) {
      const href = a.getAttribute('href') || '';
      const externalId = idFromDetailHref(href);
      if (!externalId) continue;
      const imageUrl = pickCardImage(a);
      if (!imageUrl) continue;
      cards.push({
        el: a,
        externalId,
        imageUrl,
        isVideo: detectVideo(a),
        sourceUrl: new URL(href, location.origin).toString(),
      });
    }
    return cards;
  },
  findMeta(cached, externalId) {
    const idKeys = ['draft_id', 'item_id', 'work_id', 'aigc_draft_id', 'draftId', 'id'];
    const promptKeys = ['prompt', 'text', 'description', 'prompt_text', 'input'];
    const objs = findObjectsByKeyValue(cached, idKeys, externalId);
    for (const obj of objs) {
      const prompt = extractPrompt(obj, promptKeys);
      if (!prompt) continue;
      const user = obj.user || obj.author_info || obj.author || null;
      return {
        prompt,
        negativePrompt: firstString(obj, ['negative_prompt', 'negativePrompt']),
        model: firstString(obj, ['model_name', 'modelName', 'model_version', 'model']) || (user ? firstString(user, ['model_name']) : null),
        title: firstString(obj, ['title']),
        author: firstString(obj, ['author_name', 'authorName', 'user_name', 'nickname', 'nick_name']) || (user ? firstString(user, ['nickname', 'name', 'user_name']) : null),
        videoUrl: findVideoUrl(obj),
        duration: findDuration(obj),
        aspectRatio: findAspectRatio(obj),
        hasAudio: findHasAudio(obj),
      };
    }
    return null;
  },
};

const adapters = [jimeng];

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { PLATFORMS, adapters, findObjectsByKeyValue, extractPrompt, findVideoUrl, findDuration, findAspectRatio, numberToRatio, detectVideo, idFromDetailHref };
} else {
  window.__pvAdapters = adapters;
  window.__pvPlatforms = PLATFORMS;
}
