// 运行在页面 MAIN world：拦截 fetch / XHR 的 JSON 响应，转发给 content script 缓存。
// 页面自己的列表接口里已经带了每条作品的提示词，这样不用点进详情页就能拿到。
(function () {
  if (window.__promptVaultHookInstalled) return;
  window.__promptVaultHookInstalled = true;

  const MAX_BODY = 8 * 1024 * 1024; // 超过 8MB 的响应不转发
  const channel = 'PROMPT_VAULT_RESPONSE';

  function emit(url, text) {
    if (!text) return;
    try {
      window.postMessage({ channel, url, text }, '*');
    } catch {
      // postMessage 失败忽略
    }
  }

  function looksLikeJson(headers) {
    try {
      const ct = headers.get('content-type') || '';
      return ct.includes('json');
    } catch {
      return false;
    }
  }

  const originalFetch = window.fetch;
  window.fetch = async function (...args) {
    const res = await originalFetch.apply(this, args);
    try {
      const url = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
      if (looksLikeJson(res.headers) && res.status === 200) {
        const size = Number(res.headers.get('content-length') || '0');
        if (!size || size < MAX_BODY) {
          const clone = res.clone();
          clone.text().then((text) => emit(url, text)).catch(() => {});
        }
      }
    } catch {
      // 不影响原请求
    }
    return res;
  };

  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__pv_url = String(url || '');
    return originalOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener('load', () => {
      try {
        const ct = String(this.getResponseHeader('content-type') || '');
        if (this.status === 200 && ct.includes('json')) {
          const text = typeof this.responseText === 'string' ? this.responseText : '';
          if (text.length < MAX_BODY) emit(this.__pv_url || '', text);
        }
      } catch {
        // 忽略
      }
    });
    return originalSend.apply(this, args);
  };
})();
