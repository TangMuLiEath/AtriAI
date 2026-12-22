chrome.storage.local.get({ serverUrl: '', token: '' }, (cfg) => {
  const state = document.getElementById('state');
  const open = document.getElementById('open');
  if (!cfg.serverUrl || !cfg.token) {
    state.textContent = '尚未配置，点右上角「设置」填写服务器地址和令牌';
    open.style.display = 'none';
  } else {
    state.textContent = `服务器：${cfg.serverUrl}`;
    open.href = cfg.serverUrl;
  }
});
document.getElementById('options').addEventListener('click', () => chrome.runtime.openOptionsPage());
