/* PLUS Design Studio — admin (quote management) */
const CFG = window.PLUS_CONFIG || {};
const sb = (CFG.supabaseUrl && CFG.supabaseAnonKey && window.supabase)
  ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey) : null;

const STATUSES = {
  requested: 'Requested', quoted: 'Quote ready', deposit_paid: 'Deposit paid', in_production: 'In production',
  balance_paid: 'Paid in full', shipped: 'Shipped', cancelled: 'Cancelled',
};
let quotes = [], filter = 'open', selectedId = null;

const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const shortRef = id => 'PLUS-' + String(id).slice(0, 8).toUpperCase();
const fmtDate = iso => new Date(iso).toLocaleString('en-US', {month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit'});
const fmtMoney = c => c == null ? '—' : '$' + (c/100).toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2});
const toCents = v => { const s = String(v).replace(/[$,\s]/g, ''); if (s === '') return null; const n = Math.round(parseFloat(s) * 100); return isFinite(n) && n >= 0 ? n : NaN; };
const toDollars = c => c == null ? '' : (c/100).toFixed(2);
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2500); }
function show(id) { ['adm-login', 'adm-denied', 'adm-main'].forEach(x => $(x).hidden = x !== id); }

async function boot() {
  if (!sb) { show('adm-login'); $('al-msg').textContent = 'Add the Supabase anon key in js/config.js first.'; $('al-btn').disabled = true; return; }
  const { data } = await sb.auth.getSession();
  await onSession(data.session);
  sb.auth.onAuthStateChange((_e, session) => { if (!session) onSession(null); });
}

async function onSession(session) {
  $('adm-signout').hidden = !session;
  $('adm-who').textContent = session ? session.user.email : '';
  if (!session) return show('adm-login');
  const { data, error } = await sb.from('profiles').select('is_admin').eq('id', session.user.id).maybeSingle();
  if (error || !data || !data.is_admin) return show('adm-denied');
  show('adm-main');
  renderFilters();
  loadQuotes();
}

async function adminSignIn() {
  const btn = $('al-btn'); btn.disabled = true; $('al-msg').textContent = '';
  const { data, error } = await sb.auth.signInWithPassword({ email: $('al-email').value.trim(), password: $('al-pass').value });
  btn.disabled = false;
  if (error) { $('al-msg').textContent = error.message; return; }
  $('al-pass').value = '';
  onSession(data.session);
}
async function adminSignOut() { await sb.auth.signOut(); onSession(null); }

function renderFilters() {
  const opts = { open: 'Open', all: 'All', ...STATUSES };
  $('adm-filters').innerHTML = Object.entries(opts).map(([k, v]) =>
    `<button class="fpill${k === filter ? ' on' : ''}" onclick="setFilter('${k}')">${esc(v)}</button>`).join('');
}
function setFilter(f) { filter = f; renderFilters(); renderList(); }

async function loadQuotes() {
  $('adm-list').innerHTML = '<div class="loading">Loading…</div>';
  const { data, error } = await sb.from('quotes').select('*').order('created_at', { ascending: false }).limit(500);
  if (error) { $('adm-list').innerHTML = `<div class="empty-sub">Could not load quotes: ${esc(error.message)}</div>`; return; }
  quotes = data || [];
  renderList();
  if (selectedId) selectQuote(selectedId);
}

function visibleQuotes() {
  if (filter === 'all') return quotes;
  if (filter === 'open') return quotes.filter(q => !['shipped', 'cancelled'].includes(q.status));
  return quotes.filter(q => q.status === filter);
}

function renderList() {
  const list = visibleQuotes();
  if (!list.length) { $('adm-list').innerHTML = '<div class="empty-sub small">No quotes here.</div>'; return; }
  $('adm-list').innerHTML = list.map(q => {
    const p = products.find(x => x.id === (q.design && q.design.productId));
    return `<div class="adm-row${q.id === selectedId ? ' on' : ''}" onclick="selectQuote('${q.id}')">
      <span class="qicon">${p ? p.icon : '✦'}</span>
      <div class="qmain">
        <div class="qtitle">${esc(q.contact_name)} — ${esc(p ? p.name : 'Custom')} × ${esc(q.design && q.design.qty)}</div>
        <div class="qmeta">${esc(shortRef(q.id))} · ${esc(fmtDate(q.created_at))}</div>
      </div>
      <span class="status-pill st-${esc(q.status)}">${esc(STATUSES[q.status] || q.status)}</span>
    </div>`;
  }).join('');
}

async function selectQuote(id) {
  selectedId = id;
  renderList();
  const q = quotes.find(x => x.id === id);
  if (!q) return;
  const d = q.design || {}, s = q.summary || {};
  const files = ['front', 'back', 'sleeve'].filter(z => d.artwork && d.artwork[z]);
  const { data: noteRow } = await sb.from('quote_notes').select('notes').eq('quote_id', id).maybeSingle();

  $('adm-detail').innerHTML = `
    <h2>${esc(shortRef(q.id))}</h2>
    <div class="qmeta">Received ${esc(fmtDate(q.created_at))}${q.user_id ? ' · has account' : ' · guest'}</div>
    <div class="adm-contact">
      <strong>${esc(q.contact_name)}</strong><br>
      <a href="mailto:${esc(q.contact_email)}?subject=${encodeURIComponent('Your PLUS quote ' + shortRef(q.id))}">${esc(q.contact_email)}</a>
      ${q.contact_phone ? '<br><a href="tel:' + esc(q.contact_phone) + '">' + esc(q.contact_phone) + '</a>' : ''}
    </div>
    ${q.notes ? `<div class="adm-label">Customer notes</div><div class="adm-notes-cust">${esc(q.notes)}</div>` : ''}
    <div class="adm-label">Artwork</div>
    <div class="adm-files">${files.length ? files.map(z => `
      <div class="adm-file"><span><strong>${esc(z)}</strong> · ${esc(d.artwork[z].name)}</span>
      <button class="da" onclick="downloadArt('${esc(d.artwork[z].path)}')">Download</button></div>`).join('')
      : '<div class="empty-sub small">No files uploaded.</div>'}</div>
    <div class="adm-label">Design</div>
    <div class="review-card" style="padding:.75rem 1rem;margin-bottom:1rem;">
      ${Object.entries(s).map(([k, v]) => `<div class="rv-row"><span class="rv-key">${esc(k)}</span><span class="rv-val">${esc(v)}</span></div>`).join('')}
    </div>
    <div class="adm-grid">
      <div><label for="ad-status">Status</label>
        <select class="mfield" id="ad-status">${Object.entries(STATUSES).map(([k, v]) => `<option value="${k}"${k === q.status ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
      <div><label for="ad-price">Total price ($)</label><input class="mfield" id="ad-price" inputmode="decimal" value="${toDollars(q.price_cents)}"></div>
      <div><label for="ad-deposit">Deposit ($)</label><input class="mfield" id="ad-deposit" inputmode="decimal" value="${toDollars(q.deposit_cents)}"></div>
      <div><label for="ad-paid">Amount paid ($)</label><input class="mfield" id="ad-paid" inputmode="decimal" value="${toDollars(q.amount_paid_cents)}"></div>
    </div>
    <label class="adm-label" for="ad-notes">Internal notes (customer never sees these)</label>
    <textarea class="mfield" id="ad-notes" rows="3">${esc(noteRow ? noteRow.notes : '')}</textarea>
    <div class="adm-actions"><button class="mbtn" id="ad-save" onclick="saveQuote('${q.id}')">Save</button><span class="qmeta" id="ad-msg"></span></div>`;
}

async function saveQuote(id) {
  const price = toCents($('ad-price').value), deposit = toCents($('ad-deposit').value), paid = toCents($('ad-paid').value);
  if ([price, deposit, paid].some(v => Number.isNaN(v))) { $('ad-msg').textContent = 'Prices must be numbers, e.g. 450 or 450.00'; return; }
  const btn = $('ad-save'); btn.disabled = true; $('ad-msg').textContent = 'Saving…';
  const [u, n] = await Promise.all([
    sb.from('quotes').update({ status: $('ad-status').value, price_cents: price, deposit_cents: deposit, amount_paid_cents: paid || 0 }).eq('id', id),
    sb.from('quote_notes').upsert({ quote_id: id, notes: $('ad-notes').value, updated_at: new Date().toISOString() }),
  ]);
  btn.disabled = false;
  const err = u.error || n.error;
  $('ad-msg').textContent = err ? 'Error: ' + err.message : 'Saved';
  if (!err) { toast('Quote updated'); loadQuotes(); }
}

async function downloadArt(path) {
  const { data, error } = await sb.storage.from(CFG.artworkBucket).createSignedUrl(path, 300, { download: true });
  if (error) { toast('Could not get file: ' + error.message); return; }
  window.open(data.signedUrl, '_blank', 'noopener');
}

boot();
