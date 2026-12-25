/* P.L.U.S. trust & clarity
   • Confirmation screens: job posted, bid sent, bid accepted (contract) with next steps
   • "Your projects": a creator's real jobs + bids from the database, verified first, Accept
   • Verified by the P.L.U.S. Institute Board: directory, profiles, bids, dashboards, admin switch
   • Clear Creator / Producer choice when opening an account
   • Site footer + Privacy Policy + updated Terms                                              */
(function () {
  'use strict';

  // Turn on once the notify-marketplace emails are set up (README step 11).
  var MARKETPLACE_EMAILS = false;

  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var sb = function () { try { return getSupabase(); } catch (e) { return null; } };
  var me = function () { try { return currentUser; } catch (e) { return null; } };
  var toast = function (m) { try { showToast(m); } catch (e) {} };
  var ref = function (p, id) { return p + '-' + String(id || '').replace(/-/g, '').slice(0, 6).toUpperCase(); };
  var money = function (n, cur) {
    var v = Number(n); if (!isFinite(v)) return '—';
    try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: cur || 'USD' }).format(v); } catch (e) { return '$' + v.toFixed(2); }
  };
  var BOARD = 'Verified by the P.L.U.S. Institute Board';
  var badge = function (small) { return '<span class="tr-vbadge' + (small ? ' sm' : '') + '" title="' + BOARD + '">✓ VERIFIED</span>'; };

  /* ── confirmation screens ─────────────────────────────────────────── */
  function overlay(html) {
    var old = document.getElementById('tr-confirm'); if (old) old.remove();
    var o = document.createElement('div');
    o.id = 'tr-confirm'; o.className = 'tr-overlay'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-modal', 'true');
    o.innerHTML = '<div class="tr-sheet"><button class="tr-x" aria-label="Close" onclick="plusTrustClose()">✕</button>' + html + '</div>';
    o.addEventListener('click', function (e) { if (e.target === o) plusTrustClose(); });
    document.body.appendChild(o); document.body.style.overflow = 'hidden';
    var b = o.querySelector('.tr-btn'); if (b) b.focus();
  }
  window.plusTrustClose = function () { var o = document.getElementById('tr-confirm'); if (o) o.remove(); document.body.style.overflow = ''; };
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && document.getElementById('tr-confirm')) plusTrustClose(); });
  var steps = function (items) {
    return '<div class="tr-next"><div class="tr-k">// WHAT HAPPENS NEXT</div><ol>' + items.map(function (s) { return '<li>' + s + '</li>'; }).join('') + '</ol></div>';
  };
  var dl = function (rows) {
    return '<dl class="tr-dl">' + rows.filter(function (r) { return r[1] !== '' && r[1] != null; }).map(function (r) { return '<div><dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd></div>'; }).join('') + '</dl>';
  };

  window.plusJobPosted = function (job, body) {
    var row = Array.isArray(body) ? body[0] : body;
    var id = row && row.id; job = job || {};
    overlay(
      '<div class="tr-k">// JOB POSTED' + (id ? ' · ' + ref('JOB', id) : '') + '</div>' +
      '<h2 class="tr-h">Your project is live.</h2>' +
      '<p class="tr-p">Verified producers can see it now and start sending bids.' +
        (MARKETPLACE_EMAILS && job.customer_email ? ' We sent a confirmation to <b>' + esc(job.customer_email) + '</b>.' : '') + '</p>' +
      dl([['Garment', job.garment], ['Quantity', job.qty ? job.qty + ' units' : ''], ['Method', job.method], ['Timeline', job.timeline], ['Color', job.color_name || '']]) +
      steps([
        'Verified producers review it. Most bids arrive within <b>24–48 hours</b>.',
        MARKETPLACE_EMAILS ? 'We email you every time a bid comes in.' : 'Bids show up in <b>Dashboard → Job Board → Your projects</b>.',
        'Compare price, turnaround and the <b>✓ Verified</b> badge. Accept the one you like.',
        'Pay the 50% deposit securely (card or tokens) and production starts.'
      ]) +
      '<div class="tr-btns"><button class="tr-btn" onclick="plusTrustClose();plusOpenMyProjects()">See my projects →</button>' +
      '<button class="tr-btn ghost" onclick="plusTrustClose();showPage(\'jobs\')">View the job board</button></div>'
    );
  };

  window.plusBidSent = function (bid) {
    bid = bid || {};
    overlay(
      '<div class="tr-k">// BID SENT</div><h2 class="tr-h">Your bid is in.</h2>' +
      '<p class="tr-p">The client has been notified.' + (MARKETPLACE_EMAILS && bid.producer_contact ? ' We\'ll email <b>' + esc(bid.producer_contact) + '</b> the moment they accept.' : '') + '</p>' +
      dl([['Price', bid.price_per_unit ? money(bid.price_per_unit) + ' / unit' : ''], ['Turnaround', bid.turnaround_days ? bid.turnaround_days + ' days' : '']]) +
      steps([
        'The client compares bids. <b>Verified producers are shown first</b>' + (me() && me().verified_at ? ' (that\'s you ✓).' : ': <a href="#" onclick="plusTrustClose();showPage(\'apply\');return false">get verified</a>.'),
        'If they accept, you both get the contract' + (MARKETPLACE_EMAILS ? ' by email' : ' in your dashboard') + '.',
        'Start production once the 50% deposit is paid. P.L.U.S. collects it for you.'
      ]) +
      '<div class="tr-btns"><button class="tr-btn" onclick="plusTrustClose();showPage(\'jobs\')">Back to the job board →</button></div>'
    );
  };

  // Bid accepted: add next steps + Pay deposit to the existing contract window.
  function hookContract() {
    if (typeof window.showContractModal !== 'function' || window.showContractModal.__tr) return;
    var orig = window.showContractModal;
    window.showContractModal = function (c) {
      orig.apply(this, arguments);
      var box = document.querySelector('#contract-modal > div'); if (!box || !c) return;
      var cur = c.currency || 'USD';
      var extra = document.createElement('div');
      extra.className = 'tr-contract-next';
      extra.innerHTML = steps([
        'Pay the <b>' + esc(money(c.deposit_amount, cur)) + '</b> deposit (card or tokens).',
        esc(c.producer_name || 'Your producer') + ' starts production once it clears' + (MARKETPLACE_EMAILS ? ': you both get an email' : '') + '.',
        'Pay the balance when it\'s finished. Track it all in <b>Dashboard → Orders</b>.'
      ]) + (c.id && typeof window.plusOpenPay === 'function' && !/pay deposit/i.test(box.textContent)
        ? '<div class="tr-btns"><button class="tr-btn" onclick="document.getElementById(\'contract-modal\').remove();plusOpenPay(\'' + esc(c.id) + '\',\'deposit\')">Pay deposit ' + esc(money(c.deposit_amount, cur)) + ' →</button></div>' : '') +
        (c.id && window.plusOpenPO ? '<div class="tr-btns"><button class="tr-btn ghost" onclick="plusOpenPO(\'' + esc(c.id) + '\')">View purchase order ' + esc(window.plusPONumber ? plusPONumber(c.id) : '') + ' ↓</button></div>' : '');
      box.appendChild(extra);
    };
    window.showContractModal.__tr = true;
  }

  /* ── Your projects (creator's real jobs + bids) ──────────────────── */
  var verifiedIds = {};
  async function loadVerified(ids) {
    ids = ids.filter(function (i) { return i && !(i in verifiedIds); });
    if (!ids.length || !sb()) return;
    var r = await sb().rpc('plus_verified_ids', { p_ids: ids });
    ids.forEach(function (i) { verifiedIds[i] = false; });
    (r.data || []).forEach(function (row) { verifiedIds[typeof row === 'string' ? row : row.plus_verified_ids || row.id] = true; });
  }

  async function renderMyProjects() {
    var el = document.getElementById('creator-jobs-list'); if (!el) return;
    var u = me(), c = sb();
    if (!u || !u.id || !c) return;
    el.innerHTML = '<div class="tr-empty">Loading your projects…</div>';
    var em = String(u.email || '').toLowerCase().replace(/[(),"]/g, '');
    var jr = await c.from('jobs').select('*').or('creator_id.eq.' + u.id + (em ? ',customer_email.eq.' + em : '')).order('posted_at', { ascending: false }).limit(50);
    var jobs = (jr.data || []).filter(function (j) { return j.status !== 'cancelled'; });
    if (!jobs.length) {
      el.innerHTML = '<div class="tr-empty"><b>No projects yet.</b><span>Post one and verified producers will start bidding.</span>' +
        '<button class="tr-btn" onclick="requireAuthThenPost()">+ Start a project</button></div>';
      return;
    }
    var br = await c.from('bids').select('*').in('job_id', jobs.map(function (j) { return j.id; })).order('submitted_at', { ascending: true });
    var bids = br.data || [];
    await loadVerified(bids.map(function (b) { return b.bidder_id; }));
    el.innerHTML = jobs.map(function (j) {
      var jb = bids.filter(function (b) { return b.job_id === j.id; }).sort(function (a, b) {
        return (verifiedIds[b.bidder_id] ? 1 : 0) - (verifiedIds[a.bidder_id] ? 1 : 0) || Number(a.price_per_unit) - Number(b.price_per_unit);
      });
      var open = j.status === 'open';
      var status = { open: 'Taking bids', accepted: 'Bid accepted', in_production: 'In production', complete: 'Complete' }[j.status] || j.status;
      return '<div class="tr-proj">' +
        '<div class="tr-proj-top"><div><div class="tr-k">' + esc(ref('JOB', j.id)) + ' · ' + esc(String(j.posted_at || '').slice(0, 10)) + '</div>' +
          '<div class="tr-proj-t">' + esc(j.garment || 'Project') + ' × ' + esc(j.qty || '') + '</div>' +
          '<div class="tr-proj-m">' + esc([j.method, j.timeline, j.color_name].filter(Boolean).join(' · ')) + '</div></div>' +
          '<span class="tr-status s-' + esc(j.status) + '">' + esc(status) + '</span></div>' +
        (jb.length ? '<div class="tr-bids"><div class="tr-k">' + jb.length + ' BID' + (jb.length === 1 ? '' : 'S') + (jb.some(function (b) { return verifiedIds[b.bidder_id]; }) ? ' · VERIFIED FIRST' : '') + '</div>' +
          jb.map(function (b) {
            var v = verifiedIds[b.bidder_id], total = Number(b.price_per_unit) * Number(j.qty || 0);
            var accepted = j.accepted_bid_id === b.id || b.status === 'accepted';
            return '<div class="tr-bid' + (accepted ? ' won' : '') + '">' +
              '<div class="tr-bid-who"><b>' + esc(b.producer_name || 'Producer') + '</b> ' + (v ? badge(true) : '<span class="tr-unv">Not yet verified</span>') +
                (b.note ? '<i>“' + esc(String(b.note).slice(0, 240)) + '”</i>' : '') + '</div>' +
              '<div class="tr-bid-num"><b>' + esc(money(b.price_per_unit, j.currency)) + '</b><span>/ unit</span></div>' +
              '<div class="tr-bid-num"><b>' + esc(isFinite(total) && total ? money(total, j.currency) : '—') + '</b><span>total</span></div>' +
              '<div class="tr-bid-num"><b>' + esc(b.turnaround_days ? b.turnaround_days + 'd' : '—') + '</b><span>turnaround</span></div>' +
              (accepted ? '<span class="tr-status s-accepted">Accepted</span>'
                : open ? '<button class="tr-btn sm" data-bid="' + esc(b.id) + '" data-job="' + esc(j.id) + '" onclick="plusAcceptBid(this)">Accept</button>' : '') +
            '</div>';
          }).join('') + '</div>'
          : '<div class="tr-nobids">' + (open ? 'No bids yet. Verified producers usually respond within 24–48 hours.' : 'No bids.') + '</div>') +
        (open ? '<div class="tr-proj-foot"><button class="tr-link" data-job="' + esc(j.id) + '" onclick="plusCancelJob(this)">Close this project</button></div>' : '') +
      '</div>';
    }).join('');
    window.__trProjects = { jobs: jobs, bids: bids };
  }
  window.plusRenderMyProjects = renderMyProjects;

  window.plusAcceptBid = function (btn) {
    var d = window.__trProjects || { jobs: [], bids: [] };
    var b = d.bids.find(function (x) { return x.id === btn.dataset.bid; }), j = d.jobs.find(function (x) { return x.id === btn.dataset.job; });
    if (!b || !j || typeof window.acceptBid !== 'function') return;
    Promise.resolve(window.acceptBid(b.id, j.id, b.producer_name || 'Producer', b.producer_contact || '', b.price_per_unit, j.qty, j.garment || '', j.method || ''))
      .then(function () { setTimeout(renderMyProjects, 600); });
  };
  window.plusCancelJob = async function (btn) {
    if (!confirm('Close this project? Producers will no longer be able to bid.')) return;
    var r = await sb().from('jobs').update({ status: 'cancelled' }).eq('id', btn.dataset.job);
    if (r.error) { toast('Could not close it: ' + r.error.message); return; }
    toast('Project closed.'); renderMyProjects();
  };
  window.plusOpenMyProjects = function () {
    showPage('profile');
    setTimeout(function () {
      var u = me();
      if (u && u.role === 'producer') return;
      if (typeof showCreatorTab === 'function') showCreatorTab('jobs');
      var el = document.getElementById('creator-jobs-list'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 250);
  };

  function hookCreatorTabs() {
    if (typeof window.showCreatorTab === 'function' && !window.showCreatorTab.__tr) {
      var o = window.showCreatorTab;
      window.showCreatorTab = function (tab) { var r = o.apply(this, arguments); if (tab === 'jobs') renderMyProjects(); return r; };
      window.showCreatorTab.__tr = true;
    }
    window.renderCreatorJobsList = renderMyProjects;
    var lbl = document.querySelector('#creator-tab-jobs .eyebrow[style*="margin-bottom:1rem"]');
    if (lbl && /active jobs/i.test(lbl.textContent)) lbl.textContent = 'Your projects & bids';
  }

  /* ── Verified producers ───────────────────────────────────────────── */
  var dbLoaded = false;
  async function loadVerifiedProducers() {
    if (dbLoaded || !sb() || typeof PRODUCERS === 'undefined') return;
    dbLoaded = true;
    var r = await sb().rpc('plus_verified_producers');
    (r.data || []).forEach(function (u) {
      if (PRODUCERS.some(function (p) { return p.id === 'u_' + u.id; })) return;
      var services = Array.isArray(u.services) ? u.services.map(String) : (u.specialty ? [u.specialty] : []);
      PRODUCERS.push({
        id: 'u_' + u.id, userId: u.id,
        name: esc(u.studio || u.name || 'Producer'), location: esc(u.location || ''), country: '',
        specialty: esc(u.specialty || ''), services: services.map(esc).slice(0, 8),
        minQty: null, maxQty: null, turnaround: null, priceRange: '', currency: 'USD',
        rating: 0, completedJobs: u.completed_jobs || 0, status: u.is_accepting === false ? 'busy' : 'active',
        notes: esc(u.bio || ''), contact: '', verified: true, verifiedAt: u.verified_at
      });
    });
    PRODUCERS.sort(function (a, b) { return (b.verified ? 1 : 0) - (a.verified ? 1 : 0); });
    try { if (document.getElementById('page-producers').classList.contains('active')) pdRender(); } catch (e) {}
    var cnt = document.getElementById('jobs-count-producers');
    if (cnt) cnt.textContent = PRODUCERS.filter(function (p) { return p.verified; }).length;
  }

  function producersBanner() {
    var page = document.getElementById('page-producers');
    if (!page || document.getElementById('tr-board')) return;
    var search = document.getElementById('pd-search');
    var filters = search ? search.closest('div[style*="flex-wrap"]') : null;
    var el = document.createElement('div');
    el.id = 'tr-board'; el.className = 'tr-board';
    el.innerHTML =
      '<div class="tr-board-head"><span class="tr-vbadge">✓ VERIFIED</span><div><b>' + BOARD + '</b>' +
        '<span>We only work with quality producers. Every studio with the badge was reviewed by our board before it could take P.L.U.S. jobs.</span></div></div>' +
      '<div class="tr-board-grid">' +
        '<div><i>01</i><b>Portfolio review</b><span>Real finished work, checked for construction and print quality.</span></div>' +
        '<div><i>02</i><b>Sample check</b><span>A test piece or recent production run, reviewed in person or on video.</span></div>' +
        '<div><i>03</i><b>Business check</b><span>A real studio with a contact, location and capacity we confirmed.</span></div>' +
        '<div><i>04</i><b>Ongoing standards</b><span>On-time delivery and client feedback. The badge can be removed.</span></div>' +
      '</div>' +
      '<div class="tr-board-foot">Run a studio? <button class="tr-link" onclick="showPage(\'apply\')">Apply to get verified →</button></div>';
    if (filters) filters.parentNode.insertBefore(el, filters); else page.firstElementChild.appendChild(el);
  }

  // Directory: verified producers always first, then the chosen sort.
  function hookDirectory() {
    if (typeof window.pdRender !== 'function' || window.pdRender.__tr) return;
    window.pdRender = function () {
      var grid = document.getElementById('pd-grid'), empty = document.getElementById('pd-empty'), countEl = document.getElementById('pd-count');
      if (!grid || typeof PRODUCERS === 'undefined') return;
      var q = (document.getElementById('pd-search').value || '').toLowerCase();
      var spec = document.getElementById('pd-specialty').value, sort = document.getElementById('pd-sort').value;
      var list = PRODUCERS.filter(function (p) {
        if (q && !((p.name || '').toLowerCase().includes(q) || (p.location || '').toLowerCase().includes(q))) return false;
        if (spec && !(p.services || []).some(function (s) { return String(s).toLowerCase() === spec.toLowerCase(); }) && String(p.specialty || '').toLowerCase() !== spec.toLowerCase()) return false;
        return true;
      });
      var by = { rating: function (a, b) { return (b.rating || 0) - (a.rating || 0); }, turnaround: function (a, b) { return (a.turnaround || 999) - (b.turnaround || 999); }, name: function (a, b) { return String(a.name).localeCompare(String(b.name)); } }[sort] || function () { return 0; };
      list.sort(function (a, b) { return (b.verified ? 1 : 0) - (a.verified ? 1 : 0) || by(a, b); });
      var nv = list.filter(function (p) { return p.verified; }).length;
      if (countEl) countEl.textContent = list.length + ' producer' + (list.length !== 1 ? 's' : '') + (nv ? ' · ' + nv + ' verified' : '');
      if (!list.length) { grid.innerHTML = ''; if (empty) empty.style.display = 'block'; return; }
      if (empty) empty.style.display = 'none';
      grid.innerHTML = list.map(pdRenderCard).join('');
    };
    window.pdRender.__tr = true;
  }

  function hookProfile() {
    if (typeof window.openProducerProfile !== 'function' || window.openProducerProfile.__tr) return;
    var o = window.openProducerProfile;
    window.openProducerProfile = function (id) {
      var r = o.apply(this, arguments);
      var p = typeof getProducerById === 'function' ? getProducerById(id) : null;
      var box = document.getElementById('pp-content');
      if (p && p.verified && box && !box.querySelector('.tr-board-line')) {
        box.querySelectorAll('span').forEach(function (s) { if (/^\s*✓ Verified\s*$/.test(s.textContent)) s.outerHTML = badge(); });
        var line = document.createElement('div');
        line.className = 'tr-board-line';
        line.innerHTML = '✓ <b>' + BOARD + '</b>: portfolio, sample and business checked' + (p.verifiedAt ? ' · since ' + esc(new Date(p.verifiedAt).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })) : '') + '.';
        box.insertBefore(line, box.children[1] || null);
      }
      return r;
    };
    window.openProducerProfile.__tr = true;
  }

  // Producer dashboard: real badge, or a nudge to get verified.
  function hookProducerDash() {
    if (typeof window.showProducerDashboard !== 'function' || window.showProducerDashboard.__tr) return;
    var o = window.showProducerDashboard;
    window.showProducerDashboard = function () {
      var r = o.apply(this, arguments);
      var b = document.getElementById('pr-verified-badge'), u = me();
      if (b && u) {
        if (u.verified_at) {
          b.style.display = 'inline-flex'; b.onclick = null; b.style.cursor = '';
          b.innerHTML = '<span style="font-size:10px;color:var(--green);font-family:var(--fm);letter-spacing:.1em;">✓ VERIFIED · P.L.U.S. BOARD</span>';
        } else {
          b.style.display = 'inline-flex'; b.style.cursor = 'pointer'; b.onclick = function () { showPage('apply'); };
          b.style.background = 'transparent'; b.style.borderColor = 'var(--border2)';
          b.innerHTML = '<span style="font-size:10px;color:var(--muted);font-family:var(--fm);letter-spacing:.1em;">NOT VERIFIED YET · APPLY →</span>';
        }
      }
      return r;
    };
    window.showProducerDashboard.__tr = true;
  }

  // ADMIN → PRODUCERS: verify / un-verify real accounts.
  function hookAdminProducers() {
    if (typeof window.adminLoadProducers !== 'function' || window.adminLoadProducers.__tr) return;
    var o = window.adminLoadProducers;
    window.adminLoadProducers = async function () {
      o.apply(this, arguments);
      var el = document.getElementById('admin-producers-list'); if (!el || !sb()) return;
      var host = document.getElementById('tr-admin-prod');
      if (!host) { host = document.createElement('div'); host.id = 'tr-admin-prod'; el.parentNode.insertBefore(host, el); }
      host.innerHTML = '<div class="tr-empty">Loading producer accounts…</div>';
      var r = await sb().from('users').select('id,name,email,studio,specialty,location,role,verified_at,verified_note,completed_jobs').in('role', ['producer']).order('created_at', { ascending: false }).limit(300);
      var rows = r.data || [];
      host.innerHTML = '<div class="tr-k" style="margin:0 0 .75rem">// PRODUCER ACCOUNTS · ' + rows.filter(function (u) { return u.verified_at; }).length + ' VERIFIED OF ' + rows.length + '</div>' +
        '<p class="tr-p" style="font-size:13px">Verifying puts a producer in the public directory with the <b>✓ Verified</b> badge and moves their bids to the top. Approving an application does this automatically.</p>' +
        (rows.length ? rows.map(function (u) {
          return '<div class="tr-arow"><div><b>' + esc(u.studio || u.name || u.email) + '</b> ' + (u.verified_at ? badge(true) : '') +
            '<span>' + esc([u.email, u.specialty, u.location].filter(Boolean).join(' · ')) + '</span>' +
            (u.verified_at ? '<span>Verified ' + esc(new Date(u.verified_at).toLocaleDateString()) + (u.verified_note ? ' · ' + esc(u.verified_note) : '') + '</span>' : '') + '</div>' +
            '<button class="tr-btn sm' + (u.verified_at ? ' ghost' : '') + '" data-id="' + esc(u.id) + '" data-on="' + (u.verified_at ? '0' : '1') + '" onclick="plusAdminVerify(this)">' + (u.verified_at ? 'Remove badge' : '✓ Verify') + '</button></div>';
        }).join('') : '<div class="tr-empty">No producer accounts yet.</div>') +
        '<div class="tr-k" style="margin:1.5rem 0 .75rem">// LISTED IN THE SITE CODE</div>';
    };
    window.adminLoadProducers.__tr = true;
  }
  window.plusAdminVerify = async function (btn) {
    var on = btn.dataset.on === '1', note = null;
    if (on) { note = prompt('Board note (optional), e.g. "Portfolio + sample reviewed Dec 2026":', ''); if (note === null) return; }
    else if (!confirm('Remove the verified badge from this producer?')) return;
    btn.disabled = true;
    var r = await sb().rpc('plus_set_verified', { p_user: btn.dataset.id, p_on: on, p_note: note });
    if (r.error) { btn.disabled = false; toast(r.error.message); return; }
    toast(on ? 'Verified ✓' : 'Badge removed'); dbLoaded = false;
    window.adminLoadProducers();
  };

  /* ── Clear roles when opening an account ─────────────────────────── */
  var ROLE = {
    creator: { icon: '✦', name: 'Creator', tag: 'Be your own brand.', who: 'Designers, artists, brands, musicians, anyone with an idea.',
      can: ['Design in the Studio or upload your art', 'Post projects and get bids', 'Hire verified producers, pay safely', 'Sell your graphics'] },
    producer: { icon: '⚙', name: 'Producer', tag: 'Make it for them.', who: 'Print shops, sewing studios, embroiderers, pattern makers.',
      can: ['Bid on real production jobs', 'Get paid through P.L.U.S.', 'Show your work in the directory', 'Get the ✓ Verified badge'] }
  };
  function roleCards() {
    [['role-creator', 'creator'], ['role-producer', 'producer'], ['role-pick-creator', 'creator'], ['role-pick-producer', 'producer']].forEach(function (x) {
      var el = document.getElementById(x[0]); if (!el || el.dataset.tr) return;
      var r = ROLE[x[1]];
      el.dataset.tr = '1'; el.classList.add('tr-role');
      el.innerHTML = '<div class="role-icon">' + r.icon + '</div><div class="role-name">' + r.name + '</div>' +
        '<div class="tr-role-tag">' + r.tag + '</div><div class="tr-role-who">' + r.who + '</div>' +
        '<ul class="tr-role-can">' + r.can.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul>';
    });
    document.querySelectorAll('#auth-signup-view .auth-sub').forEach(function (s) { s.textContent = 'How will you use P.L.U.S.?'; });
    ['role-producer', 'role-pick-producer'].forEach(function (id) {
      var card = document.getElementById(id); if (!card) return;
      var grid = card.parentNode;
      if (grid && !grid.nextElementSibling?.classList?.contains('tr-role-note')) {
        var n = document.createElement('div'); n.className = 'tr-role-note';
        n.innerHTML = 'Not sure? Start as a <b>Creator</b>. You can switch to Producer later in your dashboard. Producers get the ✓ Verified badge after our board reviews their work.';
        grid.parentNode.insertBefore(n, grid.nextSibling);
      }
    });
  }

  /* "By continuing you agree to…" under sign-up and job posting */
  window.plusOpenLegal = function (id, closeFn) {
    try { if (closeFn && typeof window[closeFn] === 'function') window[closeFn](); } catch (e) {}
    showPage(id); window.scrollTo(0, 0);
  };
  function agreeLines() {
    [['m-btn', 'closeModal', 'By continuing you agree to our'], ['pj-submit-btn', 'closePostJob', 'By posting you agree to our']].forEach(function (x) {
      var btn = document.getElementById(x[0]);
      if (!btn || document.getElementById(x[0] + '-agree')) return;
      var d = document.createElement('div');
      d.id = x[0] + '-agree'; d.className = 'tr-agree';
      d.innerHTML = x[2] + ' <a href="#" onclick="plusOpenLegal(\'terms\',\'' + x[1] + '\');return false">Terms of Service</a> and <a href="#" onclick="plusOpenLegal(\'privacy\',\'' + x[1] + '\');return false">Privacy Policy</a>.';
      btn.insertAdjacentElement('afterend', d);
    });
  }

  /* ── Footer, Privacy, Terms ───────────────────────────────────────── */
  var CONTACT = 'info@peoplelikeus.studio';
  var UPDATED = 'December 2026';
  function legalPage(id, title, sections) {
    return '<div class="tr-legal"><div class="tr-k">// LEGAL</div><h1 class="tr-legal-h">' + title + '</h1>' +
      '<p class="tr-legal-date">Last updated: ' + UPDATED + ' · PeopleLikeUsStudios™ · Hollywood, CA</p>' +
      '<nav class="tr-legal-toc">' + sections.map(function (s, i) { return '<a href="#' + id + '-' + i + '" onclick="document.getElementById(\'' + id + '-' + i + '\').scrollIntoView({behavior:\'smooth\'});return false">' + (i + 1) + '. ' + s[0] + '</a>'; }).join('') + '</nav>' +
      sections.map(function (s, i) { return '<section id="' + id + '-' + i + '"><h2>' + (i + 1) + '. ' + s[0] + '</h2>' + s[1] + '</section>'; }).join('') +
      '<div class="tr-legal-foot">Questions? <a href="mailto:' + CONTACT + '">' + CONTACT + '</a></div></div>';
  }
  var TERMS = [
    ['Who we are', '<p>PeopleLikeUsStudios™ ("P.L.U.S.", "we") runs a marketplace that connects people who design clothing ("Creators") with studios that make it ("Producers"), plus tools to design, request quotes and pay. By creating an account or using the site you agree to these Terms and our <a href="#" onclick="showPage(\'privacy\');return false">Privacy Policy</a>.</p>'],
    ['Accounts', '<p>You must be at least 18 (or have a parent or guardian\'s permission) and give accurate information. Keep your password safe; you\'re responsible for activity on your account. You can be a Creator, a Producer, or switch later. We may suspend accounts that break these Terms.</p>'],
    ['Projects, bids and contracts', '<p>Creators post projects; Producers bid. When a Creator accepts a bid, a contract is created between the Creator and the Producer for the garment, quantity, method, price and timeline shown. P.L.U.S. provides the platform and payment collection; the Producer is responsible for making the order as agreed, and the Creator for providing accurate specs and artwork.</p>'],
    ['Asset Store', '<p>Design assets in the Asset Store are made and sold by P.L.U.S. When you buy one, you may use it in your own designs and products, including products you sell. You may not resell, share or give away the files themselves, or claim them as your own design. Prices include no service fee. Because files can be downloaded right away, purchases are final once the file has been downloaded, unless the file is faulty or the law requires otherwise.</p>'],
    ['Service fee', '<p>P.L.U.S. adds a service fee of 5% to each production payment (deposits and balances for marketplace orders and studio quotes), whether you pay by card or with tokens. The fee is shown as its own line before you pay. Producers receive their full quoted price. Buying tokens has no service fee; the fee applies when tokens are spent on production. Service fees are not refundable once production has started, unless the law requires otherwise.</p>'],
    ['Verified producers', '<p>The <b>✓ Verified</b> badge means our P.L.U.S. Institute Board reviewed a Producer\'s portfolio, a sample or recent work, and business details. It is a quality signal, not a guarantee. We may remove the badge at any time, for example after missed deadlines, poor quality or complaints.</p>'],
    ['Payments', '<p>Orders require a 50% deposit before production starts and the balance when the order is finished, unless the contract says otherwise. Payments are processed by Stripe; we don\'t store card numbers. Prices come from the accepted bid. Taxes and shipping are shown where they apply.</p>'],
    ['Cancellations and refunds', '<p>Cancel before production starts for a full refund of your deposit. Once production has started, the deposit covers materials and labor already used and is generally not refundable. If an order arrives materially different from the agreed spec, contact us within 14 days with photos and we\'ll work with both sides on a remake, partial refund or refund.</p>'],
    ['P.L.U.S. Tokens', '<p>1 token equals US $0.10 of credit on P.L.U.S. (10 tokens = $1). Packs of $50 or more include bonus tokens (5% at $50, 10% at $100, 15% at $250 and up); bonus tokens work like any other tokens. Tokens can pay deposits and balances and can be sent as gifts. They don\'t expire, have no cash value and can\'t be exchanged for cash, except where the law requires (for example, California gift balances under $10 can be cashed out on request). Unclaimed gifts can be cancelled by the sender and the tokens return to them. Lost or stolen gift codes can\'t be replaced once claimed.</p>'],
    ['Your designs and uploads', '<p>You keep ownership of your designs. You give P.L.U.S. and the Producer you hire a limited license to use your files only to quote, produce and show you your order. You confirm you have the rights to everything you upload. Don\'t upload anything that infringes someone else\'s trademark or copyright, or that is illegal or hateful. We may remove it.</p>'],
    ['Producer portfolios', '<p>Producers may show finished work in their profile only with the Creator\'s permission. Creators can say no.</p>'],
    ['Fair use of the platform', '<p>Don\'t take a deal off the platform to avoid fees once you met through P.L.U.S., don\'t scrape or attack the site, and don\'t impersonate anyone. Keep messages respectful.</p>'],
    ['Liability', '<p>The platform is provided "as is". To the extent the law allows, P.L.U.S. isn\'t liable for indirect or consequential losses, and our total liability for any claim is limited to the fees we received for the order involved.</p>'],
    ['Disputes and changes', '<p>Contact us first and we\'ll try to sort it out. These Terms are governed by the laws of California, USA. We may update these Terms; we\'ll change the date above and tell you about big changes.</p>']
  ];
  var PRIVACY = [
    ['What we collect', '<p><b>Account:</b> name, email, password (stored encrypted by our login provider), role, and the profile details you add (studio, specialty, location, Instagram).<br><b>Projects and orders:</b> what you post, bids, contracts, messages, and files you upload (artwork, reference photos).<br><b>Payments:</b> handled by Stripe. We see the amount, status and the last details Stripe shares; we never see or store your full card number.<br><b>Usage:</b> basic technical data like browser type and pages visited, to keep the site working and secure.</p>'],
    ['How we use it', '<p>To run your account, show your projects to Producers, send you confirmations and updates about your projects and orders, process payments and tokens, review Producers for verification, prevent fraud, and improve P.L.U.S. We don\'t sell your personal information.</p>'],
    ['Who sees what', '<p><b>Public:</b> job details you post (garment, quantity, method, timeline, notes) and verified Producer profiles.<br><b>The other side of a deal:</b> when you bid or accept a bid, the Creator and Producer see each other\'s name and contact so they can work together.<br><b>Private:</b> uploaded request files are stored privately and only you and our team can open them.<br><b>Service providers:</b> Supabase (database, login, file storage), Stripe (payments), Netlify (hosting) and our email provider, only to run the service; and Meta, for ad measurement as described below.</p>'],
    ['Emails', '<p>We send emails you need: account confirmation, project and order updates, receipts and gift notifications. If we ever send marketing emails, every one will have an unsubscribe link.</p>'],
    ['Cookies, pixels and local storage', '<p>We use your browser\'s storage to keep you signed in and to save drafts (like your Design Studio work and request form). We also use the <b>Meta Pixel</b> (Facebook/Instagram) to measure how our ads perform and to show P.L.U.S. ads to people who visited the site. It records page visits and actions like signing up, and Meta may combine that with what it knows about your Meta account. <b>You can turn this off</b> with the <a href="#" onclick="plusPrivacyOptOut();return false">Do not sell or share my info</a> switch below or in the footer; we also switch it off automatically when your browser sends a Global Privacy Control signal.</p><p id="tr-optout-state" style="margin-top:.75rem"></p>'],
    ['Keeping it safe', '<p>Data is encrypted in transit, access is limited by database rules so people can only see what they\'re allowed to, and payment details stay with Stripe. No system is perfect; tell us right away if you think your account was accessed.</p>'],
    ['Your choices and rights', '<p>You can view and edit your profile at any time, and ask us for a copy of your data or to delete your account by emailing <a href="mailto:' + CONTACT + '">' + CONTACT + '</a>. California residents have rights under the CCPA/CPRA, including to know, delete, correct and opt out of the sale or sharing of personal information (we don\'t sell your information; using the Meta Pixel for ads may count as \"sharing\" under California law, and you can opt out at any time with the switch above). We won\'t treat you differently for using these rights.</p>'],
    ['How long we keep it', '<p>While your account is open, and afterwards only as long as needed for orders, accounting, tax and legal reasons.</p>'],
    ['Children', '<p>P.L.U.S. isn\'t for children under 13 and we don\'t knowingly collect their information.</p>'],
    ['Changes', '<p>If we change this policy we\'ll update the date above, and tell you about important changes by email or on the site.</p>']
  ];

  window.plusPrivacyOptOut = function () {
    try { localStorage.setItem('plus_no_tracking', '1'); } catch (e) {}
    try { if (window.fbq) fbq('consent', 'revoke'); } catch (e) {}
    toast('Done. We won\'t use the Meta Pixel on this browser.');
    optOutState();
  };
  window.plusPrivacyOptIn = function () { try { localStorage.removeItem('plus_no_tracking'); } catch (e) {} optOutState(); toast('Ad measurement back on for this browser.'); };
  function optOutState() {
    var el = document.getElementById('tr-optout-state'); if (!el) return;
    var off = false; try { off = !!(navigator.globalPrivacyControl || localStorage.getItem('plus_no_tracking')); } catch (e) {}
    el.innerHTML = off ? '<b>Status on this browser: off.</b> The Meta Pixel doesn\'t run. <a href="#" onclick="plusPrivacyOptIn();return false">Turn back on</a>'
      : '<b>Status on this browser: on.</b> <button class="tr-btn sm" onclick="plusPrivacyOptOut()">Do not sell or share my info</button>';
  }

  function legalPages() {
    var terms = document.getElementById('page-terms');
    if (terms && !terms.dataset.tr) {
      terms.dataset.tr = '1';
      terms.innerHTML = legalPage('terms', 'Terms of Service', TERMS);
    }
    if (!document.getElementById('page-privacy')) {
      var p = document.createElement('div');
      p.className = 'screen'; p.id = 'page-privacy'; p.style.paddingTop = '64px';
      p.innerHTML = legalPage('privacy', 'Privacy Policy', PRIVACY);
      (terms || document.querySelector('.screen')).insertAdjacentElement('afterend', p);
    }
    optOutState();
  }

  function footer() {
    if (document.getElementById('tr-footer')) return;
    var f = document.createElement('footer');
    f.id = 'tr-footer'; f.className = 'tr-footer';
    var a = function (page, label) { return '<a href="#" onclick="showPage(\'' + page + '\');scrollTo(0,0);return false">' + label + '</a>'; };
    f.innerHTML =
      '<div class="tr-foot-in">' +
        '<div class="tr-foot-brand"><img class="tr-foot-logoimg" src="/img/logo-full.png" alt="P.L.U.S. People Like Us Studios. Design / Production / Printing / Direction" width="220" height="164"><p>A community of creators and verified producers. Bring an idea, even an AI design, and get it made. Hollywood, CA.</p>' +
          '<span class="tr-vbadge sm">✓ VERIFIED PRODUCERS</span></div>' +
        '<div><b>Create</b>' + a('studio', 'Design Studio') + '<a href="#" onclick="window.plusOpenRequest?plusOpenRequest():showPage(\'contact\');return false">Get It Made</a>' + a('jobs', 'Job board') + a('tokens', 'Tokens &amp; gifts') + '</div>' +
        '<div><b>Produce</b>' + a('producers', 'Verified producers') + a('apply', 'Apply to get verified') + a('marketplace', 'Asset Store') + '</div>' +
        '<div><b>P.L.U.S.</b>' + a('about', 'About') + a('faq', 'FAQ') + a('contact', 'Contact') + a('terms', 'Terms of Service') + a('privacy', 'Privacy Policy') + '<a href="mailto:' + CONTACT + '">' + CONTACT + '</a></div>' +
      '</div>' +
      '<div class="tr-foot-legal"><span>© ' + new Date().getFullYear() + ' PeopleLikeUsStudios™. All rights reserved.</span>' +
        '<span>' + a('terms', 'Terms of Service') + a('privacy', 'Privacy Policy') + '<a href="#" onclick="showPage(\'privacy\');setTimeout(function(){var e=document.getElementById(\'tr-optout-state\');e&&e.scrollIntoView({block:\'center\'})},50);return false">Your privacy choices</a></span></div>';
    document.body.appendChild(f);
  }
  function footerFor(id) {
    var f = document.getElementById('tr-footer'); if (f) f.style.display = (id === 'studio' || id === 'admin') ? 'none' : '';
  }

  /* ── start ───────────────────────────────────────────────────────── */
  function start() {
    hookContract(); hookCreatorTabs(); hookProfile(); hookDirectory(); hookProducerDash(); hookAdminProducers();
    roleCards(); legalPages(); footer(); producersBanner(); agreeLines();
    var cur = document.querySelector('.screen.active'); footerFor(cur ? cur.id.replace('page-', '') : 'home');
    var _show = window.showPage;
    window.showPage = function (id) {
      var r = _show.apply(this, arguments);
      footerFor(id);
      if (id === 'producers') { producersBanner(); loadVerifiedProducers(); }
      if (id === 'profile') setTimeout(function () { var j = document.getElementById('creator-tab-jobs'); if (j && j.style.display !== 'none') renderMyProjects(); }, 300);
      return r;
    };
    loadVerifiedProducers();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
