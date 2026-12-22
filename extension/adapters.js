// 平台适配器：每个平台描述「卡片长什么样、ID 从哪取、提示词从接口数据里怎么找」。
// 新加平台只需在 adapters 数组里追加一项，并在 manifest 里加 matches。

/** 从接口响应里找包含某字段值的对象 */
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

/** 从对象（含嵌套 JSON 字符串字段）里提取提示词 */
function extractPrompt(obj, promptKeys, depthLimit = 4) {
  if (!obj || typeof obj !== 'object') return null;
  for (const k of promptKeys) {
    const v = obj[k];
    if (typeof v === 'string' && v.trim().length >= 2) return v.trim();
  }
  // 有些平台把生成参数存成一个 JSON 字符串字段（如 draft_content）
  for (const k of Object.keys(obj)) {
    const v = obj[k];
    if (typeof v === 'string' && v.length > 2 && (v[0] === '{' || v[0] === '[')) {
      try {
        const nested = JSON.parse(v);
        const r = extractPrompt(nested, promptKeys, depthLimit - 1);
        if (r) return r;
      } catch {
        // 不是 JSON
      }
    } else if (v && typeof v === 'object' && depthLimit > 0) {
      const r = extractPrompt(v, promptKeys, depthLimit - 1);
      if (r) return r;
    }
  }
  return null;
}

function firstString(obj, keys) {
  for (const k of keys) {
    if (typeof obj[k] === 'string' && obj[k].trim()) return obj[k].trim();
  }
  return null;
}

function pickCardImage(card) {
  const imgs = [...card.querySelectorAll('img')].filter((img) => {
    const src = img.currentSrc || img.src || '';
    return src && !src.startsWith('data:') && !(img.closest('[class*="avatar" i], [class*="Avatar"]'));
  });
  if (!imgs.length) return null;
  imgs.sort((a, b) => {
    const ar = (a.clientWidth || a.naturalWidth) * (a.clientHeight || a.naturalHeight);
    const br = (b.clientWidth || b.naturalWidth) * (b.clientHeight || b.naturalHeight);
    return br - ar;
  });
  return imgs[0].currentSrc || imgs[0].src;
}

function idFromDetailHref(href) {
  const m = href.match(/\/detail\/([A-Za-z0-9_-]{6,})/);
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
    const anchors = root.querySelectorAll('a[href*="/detail/"]');
    for (const a of anchors) {
      const href = a.getAttribute('href') || '';
      const externalId = idFromDetailHref(href);
      if (!externalId) continue;
      const img = pickCardImage(a);
      if (!img) continue;
      cards.push({
        el: a,
        externalId,
        imageUrl: img,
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
      if (prompt) {
        return {
          prompt,
          negativePrompt: firstString(obj, ['negative_prompt', 'negativePrompt']),
          model: firstString(obj, ['model_name', 'modelName', 'model_version', 'model']),
          title: firstString(obj, ['title']),
          author: firstString(obj, ['author_name', 'authorName', 'user_name', 'nickname', 'nick_name']),
        };
      }
    }
    return null;
  },
};

const adapters = [jimeng];

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { adapters, findObjectsByKeyValue, extractPrompt };
} else {
  window.__pvAdapters = adapters;
}
