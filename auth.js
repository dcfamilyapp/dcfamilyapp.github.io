/* ══════════════════════════════════════════════════════════════
   DC Family — acesso com conta Google
   Só entram as contas autorizadas no Code.gs (GOOGLE_EMAILS_).
   A conta Google pede a chave de segurança (configurada na conta).
   Depois do login, o servidor emite uma sessão de 180 dias que fica
   guardada neste dispositivo e é enviada ao Apps Script no lugar do PIN.
   ══════════════════════════════════════════════════════════════ */
const Auth = (() => {
  const API_URL = "https://script.google.com/macros/s/AKfycbxCEdk9deh7WMmT0e66PfQ79-496AEGlfb7L9jHJEEy9XciqzXrvHyh9D5CS_KXB5bMrQ/exec";
  const GOOGLE_CLIENT_ID = "1029821431866-rjjr0ou15kv6vp8qsdd168r2f4jmdn4i.apps.googleusercontent.com";
  const TOKEN_KEY = 'dm_pin';   // mantém o nome antigo: as páginas usam getStoredPin()
  const USER_KEY  = 'dm_user';
  const EXP_KEY   = 'dm_exp';

  function decodeJwtPayload(jwt){
    let p = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    while (p.length % 4) p += '=';
    return JSON.parse(decodeURIComponent(escape(atob(p))));
  }

  function getStoredPin(){
    const exp = Number(localStorage.getItem(EXP_KEY)) || 0;
    if (!exp || Date.now() >= exp) { forget(); return null; }
    return localStorage.getItem(TOKEN_KEY);
  }
  function getStoredUser(){ return localStorage.getItem(USER_KEY); }
  function forget(){
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(EXP_KEY);
  }

  function logout(){
    const sessao = localStorage.getItem(TOKEN_KEY);
    if (sessao) fetch(API_URL + '?action=sessionLogout&pin=' + encodeURIComponent(sessao)).catch(() => {});
    forget();
    if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect();
    location.href = './index.html';
  }

  function loadGoogleScript(){
    if (window.google && google.accounts && google.accounts.id) return Promise.resolve();
    return new Promise((ok, ko) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true; s.defer = true;
      s.onload = ok;
      s.onerror = () => ko(new Error('Não consegui carregar o login da Google.'));
      document.head.appendChild(s);
    });
  }

  function lockScreenHTML(){
    return `
    <div id="dm-lock" style="position:fixed;inset:0;background:#0A0D12;z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;font-family:'DM Sans',sans-serif">
      <img src="logo.png" alt="DC Family logo" style="width:260px;height:auto;margin-bottom:26px">
      <div style="width:100%;max-width:300px;background:#0E1219;border:1px solid rgba(255,255,255,0.16);border-radius:20px;padding:26px 22px;display:flex;flex-direction:column;align-items:center;gap:14px">
        <div style="color:#C9D1DC;font-size:10.5px;text-transform:uppercase;letter-spacing:.18em;font-weight:600">Entrar</div>
        <div id="dm-gsi"></div>
      </div>
      <div id="dm-lock-error" style="color:#FF6B5E;font-size:12.5px;margin-top:14px;min-height:16px;text-align:center"></div>
    </div>`;
  }

  function showLoginScreen(onUnlock){
    document.body.insertAdjacentHTML('beforeend', lockScreenHTML());
    const box = document.getElementById('dm-lock');
    const err = document.getElementById('dm-lock-error');

    function onCredential(resp){
      // Troca o token Google (1 hora) por uma sessão do servidor (180 dias).
      fetch(API_URL + '?action=sessionLogin&pin=' + encodeURIComponent(resp.credential))
        .then(r => r.json())
        .then(d => {
          if (!d.ok) { err.textContent = d.error || 'Esta conta não tem acesso.'; return; }
          localStorage.setItem(TOKEN_KEY, d.session);
          localStorage.setItem(USER_KEY, d.user);
          localStorage.setItem(EXP_KEY, String(Date.now() + 180 * 86400000));
          box.remove();
          onUnlock(d.session);
        })
        .catch(() => { err.textContent = 'Sem ligação à rede. Tenta outra vez.'; });
    }

    loadGoogleScript().then(() => {
      google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: onCredential, auto_select: false, ux_mode: 'popup' });
      google.accounts.id.renderButton(document.getElementById('dm-gsi'), { theme: 'filled_black', size: 'large', shape: 'pill', text: 'signin_with', width: 260 });
    }).catch(e => { err.textContent = e.message; });
  }

  // Chamar isto no topo de cada página: Auth.protect(token => { ...mostra a página... })
  // Se a sessão ainda é válida, entra logo; senão mostra o login com Google.
  async function protect(onUnlock){
    const stored = getStoredPin();
    if (stored) { onUnlock(stored); return; }
    showLoginScreen(onUnlock);
  }

  return { protect, forget, logout, getStoredPin, getStoredUser, API_URL };
})();
