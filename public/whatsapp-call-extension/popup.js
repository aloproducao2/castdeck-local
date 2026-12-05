const btn = document.getElementById('audio');
const status = document.getElementById('status');
btn.onclick = async () => {
  btn.disabled = true;
  status.textContent = 'Preparando captura da aba…';
  try {
    const r = await chrome.runtime.sendMessage({ type: 'capture-audio' });
    if (!r?.ok) throw new Error(r?.error || 'falha ao iniciar');
    status.textContent = 'Áudio capturado. O receptor deve mostrar “Áudio da chamada”.';
  } catch (e) {
    status.textContent = 'Erro: ' + (e?.message || e);
    btn.disabled = false;
  }
};
