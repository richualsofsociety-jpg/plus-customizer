/* P.L.U.S. purchase orders: a printable PO for every order, in the PO-001 house style.
   plusOpenPO(contractId)  → opens the PO; "Download PDF" uses the browser's Save as PDF.
   Anyone who can see the order (the client, the producer, an admin) can open its PO.       */
(function () {
  'use strict';
  var sb = function () { return typeof getSupabase === 'function' ? getSupabase() : null; };
  var toast = function (m) { if (typeof showToast === 'function') showToast(m); };
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n, cur) {
    var v = Number(n || 0);
    try { return v.toLocaleString('en-US', { style: 'currency', currency: (cur || 'USD').toUpperCase() }); }
    catch (e) { return '$' + v.toFixed(2); }
  }
  function date(d) {
    var x = d ? new Date(d) : new Date();
    return x.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  }
  window.plusPONumber = function (id) { return 'PO-' + String(id || '').replace(/-/g, '').slice(0, 8).toUpperCase(); };

  // "Hoodie" / "T-Shirt" / "Crewneck" → a mockup id from mockups.js
  function garmentId(g) {
    var s = String(g || '').toLowerCase();
    var map = [['hood', 'hoodie'], ['crew', 'hoodie'], ['sweatshirt', 'hoodie'], ['jersey', 'jersey'], ['jacket', 'jacket'], ['coat', 'jacket'],
      ['sweatpant', 'sweatpants'], ['jogger', 'sweatpants'], ['short', 'shorts'], ['pant', 'pants'], ['jean', 'pants'], ['hat', 'hat'], ['cap', 'hat'],
      ['beanie', 'hat'], ['bag', 'bag'], ['tote', 'bag'], ['sock', 'socks'], ['dress', 'dress'], ['blazer', 'blazer'], ['skirt', 'skirt'], ['tee', 'tshirt'], ['shirt', 'tshirt']];
    for (var i = 0; i < map.length; i++) if (s.indexOf(map[i][0]) >= 0) return map[i][1];
    return 'tshirt';
  }

  async function load(id) {
    var c = sb(); if (!c) throw new Error('Not connected.');
    var r = await c.from('contracts').select('*').eq('id', id).maybeSingle();
    if (r.error) throw r.error;
    if (!r.data) throw new Error('Order not found, or you don\'t have access to it.');
    var o = r.data, job = null, bid = null;
    if (o.job_id) { var j = await c.from('jobs').select('*').eq('id', o.job_id).maybeSingle(); job = j.data || null; }
    if (o.bid_id) { var b = await c.from('bids').select('turnaround_days').eq('id', o.bid_id).maybeSingle(); bid = b.data || null; }
    return { o: o, job: job, bid: bid };
  }

  // One sheet for every kind of PO. m = { number, date, turnaround, status, to:[lines], from:[lines], via,
  // title, sub, desc, bullets, garment, hex, rows:[{d,q,u,t}], sub_rows:[{d,t}], total, cur, notes:[lines], sign }
  function paper(m) {
    var cur = m.cur || 'USD';
    var mock = window.PLUSMockup ? PLUSMockup.svg(garmentId(m.garment), { color: m.hex || '#141414', label: (m.garment || 'Garment') + ' design reference' }) : '';
    var lines = function (a) { return a.filter(function (x) { return x != null && x !== ''; }).map(esc).join('<br>'); };
    return '' +
      '<div class="po-paper" id="po-paper">' +
        '<header class="po-top">' +
          '<img class="po-logo" src="/img/logo-mark.png" alt="P.L.U.S.">' +
          '<div class="po-meta"><h1>PURCHASE ORDER</h1>' +
            '<dl><dt>PO NUMBER:</dt><dd>' + esc(m.number) + '</dd>' +
            '<dt>DATE:</dt><dd>' + esc(m.date) + '</dd>' +
            '<dt>TURNAROUND:</dt><dd>' + esc(m.turnaround) + '</dd>' +
            '<dt>STATUS:</dt><dd>' + esc(m.status) + '</dd></dl></div>' +
        '</header>' +
        '<div class="po-rule"></div>' +
        '<section class="po-parties">' +
          '<div><h4>TO:</h4><p>' + lines(m.to) + '</p></div>' +
          '<div><h4>FROM:</h4><p>' + lines(m.from) + (m.via ? '<br><span class="po-via">' + esc(m.via) + '</span>' : '') + '</p></div>' +
        '</section>' +
        '<section class="po-item">' +
          '<div class="po-item-l">' +
            '<h4>PROJECT / ITEM</h4>' +
            '<h2>' + esc(String(m.title || '').toUpperCase()) + '</h2>' +
            '<p class="po-item-sub">' + esc(m.sub) + '</p>' +
            '<p class="po-item-ref">Design reference</p>' +
            '<h4>DESCRIPTION</h4>' +
            '<p class="po-desc">' + esc(m.desc).replace(/\n/g, '<br>') + '</p>' +
            '<ul>' + (m.bullets || []).filter(Boolean).map(function (b) { return '<li>' + esc(b) + '</li>'; }).join('') + '</ul>' +
          '</div>' +
          '<div class="po-item-r"><div class="po-mock">' + mock + '</div></div>' +
        '</section>' +
        '<table class="po-table">' +
          '<thead><tr><th>DESCRIPTION</th><th>QTY</th><th>UNIT PRICE</th><th>TOTAL</th></tr></thead>' +
          '<tbody>' + m.rows.map(function (r) {
            return '<tr><td>' + esc(r.d) + '</td><td>' + esc(r.q) + '</td><td>' + (r.u === '' ? '' : esc(money(r.u, cur))) + '</td><td>' + esc(money(r.t, cur)) + '</td></tr>';
          }).join('') +
          (m.sub_rows || []).map(function (r) {
            return '<tr class="po-sub"><td>' + esc(r.d) + (r.paid ? ' · <b>PAID</b>' : '') + '</td><td></td><td></td><td>' + esc(money(r.t, cur)) + '</td></tr>';
          }).join('') + '</tbody>' +
          '<tfoot><tr><td colspan="2"></td><td class="po-total-l">TOTAL</td><td class="po-total">' + esc(money(m.total, cur)) + ' ' + esc(cur.toUpperCase()) + '</td></tr></tfoot>' +
        '</table>' +
        '<section class="po-notes">' +
          '<div><h4>NOTES</h4><p>' + lines(m.notes || []) + '</p></div>' +
          '<div class="po-sign"><div class="po-sign-line"></div><p>Thank you,<br><b>' + esc(m.sign || 'P.L.U.S.') + '</b></p></div>' +
        '</section>' +
        '<footer class="po-foot"><p>Thank you for your order!</p><b>PEOPLELIKEUSSTUDIOS.COM</b></footer>' +
      '</div>';
  }

  // Marketplace order (contract + job + bid)
  function render(d) {
    var o = d.o, job = d.job || {}, bid = d.bid || {}, cur = o.currency || 'USD';
    var qty = Number(o.qty || job.qty || 0), unit = Number(o.price_per_unit || 0);
    var total = Number(o.total_amount || unit * qty);
    var garment = o.garment || job.garment || 'Custom piece';
    var title = job.title || (garment + (o.method ? ' · ' + o.method : ''));
    var turnaround = bid.turnaround_days ? bid.turnaround_days + ' days from deposit' : (job.timeline || 'Confirmed with producer');
    var status = { pending_deposit: 'Awaiting deposit', deposit_paid: 'In production', balance_paid: 'Paid in full', paid_in_full: 'Paid in full', complete: 'Complete', cancelled: 'Cancelled' }[o.status] || String(o.status || '').replace(/_/g, ' ');
    return paper({
      number: plusPONumber(o.id), date: date(o.created_at), turnaround: turnaround, status: status,
      to: [o.client_name || job.customer_name || 'Client', o.client_email || job.customer_email, job.country],
      from: [o.producer_name || 'Producer', o.producer_email], via: 'via P.L.U.S. · People Like Us Studios',
      title: title, sub: garment + ' × ' + qty + (o.method ? ' · ' + o.method : ''),
      desc: job.description || job.notes || ('Custom ' + garment.toLowerCase() + ' made to the specs in job ' + (job.id ? 'JOB-' + String(job.id).replace(/-/g, '').slice(0, 6).toUpperCase() : '') + ', as agreed on P.L.U.S.'),
      bullets: [o.method && ('Method: ' + o.method), job.color_name && ('Color: ' + job.color_name), qty && ('Quantity: ' + qty), 'Turnaround: ' + turnaround],
      garment: garment, hex: job.color_hex,
      rows: [{ d: title, q: qty, u: unit, t: total }],
      sub_rows: [{ d: 'Deposit (50%), due before production', t: o.deposit_amount, paid: !!o.deposit_paid_at },
                 { d: 'Balance (50%), due on completion', t: o.balance_amount, paid: !!o.balance_paid_at }],
      total: total, cur: cur,
      notes: ['Estimated production time: ' + turnaround + '.', 'Final artwork, color and placement as approved in the job post.', 'Payments are processed securely by Stripe through P.L.U.S.'],
      sign: o.producer_name || 'P.L.U.S.'
    });
  }

  /* ── Studio quotes (Get It Made requests that P.L.U.S. produces itself) ── */
  window.plusStudioPONumber = function (id) { return 'PO-S' + String(id || '').replace(/-/g, '').slice(0, 7).toUpperCase(); };
  var num = function (v) { var n = parseFloat(String(v == null ? '' : v).replace(/[$,\s]/g, '')); return isFinite(n) ? n : 0; };
  // The lines on a studio PO: the admin's line items, or one line for the whole quote
  function studioLines(x) {
    var items = (Array.isArray(x.quote_items) ? x.quote_items : []).filter(function (l) { return l && String(l.d || '').trim(); })
      .map(function (l) { var q = num(l.q), u = num(l.u); return { d: String(l.d).trim(), q: q || '', u: u, t: (q || 1) * u }; });
    var sum = items.reduce(function (a, l) { return a + l.t; }, 0);
    var total = x.quote_total != null && x.quote_total !== '' ? num(x.quote_total) : sum;
    if (!items.length) {
      var q = Number(x.total_qty || 0);
      items = [{ d: (x.project_name || x.garment || 'Custom production'), q: q || 1, u: q ? total / q : total, t: total }];
    } else if (Math.abs(total - sum) >= 0.01) {
      items.push({ d: total > sum ? 'Other costs' : 'Discount', q: '', u: '', t: total - sum });
    }
    return { rows: items, total: total };
  }
  window.plusStudioLines = studioLines;
  function colorHex(name) {
    var list = typeof colors !== 'undefined' && Array.isArray(colors) ? colors : [];
    var c = list.find(function (k) { return k && k.n && String(k.n).toLowerCase() === String(name || '').toLowerCase(); });
    return c ? c.h : '#E9E7E2';
  }
  function renderStudio(x) {
    var p = x.spec || {}, cur = 'USD', L = studioLines(x);
    var garment = x.garment || 'Custom piece', qty = Number(x.total_qty || 0);
    var methods = (p.methods || []).filter(function (m) { return m && m !== 'Not sure yet'; });
    var sizes = Object.keys(p.sizes || {}).map(function (k) { return k + ' ' + p.sizes[k]; }).join(' / ');
    var turnaround = x.quote_turnaround || (x.deadline ? 'Needed by ' + date(x.deadline + 'T12:00:00') : 'Confirmed with P.L.U.S.');
    var status = { quoted: 'Quote, awaiting approval', approved: 'Approved', in_production: 'In production', complete: 'Complete', declined: 'Declined' }[x.status] || 'Draft';
    var colorsList = (p.colors || []).join(', ');
    return paper({
      number: plusStudioPONumber(x.id), date: date(x.updated_at || x.created_at), turnaround: turnaround, status: status,
      to: [x.contact_name, x.brand, x.contact_email, p.ship_to],
      from: ['P.L.U.S. Studio', 'People Like Us Studios', 'Hollywood, CA'], via: 'Request REQ-' + String(x.id || '').replace(/-/g, '').slice(0, 6).toUpperCase(),
      title: x.project_name || ((x.brand ? x.brand + ' ' : '') + garment),
      sub: garment + (qty ? ' × ' + qty : '') + (methods.length ? ' · ' + methods.join(', ') : ''),
      desc: p.about || p.notes || ('Custom ' + garment.toLowerCase() + ', sourced and produced by P.L.U.S. to the spec in your request.'),
      bullets: [[p.fabric, p.weight].filter(Boolean).join(', ') && ('Fabric: ' + [p.fabric, p.weight].filter(Boolean).join(', ')),
        colorsList && ('Color: ' + colorsList), qty && ('Quantity: ' + qty + (sizes ? ' (' + sizes + ')' : '')),
        methods.length && ('Decoration: ' + methods.join(', ') + (p.placements && p.placements.length ? ' (' + p.placements.join(', ') + ')' : '')),
        p.finishing && p.finishing.length && ('Finishing: ' + p.finishing.join(', ')), 'Turnaround: ' + turnaround],
      garment: p.garment_id || garment, hex: colorHex((p.colors || [])[0]),
      rows: L.rows,
      sub_rows: [{ d: 'Deposit (50%), due on approval', t: L.total / 2 }, { d: 'Balance (50%), due before shipping', t: L.total / 2 }],
      total: L.total, cur: cur,
      notes: x.quote_message ? String(x.quote_message).split('\n') : ['Estimated production time: ' + turnaround + '.', 'Sourcing, production and quality check by P.L.U.S.', 'Final artwork, color and placement approved before production.'],
      sign: 'P.L.U.S. Studio'
    });
  }

  function shell() {
    var w = document.getElementById('po-wrap');
    if (w) return w;
    w = document.createElement('div');
    w.id = 'po-wrap'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true'); w.setAttribute('aria-label', 'Purchase order');
    w.innerHTML = '<div class="po-bar"><span class="po-bar-t">// PURCHASE ORDER</span>' +
      '<button class="po-btn solid" onclick="plusPrintPO()">↓ DOWNLOAD PDF</button>' +
      '<button class="po-btn" onclick="plusPrintPO()">PRINT</button>' +
      '<button class="po-btn" onclick="plusClosePO()" aria-label="Close">✕</button></div>' +
      '<div class="po-scroll"><div class="po-body"></div></div>';
    document.body.appendChild(w);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && w.classList.contains('open')) plusClosePO(); });
    return w;
  }

  async function open(fetcher, renderer, numberOf) {
    var w = shell(), body = w.querySelector('.po-body');
    body.innerHTML = '<div class="po-loading">Loading purchase order…</div>';
    w.classList.add('open'); document.documentElement.classList.add('po-open');
    try {
      var d = await fetcher();
      body.innerHTML = renderer(d);
      fit();
      document.title = numberOf(d) + ' · P.L.U.S. Purchase Order';
    } catch (e) {
      body.innerHTML = '<div class="po-loading">Couldn\'t load this purchase order. ' + esc(e.message || e) + '</div>';
    }
  }
  window.plusOpenPO = function (id) {
    if (!id) return;
    return open(function () { return load(id); }, render, function (d) { return plusPONumber(d.o.id); });
  };
  // A request id, or (from Admin → Requests) the request row with unsaved edits, to preview
  window.plusOpenStudioPO = function (idOrRow) {
    if (!idOrRow) return;
    return open(async function () {
      if (typeof idOrRow === 'object') return idOrRow;
      var c = sb(); if (!c) throw new Error('Not connected.');
      var r = await c.from('production_requests').select('*').eq('id', idOrRow).maybeSingle();
      if (r.error) throw r.error;
      if (!r.data) throw new Error('Quote not found, or you don\'t have access to it.');
      return r.data;
    }, renderStudio, function (x) { return plusStudioPONumber(x.id); });
  };
  // Long POs: tighten spacing step by step until the sheet fits one Letter page (11in = 1056px).
  // If it still doesn't fit, it prints over several pages instead of being cut off.
  var LEVELS = ['po-d1', 'po-d2', 'po-d3'];
  function tighten(p) {
    var html = document.documentElement;
    LEVELS.forEach(function (c) { p.classList.remove(c); }); html.classList.remove('po-long');
    var mh = p.style.minHeight; p.style.minHeight = '0';
    var tall = function () { return p.scrollHeight > 1056; };
    for (var i = 0; i < LEVELS.length && tall(); i++) p.classList.add(LEVELS[i]);
    if (tall()) html.classList.add('po-long');
    p.style.minHeight = mh;
  }
  // phones: scale the 8.5in sheet down to the screen width
  function fit() {
    var p = document.getElementById('po-paper'); if (!p) return;
    if (!p.dataset.tight) { p.dataset.tight = '1'; tighten(p); }
    var body = p.parentNode, avail = (document.querySelector('#po-wrap .po-scroll').clientWidth || innerWidth) - 16;
    p.style.transform = ''; body.style.height = '';
    var w = p.offsetWidth, s = Math.min(1, avail / w);
    if (s < 1) { p.style.transform = 'scale(' + s + ')'; body.style.height = (p.offsetHeight * s) + 'px'; body.style.width = (w * s) + 'px'; body.style.margin = '0 auto'; }
    else { body.style.width = ''; body.style.margin = ''; }
  }
  window.addEventListener('resize', function () { if (document.documentElement.classList.contains('po-open')) fit(); });
  var baseTitle = document.title;
  window.plusClosePO = function () {
    var w = document.getElementById('po-wrap'); if (!w) return;
    w.classList.remove('open'); document.documentElement.classList.remove('po-open', 'po-long'); document.title = baseTitle;
  };
  window.plusPrintPO = function () {
    if (!document.getElementById('po-paper')) { toast('The purchase order is still loading.'); return; }
    window.print();
  };
  window.__plusPORender = render; // used by tests
  window.__plusStudioPORender = renderStudio;
})();
