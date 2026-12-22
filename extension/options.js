const $ = (id) => document.getElementById(id);
const statusEl = $('status');

chrome.storage.local.get({ serverUrl: '', token: '' }, (cfg) => {
  $('serverUrl').value = cfg.serverUrl || '';
  $('token').value = cfg.token || '';
});

$('save').addEventListener('click', async () => {
  const serverUrl = $('serverUrl').value.trim().replace(/\/$/, '');
  const token = $('token').value.trim();
  statusEl.className = '';
  statusEl.textContent = '连接中…';
  try {
    const res = await fetch(serverUrl + '/api/items?limit=1', { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 401) throw new Error('令牌不对（401）');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    await chrome.storage.local.set({ serverUrl, token });
    statusEl.className = 'ok';
    statusEl.textContent = `连接成功，库里已有 ${json.total ?? '?'} 条`;
  } catch (e) {
    statusEl.className = 'err';
    statusEl.textContent = `连接失败：${e.message}（检查地址、令牌，以及服务器安全组是否放通端口）`;
  }
});
