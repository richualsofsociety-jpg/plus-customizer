/* P.L.U.S. Asset Store: design assets sold by P.L.U.S. (assets.sql on the server).
   • Store: browse active assets, see a preview, buy by card (payments.js checkout) or with tokens.
   • My library: everything you bought, with a private download link (expires after 5 minutes).
   • Admin → ASSETS: add and edit assets, upload the preview and the file, see sales.
   Replaces the old "list your design" marketplace on the Marketplace page. */
(function () {
  'use strict';
  var sb = function () { return typeof getSupabase === 'function' ? getSupabase() : null; };
  var toast = function (m) { if (typeof showToast === 'function') showToast(m); };
  var me = function () { try { return currentUser || null; } catch (e) { return null; } };
  var signedIn = window.plusWhenSignedIn || function (fn) { if (me()) fn(); else if (typeof openModal === 'function') openModal(); };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var money = function (c) { return '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var tok = function (c) { return '◆ ' + (c / 10).toLocaleString('en-US', { maximumFractionDigits: 1 }); };
  var CATS = [['all', 'All'], ['graphics', 'Graphics & prints'], ['tech_packs', 'Tech packs'], ['mockups', 'Mockups'], ['patterns', 'Patterns'], ['brand_kits', 'Brand kits'], ['other', 'Other']];
  var catName = function (k) { var c = CATS.filter(function (x) { return x[0] === k; })[0]; return c ? c[1] : k; };
  var preview = function (a) { return a.preview_path && sb() ? sb().storage.from('asset-previews').getPublicUrl(a.preview_path).data.publicUrl : ''; };
  var size = function (b) { if (!b) return ''; var u = ['B', 'KB', 'MB', 'GB'], i = 0; while (b >= 1024 && i < 3) { b /= 1024; i++; } return b.toFixed(i ? 1 : 0) + ' ' + u[i]; };
  var cleanErr = function (e) { return String((e && e.message) || e || 'Something went wrong.').replace(/^.*?ERROR:\s*/, ''); };

  var S = { tab: 'store', cat: 'all', q: '', assets: [], owned: {}, open: null };

  /* ── page ──────────────────────────────────────────────────────── */
  function mount() {
    var page = document.getElementById('page-marketplace');
    if (!page || page.getAttribute('data-assets')) return;
    page.setAttribute('data-assets', '1');
    page.innerHTML =
      '<div class="as">' +
        '<div class="as-head">' +
          '<div class="as-kicker">// P.L.U.S. ASSET STORE</div>' +
          '<h1 class="as-h1">Design assets, <em>made by us.</em></h1>' +
          '<p class="as-sub">Graphics, tech packs, mockups and patterns from the P.L.U.S. studio. Download them, use them in your own pieces, then get them made by a verified producer. Pay by card or with tokens.</p>' +
          '<div class="as-tabs" role="tablist"><button class="as-tab on" data-tab="store" role="tab" aria-selected="true">Store</button><button class="as-tab" data-tab="library" role="tab" aria-selected="false">My library</button></div>' +
        '</div>' +
        '<div class="as-bar" id="as-bar">' +
          '<div class="as-cats" role="group" aria-label="Category">' + CATS.map(function (c) { return '<button class="as-cat' + (c[0] === 'all' ? ' on' : '') + '" data-cat="' + c[0] + '">' + esc(c[1]) + '</button>'; }).join('') + '</div>' +
          '<input class="as-search" id="as-q" type="search" placeholder="Search assets" aria-label="Search assets">' +
        '</div>' +
        '<div class="as-grid" id="as-grid"></div>' +
        '<p class="as-fine">Assets are for use in your own designs and products, including ones you sell. You can\'t resell or share the files themselves. Purchases are final once downloaded.</p>' +
      '</div>' +
      '<div class="as-modal" id="as-modal" role="dialog" aria-modal="true" aria-label="Asset" hidden><div class="as-box" id="as-box"></div></div>';
    page.querySelectorAll('.as-tab').forEach(function (b) { b.onclick = function () { setTab(b.getAttribute('data-tab')); }; });
    page.querySelectorAll('.as-cat').forEach(function (b) {
      b.onclick = function () { S.cat = b.getAttribute('data-cat'); page.querySelectorAll('.as-cat').forEach(function (x) { x.classList.toggle('on', x === b); }); paint(); };
    });
    document.getElementById('as-q').oninput = function (e) { S.q = e.target.value.toLowerCase(); paint(); };
    var m = document.getElementById('as-modal');
    m.addEventListener('click', function (e) { if (e.target === m) close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !m.hidden) close(); });
  }
  function setTab(t) {
    S.tab = t;
    document.querySelectorAll('.as-tab').forEach(function (b) { var on = b.getAttribute('data-tab') === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    document.getElementById('as-bar').style.display = t === 'store' ? '' : 'none';
    if (t === 'library') library(); else paint();
  }

  async function load() {
    mount();
    var g = document.getElementById('as-grid'); if (!g) return;
    g.innerHTML = '<div class="as-empty">Loading assets…</div>';
    var c = sb(); if (!c) { g.innerHTML = '<div class="as-empty">The store isn\'t available right now.</div>'; return; }
    var r = await c.from('assets').select('id,title,description,category,formats,price_cents,preview_path,file_name,file_size,active,sort,created_at')
      .eq('active', true).order('sort', { ascending: true }).order('created_at', { ascending: false });
    if (r.error) {
      g.innerHTML = '<div class="as-empty">The Asset Store is being set up. Check back soon.' + (/assets/.test(r.error.message) ? '<br><small>(Admin: run <code>supabase/assets.sql</code>.)</small>' : '') + '</div>';
      return;
    }
    S.assets = r.data || [];
    await loadOwned();
    if (S.tab === 'library') library(); else paint();
  }
  async function loadOwned() {
    S.owned = {};
    var u = me(); if (!u || !sb()) return;
    var r = await sb().from('asset_purchases').select('asset_id').eq('buyer_id', u.id).eq('status', 'paid');
    (r.data || []).forEach(function (p) { S.owned[p.asset_id] = true; });
  }

  function card(a) {
    var img = preview(a);
    return '<button class="as-card" data-id="' + esc(a.id) + '">' +
      '<span class="as-img">' + (img ? '<img src="' + esc(img) + '" alt="" loading="lazy">' : '<i>' + esc(catName(a.category)) + '</i>') + '</span>' +
      '<span class="as-meta"><b>' + esc(a.title) + '</b><span>' + esc(catName(a.category)) + (a.formats ? ' · ' + esc(a.formats) : '') + '</span></span>' +
      '<span class="as-price">' + (S.owned[a.id] ? '<em>OWNED</em>' : money(a.price_cents) + '<small>' + tok(a.price_cents) + '</small>') + '</span>' +
    '</button>';
  }
  function paint() {
    var g = document.getElementById('as-grid'); if (!g) return;
    var list = S.assets.filter(function (a) {
      return (S.cat === 'all' || a.category === S.cat) &&
        (!S.q || (a.title + ' ' + (a.description || '') + ' ' + (a.formats || '')).toLowerCase().indexOf(S.q) >= 0);
    });
    g.innerHTML = list.length ? list.map(card).join('') :
      '<div class="as-empty">' + (S.assets.length ? 'Nothing matches that yet.' : 'New assets are coming soon. Want something made for you instead? <button class="as-link" onclick="plusOpenRequest()">Start a request →</button>') + '</div>';
    g.querySelectorAll('.as-card').forEach(function (b) { b.onclick = function () { detail(b.getAttribute('data-id')); }; });
  }

  /* ── detail + buying ─────────────────────────────────────────── */
  function detail(id) {
    var a = S.assets.filter(function (x) { return x.id === id; })[0]; if (!a) return;
    S.open = a;
    var img = preview(a), owned = S.owned[a.id];
    var canTokens = typeof window.plusTokenCents === 'number' && window.plusTokenCents >= a.price_cents;
    document.getElementById('as-box').innerHTML =
      '<button class="as-x" aria-label="Close" onclick="plusAssetsClose()">✕</button>' +
      '<div class="as-d">' +
        '<div class="as-d-img">' + (img ? '<img src="' + esc(img) + '" alt="Preview of ' + esc(a.title) + '">' : '<i>' + esc(catName(a.category)) + '</i>') + '</div>' +
        '<div class="as-d-info">' +
          '<div class="as-kicker">// ' + esc(catName(a.category).toUpperCase()) + '</div>' +
          '<h2>' + esc(a.title) + '</h2>' +
          (a.description ? '<p class="as-d-desc">' + esc(a.description).replace(/\n/g, '<br>') + '</p>' : '') +
          '<dl class="as-d-facts">' +
            (a.formats ? '<div><dt>Files</dt><dd>' + esc(a.formats) + '</dd></div>' : '') +
            (a.file_size ? '<div><dt>Size</dt><dd>' + esc(size(a.file_size)) + '</dd></div>' : '') +
            '<div><dt>License</dt><dd>Use in your own designs and products</dd></div>' +
          '</dl>' +
          (owned
            ? '<button class="as-buy" onclick="plusAssetDownload(\'' + esc(a.id) + '\')">↓ DOWNLOAD</button><p class="as-note">You own this. It\'s always in My library.</p>'
            : '<div class="as-d-price">' + money(a.price_cents) + ' <small>or ' + tok(a.price_cents) + ' tokens</small></div>' +
              '<button class="as-buy" onclick="plusAssetBuy(\'' + esc(a.id) + '\')">BUY BY CARD · ' + money(a.price_cents) + '</button>' +
              '<button class="as-buy ghost" onclick="plusAssetBuyTokens(\'' + esc(a.id) + '\')"' + (canTokens || !me() ? '' : ' title="Not enough tokens"') + '>PAY ' + tok(a.price_cents) + ' TOKENS</button>' +
              (me() && !canTokens && typeof window.plusTokenCents === 'number' ? '<p class="as-note">You have ' + tok(window.plusTokenCents) + '. <button class="as-link" onclick="plusAssetsClose();plusOpenTokens(\'self\')">Get tokens →</button></p>' : '') +
              '<p class="as-note">Your download is ready right after you pay.</p>') +
          '<button class="as-link" onclick="plusAssetsClose();plusOpenRequest()">Want it on a real garment? Get it made →</button>' +
        '</div>' +
      '</div>';
    var m = document.getElementById('as-modal'); m.hidden = false; document.body.style.overflow = 'hidden';
    var x = m.querySelector('.as-x'); if (x) x.focus();
  }
  function close() { var m = document.getElementById('as-modal'); if (m) m.hidden = true; document.body.style.overflow = ''; S.open = null; }
  window.plusAssetsClose = close;

  window.plusAssetBuy = function (id) {
    signedIn(function () { close(); if (window.plusOpenPay) plusOpenPay(id, 'deposit', 'asset'); else toast('Payments are not switched on yet.'); });
  };
  window.plusAssetBuyTokens = function (id) {
    signedIn(async function () {
      var a = S.assets.filter(function (x) { return x.id === id; })[0]; if (!a) return;
      if (!confirm('Buy "' + a.title + '" for ' + tok(a.price_cents) + ' tokens (' + money(a.price_cents) + ')?')) return;
      var r = await sb().rpc('plus_buy_asset_with_tokens', { p_asset: id });
      if (r.error) { toast(cleanErr(r.error)); return; }
      toast('Bought with tokens. Your download is ready.');
      if (window.plusTokensRefresh) plusTokensRefresh();
      window.plusAssetsRefresh(id);
    });
  };
  window.plusAssetsRefresh = async function (openId) {
    await loadOwned();
    if (S.tab === 'library') library(); else paint();
    if (openId) detail(openId);
  };
  window.plusAssetDownload = async function (id) {
    var c = sb(); if (!c) return;
    var r = await c.from('assets').select('file_path,file_name,title').eq('id', id).maybeSingle();
    var a = r.data;
    if (!a || !a.file_path) { toast('This file isn\'t ready yet. We\'ve been told, please try again soon.'); return; }
    var s = await c.storage.from('asset-files').createSignedUrl(a.file_path, 300, { download: a.file_name || true });
    if (s.error || !s.data) { toast('You need to own this asset to download it.'); return; }
    location.href = s.data.signedUrl;
  };

  /* ── my library ──────────────────────────────────────────────── */
  async function library() {
    var g = document.getElementById('as-grid'); if (!g) return;
    var u = me();
    if (!u) { g.innerHTML = '<div class="as-empty">Sign in to see the assets you bought. <button class="as-link" onclick="openModal()">Sign in →</button></div>'; return; }
    g.innerHTML = '<div class="as-empty">Loading your library…</div>';
    var r = await sb().from('asset_purchases').select('id,paid_at,method,price_cents,asset_id,assets(id,title,category,formats,preview_path,file_name,file_size)')
      .eq('buyer_id', u.id).eq('status', 'paid').order('paid_at', { ascending: false });
    var list = (r.data || []).filter(function (p) { return p.assets; });
    if (!list.length) { g.innerHTML = '<div class="as-empty">Nothing here yet. Assets you buy show up here to download any time.</div>'; return; }
    g.innerHTML = list.map(function (p) {
      var a = p.assets, img = preview(a);
      return '<div class="as-card as-own">' +
        '<span class="as-img">' + (img ? '<img src="' + esc(img) + '" alt="" loading="lazy">' : '<i>' + esc(catName(a.category)) + '</i>') + '</span>' +
        '<span class="as-meta"><b>' + esc(a.title) + '</b><span>' + esc(a.formats || catName(a.category)) + ' · bought ' + esc(new Date(p.paid_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })) + '</span></span>' +
        '<button class="as-buy small" onclick="plusAssetDownload(\'' + esc(a.id) + '\')">↓ DOWNLOAD</button></div>';
    }).join('');
  }

  /* ── old marketplace entry points now open the store ─────────── */
  window.loadMarketplace = load;
  window.showSellForm = function () { toast('The Asset Store sells P.L.U.S. designs. Have something you want made? Start a request.'); };
  window.openListing = function () { load(); };
  window.buyGraphic = function () { showPage('marketplace'); };
  var _show = window.showPage;
  if (typeof _show === 'function') {
    window.showPage = function (id) { var r = _show.apply(this, arguments); if (id === 'marketplace') load(); return r; };
  }

  /* ── admin: Control center → ASSETS ──────────────────────────── */
  function adminMount() {
    var after = document.getElementById('admin-tab-tokens') || document.getElementById('admin-tab-requests') || document.querySelector('.admin-tab');
    if (!after || document.getElementById('admin-tab-assets')) return;
    after.insertAdjacentHTML('afterend', '<button class="admin-tab" id="admin-tab-assets" onclick="adminTab(this,\'assets\')" style="padding:10px 20px;background:none;border:none;border-bottom:2px solid transparent;color:var(--muted);font-family:var(--fm);font-size:10px;letter-spacing:.1em;cursor:pointer;">ASSETS</button>');
    var jobs = document.getElementById('admin-panel-jobs');
    if (jobs) jobs.insertAdjacentHTML('beforebegin', '<div id="admin-panel-assets" style="display:none;"><div id="aa"></div></div>');
    var _tab = window.adminTab;
    window.adminTab = function (btn, tab) {
      _tab(btn, tab);
      var p = document.getElementById('admin-panel-assets'); if (p) p.style.display = tab === 'assets' ? 'block' : 'none';
      if (tab === 'assets') adminLoad();
    };
  }
  var A = { list: [], edit: null };
  async function adminLoad() {
    var el = document.getElementById('aa'); if (!el) return;
    el.innerHTML = '<div class="ra-empty">Loading assets…</div>';
    var c = sb();
    var res = await Promise.all([
      c.from('assets').select('*').order('sort').order('created_at', { ascending: false }),
      c.from('asset_purchases').select('asset_id,price_cents,method,paid_at').eq('status', 'paid').limit(5000)
    ]);
    if (res[0].error) { el.innerHTML = '<div class="ra-empty">Couldn\'t load assets: ' + esc(res[0].error.message) + '<br>Run <code>supabase/assets.sql</code> in the Supabase SQL Editor first.</div>'; return; }
    A.list = res[0].data || [];
    var sales = res[1].data || [], by = {};
    sales.forEach(function (s) { by[s.asset_id] = by[s.asset_id] || { n: 0, card: 0, tokens: 0 }; by[s.asset_id].n++; by[s.asset_id][s.method === 'tokens' ? 'tokens' : 'card'] += s.price_cents; });
    var cardTotal = sales.filter(function (s) { return s.method === 'card'; }).reduce(function (t, s) { return t + s.price_cents; }, 0);
    var tokTotal = sales.filter(function (s) { return s.method === 'tokens'; }).reduce(function (t, s) { return t + s.price_cents; }, 0);
    el.innerHTML =
      '<div class="ta-stats">' +
        '<div><span>Assets live</span><b>' + A.list.filter(function (a) { return a.active; }).length + '</b><i>' + A.list.length + ' in total</i></div>' +
        '<div><span>Sales</span><b>' + sales.length + '</b></div>' +
        '<div><span>Sold by card</span><b>' + money(cardTotal) + '</b></div>' +
        '<div><span>Paid with tokens</span><b>' + tok(tokTotal) + '</b><i>' + money(tokTotal) + '</i></div>' +
      '</div>' +
      '<div class="aa-grid"><div id="aa-form"></div><div>' +
        '<div class="ra-label">All assets</div>' +
        (A.list.length ? A.list.map(function (a) {
          var s = by[a.id];
          return '<div class="tk-row aa-row" onclick="plusAssetEdit(\'' + esc(a.id) + '\')"><span><b>' + esc(a.title) + '</b><i>' + esc(catName(a.category)) + ' · ' + money(a.price_cents) +
            (s ? ' · ' + s.n + ' sold' : '') + (a.file_path ? '' : ' · NO FILE YET') + '</i></span><em class="' + (a.active ? 'plus' : 'minus') + '">' + (a.active ? 'LIVE' : 'DRAFT') + '</em></div>';
        }).join('') : '<div class="ra-empty small">No assets yet. Add your first one on the left.</div>') +
      '</div></div>';
    form(A.edit);
  }
  function form(a) {
    A.edit = a || null; a = a || {};
    var el = document.getElementById('aa-form'); if (!el) return;
    el.innerHTML =
      '<div class="ra-label">' + (a.id ? 'Edit asset' : 'Add an asset') + '</div>' +
      '<div class="aa-form">' +
        '<input class="rq-input" id="aa-title" maxlength="120" placeholder="Title, e.g. Smile graphic pack" value="' + esc(a.title || '') + '">' +
        '<div class="aa-two"><select class="rq-input" id="aa-cat">' + CATS.slice(1).map(function (c) { return '<option value="' + c[0] + '"' + (a.category === c[0] ? ' selected' : '') + '>' + esc(c[1]) + '</option>'; }).join('') + '</select>' +
        '<input class="rq-input" id="aa-price" inputmode="decimal" placeholder="Price in $, e.g. 15" value="' + (a.price_cents ? (a.price_cents / 100) : '') + '"></div>' +
        '<input class="rq-input" id="aa-formats" maxlength="120" placeholder="Files included, e.g. AI, PNG, PDF" value="' + esc(a.formats || '') + '">' +
        '<textarea class="rq-input" id="aa-desc" rows="4" maxlength="2000" placeholder="What\'s in it and how people can use it">' + esc(a.description || '') + '</textarea>' +
        '<label class="aa-file">Preview image (shown to everyone) <input type="file" id="aa-prev" accept="image/png,image/jpeg,image/webp,image/gif"><span>' + (a.preview_path ? 'Current: ' + esc(a.preview_path.split('/').pop()) : 'PNG, JPG or WEBP, up to 10 MB') + '</span></label>' +
        '<label class="aa-file">File to sell (private, buyers only) <input type="file" id="aa-file"><span>' + (a.file_name ? 'Current: ' + esc(a.file_name) + ' · ' + esc(size(a.file_size)) : 'Any type, up to 500 MB. Use a ZIP for several files.') + '</span></label>' +
        '<label class="aa-check"><input type="checkbox" id="aa-active"' + (a.active ? ' checked' : '') + '> Live in the store</label>' +
        '<div class="aa-actions"><button class="rq-next" id="aa-save" onclick="plusAssetSave()">' + (a.id ? 'Save changes' : 'Add asset') + '</button>' +
        (a.id ? '<button class="as-link" onclick="plusAssetEdit()">+ New asset instead</button>' : '') + '<span class="rq-hint" id="aa-out"></span></div>' +
      '</div>';
  }
  window.plusAssetEdit = function (id) { form(id ? A.list.filter(function (a) { return a.id === id; })[0] : null); var f = document.getElementById('aa-form'); if (f) f.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  window.plusAssetSave = async function () {
    var out = document.getElementById('aa-out'), btn = document.getElementById('aa-save');
    var v = function (id) { return document.getElementById(id).value.trim(); };
    var price = Math.round(parseFloat(v('aa-price').replace(/[$,\s]/g, '')) * 100);
    if (!v('aa-title')) { out.textContent = 'Add a title.'; return; }
    if (!(price >= 100 && price <= 100000)) { out.textContent = 'Price must be between $1 and $1,000.'; return; }
    var row = { title: v('aa-title'), category: v('aa-cat'), price_cents: price, formats: v('aa-formats') || null, description: v('aa-desc') || null, active: document.getElementById('aa-active').checked };
    var c = sb(); btn.disabled = true;
    try {
      var id = A.edit && A.edit.id;
      if (!id) {
        var ins = await c.from('assets').insert(Object.assign({}, row, { active: false })).select('id').single();
        if (ins.error) throw ins.error; id = ins.data.id;
      }
      var stamp = Date.now(), safe = function (n) { return n.replace(/[^\w.\-]+/g, '-').slice(-120); };
      var pf = document.getElementById('aa-prev').files[0], ff = document.getElementById('aa-file').files[0];
      if (pf) {
        out.textContent = 'Uploading preview…';
        var pp = id + '/' + stamp + '-' + safe(pf.name);
        var up = await c.storage.from('asset-previews').upload(pp, pf, { upsert: true, contentType: pf.type });
        if (up.error) throw up.error; row.preview_path = pp;
      }
      if (ff) {
        out.textContent = 'Uploading file… (big files take a while)';
        var fp = id + '/' + stamp + '-' + safe(ff.name);
        var uf = await c.storage.from('asset-files').upload(fp, ff, { upsert: true, contentType: ff.type || 'application/octet-stream' });
        if (uf.error) throw uf.error; row.file_path = fp; row.file_name = ff.name; row.file_size = ff.size;
      }
      if (row.active && !row.file_path && !(A.edit && A.edit.file_path)) { row.active = false; toast('Saved as a draft: add the file before it can go live.'); }
      var upd = await c.from('assets').update(row).eq('id', id);
      if (upd.error) throw upd.error;
      toast('Asset saved.'); A.edit = null; await adminLoad();
    } catch (e) { out.textContent = cleanErr(e); btn.disabled = false; }
  };

  function start() { adminMount(); if (document.getElementById('page-marketplace') && document.getElementById('page-marketplace').classList.contains('active')) load(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
