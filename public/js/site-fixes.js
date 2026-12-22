/*
  site-fixes.js — repairs for the main P.L.U.S. site (index.html).
  Loaded after the page's own script, so the functions defined here replace
  the broken ones of the same name. Pair with supabase/site-schema.sql.
*/
(function () {
  'use strict';

  var REST = SUPABASE_URL + '/rest/v1/';
  var ANON_BEARER = 'Bearer ' + SUPABASE_ANON_KEY;

  /* ────────────────────────────────────────────────────────────────
     1. Database requests
     The page calls Supabase's REST API with the anon key as the bearer,
     so the database could never tell who was asking. Swap in the signed-in
     user's token, so the row-level security in site-schema.sql applies.

     Everything that comes back is also defanged before the page pastes it
     into HTML: the page builds most screens with innerHTML/onclick strings
     and never escaped names, titles or messages, so any visitor could have
     run script in everyone else's browser (including the admin's).
  ──────────────────────────────────────────────────────────────── */
  var LOOKALIKE = { '<': '‹', '>': '›', '"': '”', "'": '’', '`': 'ˋ', '\\': '∖' };
  function defang(v) {
    if (typeof v === 'string') {
      if (/^\s*(javascript|vbscript|data):/i.test(v) && !/^data:image\/(png|jpe?g|gif|webp);/i.test(v)) return '';
      return v.replace(/[<>"'`\\]/g, function (c) { return LOOKALIKE[c]; });
    }
    if (Array.isArray(v)) return v.map(defang);
    if (v && typeof v === 'object') { var o = {}; for (var k in v) o[k] = defang(v[k]); return o; }
    return v;
  }
  window.plusDefang = defang;

  async function userToken() {
    try {
      var sb = getSupabase();
      if (!sb) return null;
      var r = await sb.auth.getSession();
      return r.data && r.data.session ? r.data.session.access_token : null;
    } catch (e) { return null; }
  }

  var nativeFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    if (url.indexOf(REST) !== 0) return nativeFetch(input, init);
    init = init || {};
    var h = init.headers;
    if (h && !(h instanceof Headers) && h.Authorization === ANON_BEARER) {
      var tok = await userToken();
      if (tok) init = Object.assign({}, init, { headers: Object.assign({}, h, { Authorization: 'Bearer ' + tok }) });
    }
    // The job board asked for bids(count); bids are private now, so use the
    // bid_count column the database keeps up to date instead.
    var wantsBidCount = url.indexOf('bids(count)') !== -1;
    if (wantsBidCount) input = url = url.replace(',bids(count)', '').replace('bids(count),', '');

    var res = await nativeFetch(input, init);
    var method = String(init.method || (input && input.method) || 'GET').toUpperCase();
    if (method === 'HEAD' || res.status === 204 || !res.ok) return res;
    if ((res.headers.get('content-type') || '').indexOf('json') === -1) return res;
    var text = await res.text();
    var body;
    try { body = JSON.parse(text); }
    catch (e) { return new Response(text, { status: res.status, statusText: res.statusText, headers: res.headers }); }
    if (wantsBidCount && Array.isArray(body)) body.forEach(function (j) { j.bids = [{ count: j.bid_count || 0 }]; });
    return new Response(JSON.stringify(defang(body)), { status: res.status, statusText: res.statusText, headers: res.headers });
  };

  // The contact form saved through PLUS_DB, which was never defined — it
  // threw right after the email went out, so enquiries never reached the
  // database.
  window.PLUS_DB = {
    insert: function (table, row) {
      return fetch(REST + table, {
        method: 'POST',
        headers: { apikey: SUPABASE_ANON_KEY, Authorization: ANON_BEARER, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify(row)
      }).then(function (r) {
        if (!r.ok) r.text().then(function (t) { console.warn('[PLUS_DB] ' + table + ' insert failed:', r.status, t); });
        return r.ok;
      }).catch(function (e) { console.warn('[PLUS_DB] ' + table + ':', e); return false; });
    }
  };

  /* ────────────────────────────────────────────────────────────────
     2. Accounts
     The profile page's sign-in accepted any password (it only wrote to
     localStorage), and a stale localStorage copy kept people "signed in"
     with no real session. Use Supabase Auth everywhere and take the role
     from the database, not from the browser.
  ──────────────────────────────────────────────────────────────── */
  function setUser(u) {
    currentUser = u;
    try { u ? localStorage.setItem('plus_user', JSON.stringify(u)) : localStorage.removeItem('plus_user'); } catch (e) {}
    updateNav();
    try { updateCreditDisplay(); } catch (e) {}
  }

  async function loadProfile(authUser) {
    var sb = getSupabase();
    var r = await sb.from('users').select('*').eq('id', authUser.id).maybeSingle();
    var local = {};
    try { local = JSON.parse(localStorage.getItem('plus_user') || '{}') || {}; } catch (e) {}
    var keep = local.email === authUser.email ? local : {};
    // Designs, collections and graphics still live in this browser; keep them.
    return Object.assign({ designs: [], jobs: [], graphics: [], following: [] },
      { designs: keep.designs, collections: keep.collections, graphics: keep.graphics, following: keep.following, jobs: keep.jobs },
      { name: (authUser.user_metadata && authUser.user_metadata.name) || authUser.email.split('@')[0], email: authUser.email, role: 'creator' },
      r.data || {},
      { id: authUser.id, email: authUser.email });
  }

  async function syncSession() {
    var sb = getSupabase();
    if (!sb) return;
    try {
      var s = await sb.auth.getSession();
      var u = s.data && s.data.session && s.data.session.user;
      if (u) { setUser(await loadProfile(u)); runAfterSignIn(); }
      else if (currentUser) setUser(null);
    } catch (e) { console.warn('[auth] session check failed', e); }
  }

  function authError(msg) { showToast(msg); }

  window.handleSignIn = async function () {
    var email = document.getElementById('si-email').value.trim();
    var pass = document.getElementById('si-pass').value;
    if (!email || !pass) { authError('Please enter your email and password.'); return; }
    var sb = getSupabase();
    if (!sb) { authError('Sign-in is unavailable right now. Please try again shortly.'); return; }
    var r = await sb.auth.signInWithPassword({ email: email, password: pass });
    if (r.error) { authError(r.error.message); return; }
    setUser(await loadProfile(r.data.user));
    if (!currentUser.role) showAuthView('role'); else showProfileDashboard();
    showToast('Welcome back, ' + String(currentUser.name || '').split(' ')[0] + '! ✦');
  };

  window.handleSignUp = async function () {
    if (!selectedRole) {
      var msg = document.getElementById('role-required-msg');
      if (msg) msg.style.display = 'block';
      showToast('Please choose Creator or Producer first.');
      return;
    }
    var name = document.getElementById('su-name').value.trim();
    var email = document.getElementById('su-email').value.trim();
    var pass = document.getElementById('su-pass').value;
    if (!name || !email || !pass) { authError('Please fill in your name, email, and password.'); return; }
    if (pass.length < 6) { authError('Password must be at least 6 characters.'); return; }
    var meta = { name: name, role: selectedRole };
    if (selectedRole === 'creator') meta.handle = document.getElementById('su-handle').value.trim();
    else {
      meta.studio = document.getElementById('su-studio').value.trim() || name;
      meta.specialty = document.getElementById('su-specialty').value || 'Full service';
      meta.location = document.getElementById('su-location').value.trim();
    }
    var sb = getSupabase();
    if (!sb) { authError('Sign-up is unavailable right now. Please try again shortly.'); return; }
    var r = await sb.auth.signUp({ email: email, password: pass, options: { data: meta, emailRedirectTo: location.origin + '/' } });
    if (r.error) { authError(r.error.message); return; }
    if (!r.data.session) { showToast('Check your inbox to confirm your email, then sign in. ✦'); showAuthView('signin'); return; }
    setUser(await loadProfile(r.data.user));
    showProfileDashboard();
  };

  // Old sign-in modal handler: route it through the real one.
  window.handleLogin = function () { return modalSubmit(); };

  // Role chosen after sign-in: save it to the account, not just the browser.
  var origConfirmRole = window.confirmRole;
  window.confirmRole = function () {
    origConfirmRole();
    var sb = getSupabase();
    if (!sb || !currentUser || !currentUser.id) return;
    var upd = { role: currentUser.role, name: currentUser.name };
    ['studio', 'specialty', 'location', 'handle'].forEach(function (k) { if (currentUser[k] != null) upd[k] = currentUser[k]; });
    sb.from('users').update(upd).eq('id', currentUser.id).then(function (r) { if (r.error) console.warn('[role]', r.error.message); });
  };

  var origSignOut = window.signOut;
  window.signOut = function () { origSignOut(); try { localStorage.removeItem('plus_user'); } catch (e) {} };

  /* ────────────────────────────────────────────────────────────────
     3. Admin
     The ADMIN button was visible to everyone and the page loaded every
     user's email, enquiry and message for anyone who clicked it. Show it
     only to admins (role checked in the database); the data itself is
     protected by the policies in site-schema.sql.
  ──────────────────────────────────────────────────────────────── */
  var origUpdateNav = window.updateNav;
  window.updateNav = function () {
    origUpdateNav();
    var isAdmin = !!(currentUser && currentUser.role === 'admin');
    var b = document.getElementById('nav-admin-btn');
    if (b) b.style.display = isAdmin ? '' : 'none';
    // phones hide the ADMIN pill to save space, so offer it in the menu too
    var menu = document.getElementById('mobile-menu'), m = document.getElementById('mob-admin');
    if (menu && isAdmin && !m) {
      m = document.createElement('button');
      m.id = 'mob-admin'; m.className = 'nav-link'; m.textContent = 'Admin · Control center';
      m.style.cssText = 'padding:.875rem 0;text-align:left;border-bottom:1px solid var(--border);font-weight:700;';
      m.onclick = function () { showPage('admin'); if (window.closeMobileMenu) closeMobileMenu(); };
      menu.insertBefore(m, menu.firstChild);
    }
    if (m) m.style.display = isAdmin ? '' : 'none';
  };

  async function confirmAdmin() {
    var sb = getSupabase();
    if (!sb) return false;
    var s = await sb.auth.getSession();
    var u = s.data && s.data.session && s.data.session.user;
    if (!u) return false;
    var r = await sb.from('users').select('role').eq('id', u.id).maybeSingle();
    return !!(r.data && r.data.role === 'admin');
  }

  // Pages that buttons point to but that do not exist.
  var PAGE_ALIAS = { pricing: 'contact', gallery: 'collections' };

  var origShowPage = window.showPage;
  window.showPage = function (id, skipStudioReset) {
    id = PAGE_ALIAS[id] || id;
    if (id === 'admin') {
      confirmAdmin().then(function (ok) {
        if (ok) { origShowPage('admin', skipStudioReset); return; }
        if (!currentUser) { showToast('Please sign in with an admin account.'); openModal(); }
        else showToast('That page is for P.L.U.S. admins only.');
      });
      return;
    }
    var r = origShowPage(id, skipStudioReset);
    if (id === 'studio' && !skipStudioReset && S.product && studioDesign()) showStudioScreen('customizer');
    return r;
  };

  /* ────────────────────────────────────────────────────────────────
     4. Design Studio
     "Start Customizing" called ncInit() and two dozen other functions that
     were never written, so the studio stopped at the product page. The
     working customizer (studio.html: colours, artwork upload, size, quote
     request saved to Supabase) now opens in its place.
  ──────────────────────────────────────────────────────────────── */
  window.startCustomizer = function () {
    var p = S.product;
    showStudioScreen('customizer');
    var fr = document.getElementById('studio-frame');
    var want = '/studio.html?embed=1' + (p ? '&product=' + encodeURIComponent(p.id) : '');
    if (fr.getAttribute('src') !== want) fr.setAttribute('src', want);
    var t = document.getElementById('studio-embed-product');
    if (t) t.textContent = p ? '— ' + p.name : '';
    try { if (window.fbq) fbq('track', 'CustomizeProduct', { content_name: p ? p.name : '' }); } catch (e) {}
  };

  function studioDesign() {
    try {
      var w = document.getElementById('studio-frame').contentWindow;
      return w && typeof w.getStudioDesign === 'function' ? w.getStudioDesign() : null;
    } catch (e) { return null; }
  }

  function pickOption(sel, text) {
    if (!sel || !text) return;
    var t = String(text).toLowerCase();
    Array.prototype.some.call(sel.options, function (o) {
      var ot = o.textContent.toLowerCase();
      if (ot === t || ot.indexOf(t) === 0 || t.indexOf(ot) === 0) { sel.value = o.value || o.textContent; return true; }
      return false;
    });
  }

  // The job form lived inside the Find Work page, so opening it navigated
  // away (out of the Design Studio, losing your place). Move it to the top
  // level so it opens over whatever page you're on.
  var jobModal = document.getElementById('post-job-modal');
  if (jobModal) document.body.appendChild(jobModal);

  // Something to do once the visitor has signed in (e.g. open the job form).
  var afterSignIn = null;
  function whenSignedIn(fn) {
    if (currentUser) { fn(); return; }
    afterSignIn = fn;
    showToast('Please sign in to start your project — it\'s free.');
    openModal();
  }
  function runAfterSignIn() {
    if (!currentUser || !afterSignIn) return;
    var fn = afterSignIn; afterSignIn = null;
    setTimeout(fn, 150);
  }
  var origCloseModal = window.closeModal;
  window.closeModal = function () {
    origCloseModal();
    if (currentUser) runAfterSignIn(); else afterSignIn = null;
  };

  window.requireAuthThenPost = function () { whenSignedIn(showJobPostForm); };
  window.plusWhenSignedIn = whenSignedIn;

  function fillJobForm(d, product) {
    pickOption(document.getElementById('pj-garment'), product && product.name.split(' ')[0]);
    var name = document.getElementById('pj-name'); if (name && !name.value && currentUser) name.value = currentUser.name || '';
    var email = document.getElementById('pj-email'); if (email && !email.value && currentUser) email.value = currentUser.email || '';
    if (!d) return;
    pickOption(document.getElementById('pj-method'), d.printMethod);
    var q = document.getElementById('pj-qty'); if (q && d.qty) q.value = d.qty;
    var cp = document.getElementById('pj-color-pick'); if (cp && d.colorHex) cp.value = d.colorHex;
    var cn = document.getElementById('pj-color-name'); if (cn && d.color) cn.value = d.color;
    var notes = document.getElementById('pj-notes');
    if (notes && !notes.value) {
      notes.value = [
        d.fabric && 'Fabric: ' + d.fabric,
        d.placement && 'Placement: ' + d.placement,
        d.size && 'Size: ' + d.size,
        d.customText && 'Text: "' + d.customText + '"',
        d.artwork && d.artwork.length && 'Artwork: ' + d.artwork.join(', ')
      ].filter(Boolean).join('\n');
    }
  }

  // "Post to producers": open the job form over the studio, filled in from
  // the design. If they need to sign in first, it opens right after.
  window.postJobFromStudio = function () {
    var d = studioDesign();
    var product = S.product;
    whenSignedIn(function () { showJobPostForm(); fillJobForm(d, product); });
  };

  // The dashboard's own job form only saved to this browser (producers never
  // saw those jobs). Send people to the real job form instead.
  window.openPostJob = function () { requireAuthThenPost(); };
  window.postJobFromDesign = function (id) {
    var d = ((currentUser && currentUser.designs) || []).find(function (x) { return x.id === id; });
    whenSignedIn(function () {
      showJobPostForm();
      if (d) pickOption(document.getElementById('pj-garment'), String(d.product || '').split(' ')[0]);
    });
  };

  // Producer profile → "Request quote" (was undefined).
  window.requestProducerQuote = function (producerId) {
    var p = typeof getProducerById === 'function' ? getProducerById(producerId) : null;
    whenSignedIn(function () {
      showJobPostForm();
      var notes = document.getElementById('pj-notes');
      if (notes && p && !notes.value) notes.value = 'Quote requested from ' + (p.studio || p.name || 'this producer') + '.\n';
    });
  };

  /* ────────────────────────────────────────────────────────────────
     5. Leftovers the old studio code still references
  ──────────────────────────────────────────────────────────────── */
  window.drawTechnicalLabels = window.drawTechnicalLabels || function () {};
  window.checkAdminAccess = function () { updateNav(); };  // called by the dashboard, never defined
  if (typeof window.currentStudio === 'undefined') window.currentStudio = null;
  if (typeof window._autoRotate === 'undefined') window._autoRotate = null;

  // Homepage numbers: bids are private now, so ask the database for totals.
  window.loadHomeStats = function () {
    var sb = getSupabase();
    if (!sb) return;
    sb.rpc('plus_stats').then(function (r) {
      if (r.error || !r.data) return;
      var set = function (id, v) { var el = document.getElementById(id); if (el) el.textContent = v; };
      set('home-stat-jobs', r.data.open_jobs);
      set('home-stat-bids', r.data.bids);
      var listed = typeof PRODUCERS !== 'undefined' ? PRODUCERS.filter(function (p) { return p.status === 'active'; }).length : 0;
      set('home-stat-producers', Math.max(listed, r.data.producers || 0));
    });
  };

  /* ────────────────────────────────────────────────────────────────
     6. Realistic garment mockups (mockups.js) in the shop grid,
        the product page and the homepage lineup
  ──────────────────────────────────────────────────────────────── */
  function mock(p) {
    if (!window.PLUSMockup) return '<div class="picon">' + p.icon + '</div>';
    return PLUSMockup.svg(p.id, Object.assign({ label: p.name }, PLUSMockup.looks[p.id] || {}));
  }
  if (typeof products !== 'undefined') {
    window.renderGrid = function (cat) {
      var g = document.getElementById('pgrid'); if (!g) return; g.innerHTML = '';
      products.filter(function (p) { return cat === 'all' || p.cat === cat; }).forEach(function (p) {
        var c = document.createElement('div'); c.className = 'pcard';
        c.innerHTML = '<div class="pthumb"><div class="pmock">' + mock(p) + '</div><div class="povl"><div class="pcta">Customize</div></div></div>' +
          '<div class="pbody"><div class="pcat">' + p.cat + '</div><div class="pname">' + p.name + '</div><div class="pprice">From <strong>' + p.price + '</strong></div></div>';
        c.onclick = function () { openDetail(p); }; g.appendChild(c);
      });
    };
    var _openDetail = window.openDetail;
    window.openDetail = function (p) {
      _openDetail(p);
      var d = document.getElementById('d-icon'); if (d) d.innerHTML = mock(p);
    };
    var lineup = document.getElementById('hx-lineup');
    if (lineup) {
      lineup.innerHTML = ['tshirt', 'hoodie', 'jacket', 'hat', 'bag', 'dress'].map(function (id, i) {
        var p = products.find(function (x) { return x.id === id; });
        return p ? '<div class="hx-tile" data-id="' + id + '"><span class="hx-tile-sku">SKU_0' + (i + 1) + '</span><span class="hx-tile-go">DESIGN →</span>' +
          '<div class="hx-tile-img">' + mock(p) + '</div><div class="hx-tile-meta"><span>' + p.name + '</span><span>FROM ' + p.price + '</span></div></div>' : '';
      }).join('');
      lineup.onclick = function (e) {
        var t = e.target.closest('.hx-tile'); if (!t) return;
        var p = products.find(function (x) { return x.id === t.dataset.id; }); if (p) openDetail(p);
      };
    }
    if (document.getElementById('pgrid')) renderGrid('all');
  }

  /* ── start ── */
  updateNav();
  syncSession();
  var sb = getSupabase();
  if (sb) sb.auth.onAuthStateChange(function (event) {
    if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') setTimeout(syncSession, 0);
  });
  loadHomeStats();
})();
