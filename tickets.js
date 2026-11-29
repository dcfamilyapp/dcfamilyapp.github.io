/* ══════════════════════════════════════════════════════════════
   DC Family — painel de Tickets
   Lista (separada em Aberto/Resolvidos), abre, responde, muda
   estado e categoria — tudo a partir do site. O pedido passa
   sempre pelo Code.gs (autenticado com o PIN da app) — o token do
   GitHub nunca chega ao browser.
   ══════════════════════════════════════════════════════════════ */
const Tickets = (() => {
  let screen = 'list';      // 'list' | 'detail' | 'new'
  let cache = [];

  const fmtDate = iso => new Date(iso).toLocaleDateString('pt-PT', { day:'2-digit', month:'short', year:'numeric' });
  const fmtDateTime = iso => new Date(iso).toLocaleDateString('pt-PT', { day:'2-digit', month:'short', year:'numeric' }) +
    ' às ' + new Date(iso).toLocaleTimeString('pt-PT', { hour:'2-digit', minute:'2-digit' });
  const esc = s => (s||'').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  // Transforma "![nome](url)" e "[📎 nome](url)" em imagens/links a sério,
  // escapando tudo o resto normalmente (só usamos markdown para anexos).
  function renderRich(raw){
    const tokens = [];
    let text = (raw || '').replace(/!\[(.*?)\]\((.*?)\)/g, (m, alt, url) => {
      tokens.push(`<a href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="${esc(alt)}" style="max-width:100%;border-radius:10px;margin-top:8px;display:block"></a>`);
      return `\u0000${tokens.length-1}\u0000`;
    });
    text = text.replace(/\[📎 (.*?)\]\((.*?)\)/g, (m, name, url) => {
      tokens.push(`<a href="${url}" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:6px;margin-top:8px;padding:8px 12px;background:#181D26;border:1px solid rgba(255,255,255,0.08);border-radius:9px;color:#F4D27A;font-size:12.5px;text-decoration:none">📎 ${esc(name)}</a>`);
      return `\u0000${tokens.length-1}\u0000`;
    });
    let out = esc(text);
    out = out.replace(/\u0000(\d+)\u0000/g, (m, i) => tokens[i]);
    return out;
  }

  const STATUSES = ['Novo', 'Pendente', 'Em Progresso', 'Resolvido'];
  const STATUS_COLOR = { 'Novo':'#A78BFA', 'Pendente':'#F0A93A', 'Em Progresso':'#5B8DEF', 'Resolvido':'#34D399' };
  const CATEGORIAS_BASE = ['Casa', 'Família', 'Saúde', 'Website'];
  let CATEGORIES = CATEGORIAS_BASE.slice();
  const OPCAO_NOVA = '__nova__';
  const CAT_COLOR  = { 'Casa':'#F0A93A', 'Família':'#FF6B5E', 'Saúde':'#34D399', 'Website':'#5B8DEF' };
  const CAT_ICON   = { 'Casa':'🏠', 'Família':'👨‍👩‍👧‍👦', 'Saúde':'🩺', 'Website':'🌐' };

  let pendingFile = null; // { filename, mimeType, dataBase64 } — anexo escolhido antes de enviar

  function shellHTML(){
    return `
    <div id="dm-ticket" style="position:fixed;inset:0;background:#0A0D12;z-index:9998;display:flex;flex-direction:column;font-family:'DM Sans',sans-serif;padding-top:max(56px,calc(env(safe-area-inset-top) + 16px))">
      <div id="dm-t-header" style="padding:0 16px 12px;border-bottom:1px solid rgba(255,255,255,0.06)">
        <div style="display:flex;align-items:center;height:40px;margin-bottom:8px">
          <button id="dm-t-back" aria-label="Voltar" style="display:inline-flex;visibility:hidden;align-items:center;gap:6px;flex-shrink:0;padding:7px 12px 7px 9px;border-radius:12px;border:1px solid rgba(255,255,255,0.12);background:linear-gradient(135deg,rgba(255,255,255,0.07),rgba(255,255,255,0.01)),#0E1219;color:#C9D1DC;font-size:13px;font-weight:600;font-family:inherit;cursor:pointer;justify-self:start;box-shadow:inset 0 1px 0 rgba(255,255,255,0.06)"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>Voltar</button>
        </div>
        <div style="display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:8px">
          <span></span>
          <div id="dm-t-title" style="display:flex;align-items:center;justify-content:center;gap:12px;font-size:26px;font-weight:700;color:#A78BFA;letter-spacing:-.01em;line-height:1.1;min-width:0"></div>
          <button id="dm-t-close" aria-label="Início" title="Início" style="justify-self:end;width:38px;height:38px;border-radius:12px;display:inline-flex;align-items:center;justify-content:center;background:linear-gradient(135deg,rgba(255,255,255,0.07),rgba(255,255,255,0.01)),#0E1219;border:1px solid rgba(255,255,255,0.12);color:#C9D1DC;cursor:pointer;box-shadow:inset 0 1px 0 rgba(255,255,255,0.06)"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/></svg></button>
        </div>
      </div>
      <div id="dm-t-body" style="flex:1;overflow-y:auto;padding:16px 16px 96px;-webkit-overflow-scrolling:touch"></div>
      <button id="dm-t-new" aria-label="Novo ticket" style="display:none;position:absolute;right:18px;bottom:calc(22px + env(safe-area-inset-bottom));width:54px;height:54px;border-radius:18px;align-items:center;justify-content:center;border:1px solid rgba(167,139,250,0.45);background:radial-gradient(120% 120% at 100% 0%,rgba(167,139,250,0.25),transparent 60%),linear-gradient(135deg,rgba(255,255,255,0.07),rgba(255,255,255,0.01)),#0E1219;color:#C4B5FD;font-size:30px;font-weight:300;line-height:1;cursor:pointer;font-family:inherit;box-shadow:inset 0 1px 0 rgba(255,255,255,0.06),0 10px 24px -10px #000,0 0 18px -6px rgba(167,139,250,0.6);z-index:5">+</button>
    </div>`;
  }

  function open(){
    if (document.getElementById('dm-ticket')) return;
    document.body.insertAdjacentHTML('beforeend', shellHTML());
    document.getElementById('dm-t-close').onclick = () => { screen === 'list' ? close() : renderList(); };
    document.getElementById('dm-t-new').onclick = () => renderNew();
    document.getElementById('dm-t-back').onclick = () => renderList();
    renderList();
  }

  // Abre o painel já diretamente num ticket (usado quando se chega por
  // uma notificação, via ?ticket=N no URL).
  function openTicket(number){
    if (document.getElementById('dm-ticket')) { renderDetail(number); return; }
    document.body.insertAdjacentHTML('beforeend', shellHTML());
    document.getElementById('dm-t-close').onclick = () => { screen === 'list' ? close() : renderList(); };
    document.getElementById('dm-t-new').onclick = () => renderNew();
    document.getElementById('dm-t-back').onclick = () => renderList();
    renderDetail(number);
  }

  function close(){ const el = document.getElementById('dm-ticket'); if (el) el.remove(); refreshBadge(); }

  // Mostra quantos tickets estão "Novo" num pequeno selo sobre o botão
  // "🎫 Tickets" da página principal (id="dm-t-badge", se existir na página).
  async function refreshBadge(){
    const badge = document.getElementById('dm-t-badge');
    try {
      const d = await api('listTickets', {});
      if (!d.ok) return;
      const n = d.tickets.filter(t => t.status === 'Novo').length;

      if (badge) {
        if (n > 0) { badge.textContent = n > 9 ? '9+' : String(n); badge.style.display = 'flex'; }
        else { badge.style.display = 'none'; }
      }

      // Selo no ícone do ecrã principal (só funciona com a app instalada/standalone).
      if ('setAppBadge' in navigator) {
        if (n > 0) navigator.setAppBadge(n).catch(()=>{});
        else navigator.clearAppBadge().catch(()=>{});
      }
    } catch (e) { /* sem rede, sem selo — não é crítico */ }
  }

  const TICKET_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9a2 2 0 0 0 0 6v4h18v-4a2 2 0 0 0 0-6V5H3z"/><path d="M14 5v14" stroke-dasharray="2 2"/></svg>';
  function setChrome({ title, back, showNew, semCabecalho }){
    document.getElementById('dm-t-header').style.display = semCabecalho ? 'none' : 'block';
    document.getElementById('dm-t-title').innerHTML = `<span style="width:40px;height:40px;border-radius:13px;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;color:#A78BFA;border:1px solid rgba(167,139,250,0.4);background:radial-gradient(120% 120% at 100% 0%,rgba(167,139,250,0.22),transparent 60%),#0E1219;box-shadow:0 0 18px -6px rgba(167,139,250,0.7)">${TICKET_ICON}</span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(title)}</span>`;
    document.getElementById('dm-t-back').style.visibility = back ? 'visible' : 'hidden';
    document.getElementById('dm-t-new').style.display = showNew ? 'inline-flex' : 'none';
  }

  async function api(action, params, method){
    const pin = Auth.getStoredPin() || '';
    const url = Auth.API_URL + '?' + new URLSearchParams(Object.assign({ action, pin }, params||{})).toString();
    const r = await fetch(url, { method: method || 'GET' });
    return r.json();
  }

  // Anexos vão no corpo do pedido (podem ser maiores do que um URL aguenta).
  async function apiUpload(number, filename, mimeType, dataBase64){
    const pin = Auth.getStoredPin() || '';
    const url = Auth.API_URL + '?action=uploadAttachment';
    const r = await fetch(url, { method:'POST', body: JSON.stringify({ pin, number, filename, mimeType, dataBase64 }) });
    return r.json();
  }

  function readFileAsBase64(file){
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function pill(label, color){
    return `<span style="display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:20px;font-size:10.5px;font-weight:600;background:${color}22;color:${color};border:1px solid ${color}44">${label}</span>`;
  }
  function statusPill(s){
    const c = STATUS_COLOR[s] || '#5C6576';
    return pill(s, c);
  }
  function catPill(cat){
    if (!cat) return '';
    const c = CAT_COLOR[cat] || '#8B95A5';
    const icon = CAT_ICON[cat] || '';
    return pill((icon?icon+' ':'')+cat, c);
  }

  function tableHeaderHTML(){
    return `<div style="display:flex;align-items:center;gap:0;padding:6px 4px;border-bottom:1px solid rgba(255,255,255,0.1);font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#5C6576">
      <div style="width:38px;flex-shrink:0">#</div>
      <div style="width:26px;flex-shrink:0">Cat</div>
      <div style="flex:1;min-width:0;padding-right:8px">Assunto</div>
      <div style="width:82px;flex-shrink:0;text-align:right">Estado</div>
    </div>`;
  }

  function rowHTML(t){
    const cor = STATUS_COLOR[t.status] || '#5C6576';
    const catCor = CAT_COLOR[t.category] || '#8B95A5';
    const data = new Date(t.createdAt).toLocaleDateString('pt-PT', { day:'2-digit', month:'short' });
    return `
      <div class="dm-t-row" data-n="${t.number}" style="position:relative;overflow:hidden;cursor:pointer;margin-bottom:10px;padding:14px 14px 13px 16px;border-radius:16px;border:1px solid rgba(255,255,255,0.08);background:radial-gradient(120% 90% at 100% 0%,${cor}14,transparent 60%),linear-gradient(135deg,rgba(255,255,255,0.05),rgba(255,255,255,0.01)),#0E1219;box-shadow:inset 0 1px 0 rgba(255,255,255,0.05),0 12px 28px -18px #000">
        <div style="position:absolute;left:0;top:14px;bottom:14px;width:3px;border-radius:0 3px 3px 0;background:${cor};box-shadow:0 0 10px ${cor}"></div>
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:9px">
          <div style="width:30px;height:30px;border-radius:10px;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:14px;background:${catCor}1f;border:1px solid ${catCor}55">${t.category ? (CAT_ICON[t.category]||'📁') : '📁'}</div>
          <span style="font-family:'DM Mono',monospace;font-size:11.5px;color:#8DB4FF">#${t.number}</span>
          <span style="margin-left:auto;font-size:11px;color:#5C6576">${data}</span>
        </div>
        <div style="font-size:15px;font-weight:600;color:#F2F4F7;line-height:1.3;margin-bottom:6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(t.title)}</div>
        <div style="display:flex;align-items:center;gap:8px;font-size:12px;color:#8B95A5">
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(t.author||'—')}</span>
          <span style="margin-left:auto;display:inline-flex;align-items:center;gap:6px;font-weight:600;color:${cor};flex-shrink:0"><span style="width:7px;height:7px;border-radius:50%;background:${cor};box-shadow:0 0 8px ${cor}"></span>${esc(t.status)}</span>
        </div>
        ${t.comments ? `<div style="margin-top:8px;font-size:11px;color:#5C6576">💬 ${t.comments}</div>` : ''}
      </div>`;
  }

  // ── Lista, separada em Em Aberto / Resolvidos ──
  async function renderList(){
    screen = 'list';
    setChrome({ title:'Tickets', back:false, showNew:true, semCabecalho:false });
    const body = document.getElementById('dm-t-body');
    body.innerHTML = `<div style="text-align:center;color:#8B95A5;font-size:13px;padding:30px 0">A carregar…</div>`;

    const d = await api('listTickets', {});
    if (!d.ok) { body.innerHTML = `<div style="color:#FF6B5E;font-size:13px;text-align:center;padding:20px 0">Erro: ${esc(d.error||'desconhecido')}</div>`; return; }
    cache = d.tickets;

    if (!cache.length) {
      body.innerHTML = `<div style="text-align:center;color:#8B95A5;font-size:13px;padding:40px 20px">Sem tickets ainda.<br>Toca em "+ Novo" para criar o primeiro.</div>`;
      return;
    }

    const abertos    = cache.filter(t => t.status !== 'Resolvido' && !t.archived);
    const resolvidos = cache.filter(t => t.status === 'Resolvido' && !t.archived);
    const arquivados = cache.filter(t => t.archived);

    const tableWrap = (rowsHTML) => rowsHTML;

    const chipEstado = (s, n) => {
      const c = STATUS_COLOR[s] || '#5C6576';
      return `<div style="flex:1;min-width:0;padding:10px 10px 9px;border-radius:14px;border:1px solid ${c}40;background:radial-gradient(120% 120% at 100% 0%,${c}1f,transparent 60%),#0E1219">
        <div style="font-size:9.5px;letter-spacing:.14em;text-transform:uppercase;color:#8B95A5;font-weight:600">${s}</div>
        <div style="font-family:'DM Mono',monospace;font-size:20px;font-weight:500;color:${c};margin-top:4px;text-shadow:0 0 14px ${c}66">${n}</div>
      </div>`;
    };
    const resumoHTML = `<div style="display:flex;gap:8px;margin-bottom:16px">
      ${chipEstado('Novo', cache.filter(t => t.status === 'Novo' && !t.archived).length)}
      ${chipEstado('Pendente', cache.filter(t => t.status === 'Pendente' && !t.archived).length)}
      ${chipEstado('Em Progresso', cache.filter(t => t.status === 'Em Progresso' && !t.archived).length)}
    </div>`;

    const secao = (titulo, n) => `<div style="display:flex;align-items:center;gap:8px;font-size:10.5px;font-weight:600;text-transform:uppercase;letter-spacing:.16em;color:#8B95A5;margin:4px 2px 10px">${titulo}${n ? ` <span style="font-family:'DM Mono',monospace;color:#8DB4FF">${n}</span>` : ''}</div>`;

    body.innerHTML = `
      ${secao('Em aberto', abertos.length)}
      ${abertos.length ? tableWrap(abertos.map(rowHTML).join('')) : '<div style="color:#5C6576;font-size:12.5px;padding:10px 0 18px">Nada em aberto.</div>'}

      <button id="dm-t-resolved-toggle" style="width:100%;display:flex;align-items:center;justify-content:space-between;
        background:none;border:none;padding:14px 4px;margin-top:8px;border-top:1px solid rgba(255,255,255,0.06);cursor:pointer;font-family:inherit">
        <span style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.05em;color:#8B95A5">Resolvidos${resolvidos.length?' ('+resolvidos.length+')':''}</span>
        <span id="dm-t-resolved-arrow" style="color:#5C6576;font-size:11px;transition:transform .2s">▼</span>
      </button>
      <div id="dm-t-resolved-list" style="display:none">
        ${resolvidos.length ? tableWrap(resolvidos.map(rowHTML).join('')) : '<div style="color:#5C6576;font-size:12.5px;padding:10px 0">Ainda nenhum.</div>'}
      </div>

      <button id="dm-t-archived-toggle" style="width:100%;display:flex;align-items:center;justify-content:space-between;
        background:none;border:none;padding:14px 4px;margin-top:4px;border-top:1px solid rgba(255,255,255,0.06);cursor:pointer;font-family:inherit">
        <span style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.05em;color:#8B95A5">Arquivados${arquivados.length?' ('+arquivados.length+')':''}</span>
        <span id="dm-t-archived-arrow" style="color:#5C6576;font-size:11px;transition:transform .2s">▼</span>
      </button>
      <div id="dm-t-archived-list" style="display:none">
        ${arquivados.length ? tableWrap(arquivados.map(rowHTML).join('')) : '<div style="color:#5C6576;font-size:12.5px;padding:10px 0">Ainda nenhum. Tickets resolvidos há mais de 30 dias aparecem aqui automaticamente.</div>'}
      </div>
    `;

    document.getElementById('dm-t-resolved-toggle').onclick = () => {
      const list  = document.getElementById('dm-t-resolved-list');
      const arrow = document.getElementById('dm-t-resolved-arrow');
      const open  = list.style.display === 'block';
      list.style.display = open ? 'none' : 'block';
      arrow.style.transform = open ? 'rotate(0deg)' : 'rotate(180deg)';
    };
    document.getElementById('dm-t-archived-toggle').onclick = () => {
      const list  = document.getElementById('dm-t-archived-list');
      const arrow = document.getElementById('dm-t-archived-arrow');
      const open  = list.style.display === 'block';
      list.style.display = open ? 'none' : 'block';
      arrow.style.transform = open ? 'rotate(0deg)' : 'rotate(180deg)';
    };

    body.querySelectorAll('.dm-t-row').forEach(row => {
      row.onclick = () => renderDetail(parseInt(row.dataset.n, 10));
    });
  }

  // ── Detalhe ──
  // Carrega as categorias criadas pela app (além das base)
  async function carregarCategorias(){
    try {
      const d = await api('ticketCategorias', {});
      if (d.ok && d.categorias) {
        CATEGORIES = CATEGORIAS_BASE.concat(d.categorias.map(c => c.nome).filter(n => CATEGORIAS_BASE.indexOf(n) === -1));
        d.categorias.forEach(c => { CAT_ICON[c.nome] = c.icone || '🏷️'; });
      }
    } catch (e) { /* sem categorias extra: fica só as base */ }
  }
  function opcoesCategoria(atual){
    return CATEGORIES.map(c => `<option value="${esc(c)}" ${atual===c?'selected':''}>${(CAT_ICON[c]||'')+' '+c}</option>`).join('')
      + `<option value="${OPCAO_NOVA}">＋ Nova categoria…</option>`;
  }
  async function criarCategoria(){
    const nome = prompt('Nome da nova categoria:');
    if (nome === null || !nome.trim()) return null;
    const icone = prompt('Ícone (emoji, opcional):', '🏷️');
    const res = await api('criarCategoria', { nome: nome.trim(), icone: (icone || '').trim() || '🏷️' }, 'POST');
    if (!res.ok) { alert('Erro: ' + (res.error || 'desconhecido')); return null; }
    await carregarCategorias();
    return nome.trim();
  }

  async function renderDetail(number){
    screen = 'detail';
    setChrome({ title:'Ticket', back:true, showNew:false, semCabecalho:true });
    const body = document.getElementById('dm-t-body');
    body.innerHTML = `<div style="text-align:center;color:#8B95A5;font-size:13px;padding:30px 0">A carregar…</div>`;

    const d = await api('getTicket', { number });
    if (!d.ok) { body.innerHTML = `<div style="color:#FF6B5E;font-size:13px;text-align:center;padding:20px 0">Erro: ${esc(d.error||'desconhecido')}</div>`; return; }
    const t = d.ticket;
    await carregarCategorias();

    const commentsHTML = t.comments.map(c => {
      const m = c.body.match(/^\*\*(.+?):\*\*\n\n([\s\S]*)$/);
      const who = m ? m[1] : c.author;
      const text = m ? m[2] : c.body;
      return `
      <div style="background:#12161D;border:1px solid rgba(255,255,255,0.06);border-radius:12px;padding:12px 14px;margin-bottom:8px">
        <div style="font-size:11.5px;color:#8B95A5;font-weight:600;margin-bottom:5px">${esc(who)} <span style="color:#5C6576;font-weight:400">· ${fmtDateTime(c.createdAt)}</span></div>
        <div style="font-size:13.5px;color:#F2F4F7;white-space:pre-wrap;line-height:1.45">${renderRich(text)}</div>
      </div>`;
    }).join('');

    const corpoMatch = t.body.match(/^([\s\S]*?)\n*_Criado por (.+?) a partir da app DC Family\._\s*$/);
    const corpo = corpoMatch ? corpoMatch[1].trim() : t.body;
    const criador = corpoMatch ? corpoMatch[2] : null;
    const criadoLinha = 'Criado ' + (criador ? 'por ' + esc(criador) + ' ' : '') + '· ' + fmtDateTime(t.createdAt);
    const corEstado = STATUS_COLOR[t.status] || '#5C6576';
    const lblStyle = 'font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:#8B95A5;margin:0 0 6px 2px;font-weight:600';
    const selStyle = (cor) => `width:100%;padding:11px 12px;border-radius:12px;border:1px solid ${cor}66;background:linear-gradient(135deg,rgba(255,255,255,0.05),rgba(255,255,255,0.01)),#0E1219;color:${cor};font-size:14px;font-weight:600;font-family:inherit;color-scheme:dark;box-shadow:inset 0 1px 0 rgba(255,255,255,0.05),0 0 14px -8px ${cor}`;

    body.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px"><button id="dm-t-voltar-in" style="display:inline-flex;align-items:center;gap:6px;padding:6px 11px 6px 8px;border-radius:11px;border:1px solid rgba(255,255,255,0.12);background:linear-gradient(135deg,rgba(255,255,255,0.07),rgba(255,255,255,0.01)),#0E1219;color:#C9D1DC;font-size:12.5px;font-weight:600;font-family:inherit;cursor:pointer"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>Voltar</button><button id="dm-t-fechar-in" aria-label="Fechar" style="background:none;border:none;color:#8B95A5;font-size:24px;cursor:pointer;line-height:1;padding:0 2px">×</button></div>
      <div style="position:relative;overflow:hidden;border:1px solid rgba(255,255,255,0.09);border-radius:18px;padding:18px 16px 14px;margin-bottom:12px;background:radial-gradient(120% 90% at 100% 0%,rgba(91,141,239,0.14),transparent 60%),linear-gradient(135deg,rgba(255,255,255,0.05),rgba(255,255,255,0.01)),#0E1219;box-shadow:inset 0 1px 0 rgba(255,255,255,0.05),0 18px 36px -22px #000">
        <div style="position:absolute;left:0;right:0;top:0;height:2px;background:${corEstado};box-shadow:0 0 12px ${corEstado}"></div>
        <div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap">
          <span style="font-family:'DM Mono',monospace;font-size:13px;color:#8DB4FF;letter-spacing:.04em;flex-shrink:0">#${number}</span>
          <span style="font-size:19px;font-weight:700;color:#F2F4F7;line-height:1.25;letter-spacing:-.01em">${esc(t.title)}</span>
        </div>
        <div style="font-size:11.5px;color:#5C6576;margin-top:8px">${criadoLinha}</div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px">
        <div>
          <div style="${lblStyle}">Estado</div>
          <select id="dm-t-status" style="${selStyle(corEstado)}">
            ${STATUSES.map(s => `<option value="${esc(s)}" ${t.status===s?'selected':''}>${esc(s)}</option>`).join('')}
          </select>
        </div>
        <div>
          <div style="${lblStyle}">Tipo</div>
          <select id="dm-t-category" style="${selStyle('#8B95A5')}">
            <option value="">Sem tipo</option>
            ${opcoesCategoria(t.category)}
          </select>
        </div>
      </div>

      ${(t.status===STATUSES[1]||t.status===STATUSES[2]) ? `
      <div style="position:relative;overflow:hidden;border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:12px 12px 12px;margin-bottom:14px;background:linear-gradient(135deg,rgba(255,255,255,0.04),rgba(255,255,255,0.01)),#0E1219">
        <div style="${lblStyle};margin-bottom:8px">🔔 Lembrete</div>
        <div style="display:flex;align-items:center;gap:6px">
          <select id="dm-t-lem-dias" style="flex:1;min-width:0;padding:10px 8px;border-radius:10px;border:1px solid rgba(255,255,255,0.08);background:#181D26;color:#F2F4F7;font-size:13px;font-family:inherit;color-scheme:dark">
            <option value="0" ${!t.lembrete?'selected':''}>Desligado</option>
            <option value="1" ${t.lembrete&&t.lembrete.dias===1?'selected':''}>Todos os dias</option>
            <option value="3" ${t.lembrete&&t.lembrete.dias===3?'selected':''}>A cada 3 dias</option>
            <option value="7" ${t.lembrete&&t.lembrete.dias===7?'selected':''}>Semanal</option>
          </select>
          <input id="dm-t-lem-hora" type="time" value="${t.lembrete ? String(t.lembrete.hora).padStart(2,'0')+':00' : '09:00'}" style="width:110px;padding:10px 8px;border-radius:10px;border:1px solid rgba(255,255,255,0.08);background:#181D26;color:#F2F4F7;font-size:13px;font-family:inherit;color-scheme:dark">
          <button id="dm-t-lem-ok" title="Guardar lembrete" aria-label="Guardar lembrete" style="width:40px;height:38px;flex-shrink:0;border:none;border-radius:10px;background:linear-gradient(135deg,#8DB4FF,#5B8DEF);color:#0A0D12;font-size:16px;font-weight:700;cursor:pointer;box-shadow:0 0 14px -4px rgba(91,141,239,0.7)">✓</button>
        </div>
      </div>` : ''}

      ${corpo ? `<div style="border:1px solid rgba(255,255,255,0.06);border-radius:14px;padding:14px 14px;margin-bottom:18px;background:#0E1219;font-size:13.5px;color:#B8C0CC;white-space:pre-wrap;line-height:1.55">${renderRich(corpo)}</div>` : ''}
      ${commentsHTML}
      <div style="margin-top:16px">
        <textarea id="dm-t-reply" placeholder="Escrever uma resposta…" rows="3" style="width:100%;padding:11px;border-radius:9px;border:1px solid rgba(255,255,255,0.08);background:#181D26;color:#F2F4F7;font-size:14px;font-family:inherit;resize:vertical;box-sizing:border-box;margin-bottom:8px"></textarea>
        <div id="dm-t-attach-preview" style="display:none;align-items:center;gap:8px;margin-bottom:8px;padding:8px 10px;background:#181D26;border:1px solid rgba(255,255,255,0.08);border-radius:9px">
          <span style="font-size:12.5px;color:#8B95A5;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" id="dm-t-attach-name"></span>
          <button id="dm-t-attach-remove" style="background:none;border:none;color:#5C6576;font-size:16px;cursor:pointer;line-height:1">×</button>
        </div>
        <div style="display:flex;gap:8px">
          <input type="file" id="dm-t-file" accept="image/*,.pdf,.doc,.docx,.txt" style="display:none">
          <button id="dm-t-attach-btn" title="Anexar ficheiro" style="width:44px;flex-shrink:0;padding:12px 0;border:1px solid rgba(255,255,255,0.08);border-radius:9px;background:#181D26;color:#8B95A5;font-size:16px;cursor:pointer">📎</button>
          <button id="dm-t-send" style="flex:1;padding:12px;border:none;border-radius:9px;background:#D2A13A;color:#1a1305;font-weight:700;font-size:13.5px;cursor:pointer;font-family:inherit">Responder</button>
        </div>
        <div id="dm-t-detail-msg" style="margin-top:8px;font-size:12px;text-align:center;min-height:15px"></div>
      </div>`;

    let selectedStatus = t.status;
    let statusChanged = false;

    document.getElementById('dm-t-status').onchange = async (e) => {
      const novo = e.target.value;
      const msgEl = document.getElementById('dm-t-detail-msg');
      e.target.disabled = true;
      const res = await api('setStatus', { number, status: novo }, 'POST');
      e.target.disabled = false;
      if (res.ok) { renderDetail(number); }
      else {
        e.target.value = t.status;
        msgEl.style.color = '#FF6B5E';
        msgEl.textContent = 'Erro: ' + (res.error || 'desconhecido');
      }
    };

    document.getElementById('dm-t-category').onchange = async (e) => {
      const val = e.target.value;
      if (val === OPCAO_NOVA) {
        const nova = await criarCategoria();
        if (nova) {
          const r = await api('setCategory', { number, category: nova }, 'POST');
          if (r.ok) { renderDetail(number); return; }
          document.getElementById('dm-t-detail-msg').textContent = 'Erro: ' + (r.error || 'desconhecido');
        }
        e.target.value = t.category || '';
        return;
      }
      e.target.disabled = true;
      const res = val
        ? await api('setCategory', { number, category: val }, 'POST')
        : { ok: true }; // "Sem tipo" — não há ação de remover; fica como está no GitHub
      e.target.disabled = false;
      if (!res.ok) document.getElementById('dm-t-detail-msg').textContent = 'Erro: ' + (res.error||'desconhecido');
    };

    document.getElementById('dm-t-voltar-in').onclick = () => renderList();
    document.getElementById('dm-t-fechar-in').onclick = () => close();
    const lemOk = document.getElementById('dm-t-lem-ok');
    if (lemOk) lemOk.onclick = async () => {
      const msgEl = document.getElementById('dm-t-detail-msg');
      const dias = document.getElementById('dm-t-lem-dias').value;
      const hora = Number((document.getElementById('dm-t-lem-hora').value || '09:00').split(':')[0]);
      lemOk.disabled = true;
      const res = await api('ticketLembrete', { number, dias, hora }, 'POST');
      lemOk.disabled = false;
      msgEl.style.color = res.ok ? '#34D399' : '#FF6B5E';
      msgEl.textContent = res.ok
        ? (dias === '0' ? 'Lembrete desligado.' : 'Lembrete guardado para as ' + hora + 'h (hora de Lisboa).')
        : 'Erro: ' + (res.error || 'desconhecido');
    };

    pendingFile = null;
    const fileInput   = document.getElementById('dm-t-file');
    const attachBtn   = document.getElementById('dm-t-attach-btn');
    const preview     = document.getElementById('dm-t-attach-preview');
    const previewName = document.getElementById('dm-t-attach-name');

    attachBtn.onclick = () => fileInput.click();
    fileInput.onchange = () => {
      const f = fileInput.files[0];
      if (!f) return;
      if (f.size > 1500000) {
        document.getElementById('dm-t-detail-msg').textContent = 'Ficheiro demasiado grande (máx. ~1,4 MB).';
        fileInput.value = '';
        return;
      }
      pendingFile = f;
      previewName.textContent = '📎 ' + f.name;
      preview.style.display = 'flex';
    };
    document.getElementById('dm-t-attach-remove').onclick = () => {
      pendingFile = null; fileInput.value = ''; preview.style.display = 'none';
    };

    document.getElementById('dm-t-send').onclick = async () => {
      const btn = document.getElementById('dm-t-send');
      const ta  = document.getElementById('dm-t-reply');
      const msg = document.getElementById('dm-t-detail-msg');
      let val = ta.value.trim();

      if (!val && !pendingFile && !statusChanged) { msg.style.color = '#FF6B5E'; msg.textContent = 'Escreve algo, anexa um ficheiro ou muda o estado.'; return; }

      btn.disabled = true; attachBtn.disabled = true;

      if (pendingFile) {
        btn.textContent = 'A enviar anexo...';
        const b64 = await readFileAsBase64(pendingFile);
        const up = await apiUpload(number, pendingFile.name, pendingFile.type, b64);
        if (!up.ok) {
          btn.disabled = false; attachBtn.disabled = false; btn.textContent = 'Responder';
          msg.style.color = '#FF6B5E'; msg.textContent = 'Erro no anexo: ' + (up.error||'desconhecido');
          return;
        }
        val = val ? val + '\n\n' + up.markdown : up.markdown;
      }

      btn.textContent = 'A enviar...';
      const params = { number, body: val };
      if (statusChanged) params.status = selectedStatus;
      const res = await api('addComment', params, 'POST');
      btn.disabled = false; attachBtn.disabled = false; btn.textContent = 'Responder';
      if (res.ok) { renderDetail(number); }
      else { msg.style.color = '#FF6B5E'; msg.textContent = 'Erro: ' + (res.error||'desconhecido'); }
    };
  }

  // ── Novo ticket ──
  async function renderNew(){
    screen = 'new';
    setChrome({ title:'Novo ticket', back:true, showNew:false, semCabecalho:false });
    await carregarCategorias();
    const body = document.getElementById('dm-t-body');
    body.innerHTML = `
      <input id="dm-t-new-title" placeholder="Título (ex: Botão de atualizar não funciona)" style="width:100%;padding:11px;margin-bottom:10px;border-radius:9px;border:1px solid rgba(255,255,255,0.08);background:#181D26;color:#F2F4F7;font-size:14px;font-family:inherit;box-sizing:border-box">
      <select id="dm-t-new-category" style="width:100%;padding:11px;margin-bottom:10px;border-radius:9px;border:1px solid rgba(255,255,255,0.08);background:#181D26;color:#F2F4F7;font-size:14px;font-family:inherit">
        <option value="">Sem categoria</option>
        ${opcoesCategoria('')}
      </select>
      <textarea id="dm-t-new-body" placeholder="Descreve o que aconteceu ou o que gostavas de ver (opcional)" rows="5" style="width:100%;padding:11px;margin-bottom:10px;border-radius:9px;border:1px solid rgba(255,255,255,0.08);background:#181D26;color:#F2F4F7;font-size:14px;font-family:inherit;resize:vertical;box-sizing:border-box"></textarea>
      <div id="dm-t-new-attach-preview" style="display:none;align-items:center;gap:8px;margin-bottom:10px;padding:8px 10px;background:#181D26;border:1px solid rgba(255,255,255,0.08);border-radius:9px">
        <span style="font-size:12.5px;color:#8B95A5;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" id="dm-t-new-attach-name"></span>
        <button id="dm-t-new-attach-remove" style="background:none;border:none;color:#5C6576;font-size:16px;cursor:pointer;line-height:1">×</button>
      </div>
      <div style="display:flex;gap:8px">
        <input type="file" id="dm-t-new-file" accept="image/*,.pdf,.doc,.docx,.txt" style="display:none">
        <button id="dm-t-new-attach-btn" title="Anexar ficheiro" style="width:44px;flex-shrink:0;padding:12px 0;border:1px solid rgba(255,255,255,0.08);border-radius:9px;background:#181D26;color:#8B95A5;font-size:16px;cursor:pointer">📎</button>
        <button id="dm-t-new-send" style="flex:1;padding:13px;border:none;border-radius:9px;background:#D2A13A;color:#1a1305;font-weight:700;font-size:14px;cursor:pointer;font-family:inherit">Criar ticket</button>
      </div>
      <div id="dm-t-new-msg" style="margin-top:10px;font-size:12.5px;text-align:center;min-height:16px"></div>`;

    let pendingNewFile = null;
    document.getElementById('dm-t-new-category').onchange = async (e) => {
      if (e.target.value !== OPCAO_NOVA) return;
      const nova = await criarCategoria();
      e.target.innerHTML = opcoesCategoria(nova || '');
      e.target.value = nova || '';
    };
    const fileInput   = document.getElementById('dm-t-new-file');
    const attachBtn   = document.getElementById('dm-t-new-attach-btn');
    const preview     = document.getElementById('dm-t-new-attach-preview');
    const previewName = document.getElementById('dm-t-new-attach-name');
    const msg         = document.getElementById('dm-t-new-msg');

    attachBtn.onclick = () => fileInput.click();
    fileInput.onchange = () => {
      const f = fileInput.files[0];
      if (!f) return;
      if (f.size > 1500000) { msg.textContent = 'Ficheiro demasiado grande (máx. ~1,4 MB).'; fileInput.value = ''; return; }
      pendingNewFile = f;
      previewName.textContent = '📎 ' + f.name;
      preview.style.display = 'flex';
    };
    document.getElementById('dm-t-new-attach-remove').onclick = () => {
      pendingNewFile = null; fileInput.value = ''; preview.style.display = 'none';
    };

    document.getElementById('dm-t-new-send').onclick = async () => {
      const title    = document.getElementById('dm-t-new-title').value.trim();
      const desc     = document.getElementById('dm-t-new-body').value.trim();
      const category = document.getElementById('dm-t-new-category').value;
      const btn = document.getElementById('dm-t-new-send');
      if (!title) { msg.style.color = '#FF6B5E'; msg.textContent = 'Escreve pelo menos um título.'; return; }
      btn.disabled = true; attachBtn.disabled = true; btn.textContent = 'A criar...';

      const res = await api('submitTicket', { title, body: desc, category }, 'POST');
      if (!res.ok) {
        btn.disabled = false; attachBtn.disabled = false; btn.textContent = 'Criar ticket';
        msg.style.color = '#FF6B5E'; msg.textContent = 'Erro: ' + (res.error||'desconhecido');
        return;
      }

      if (pendingNewFile) {
        btn.textContent = 'A enviar anexo...';
        const b64 = await readFileAsBase64(pendingNewFile);
        const up = await apiUpload(res.number, pendingNewFile.name, pendingNewFile.type, b64);
        if (up.ok) {
          await api('addComment', { number: res.number, body: up.markdown }, 'POST');
        } else {
          msg.style.color = '#FF6B5E'; msg.textContent = 'Ticket criado, mas o anexo falhou: ' + (up.error||'desconhecido');
        }
      }

      renderDetail(res.number);
    };
  }

  return { open, close, refreshBadge, openTicket };
})();
