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

  function render(d) {
    var o = d.o, job = d.job || {}, bid = d.bid || {}, cur = o.currency || 'USD';
    var qty = Number(o.qty || job.qty || 0), unit = Number(o.price_per_unit || 0);
    var total = Number(o.total_amount || unit * qty);
    var garment = o.garment || job.garment || 'Custom piece';
    var title = job.title || (garment + (o.method ? ' · ' + o.method : ''));
    var turnaround = bid.turnaround_days ? bid.turnaround_days + ' days from deposit' : (job.timeline || 'Confirmed with producer');
    var color = job.color_name || '';
    var desc = job.description || job.notes || '';
    var mock = window.PLUSMockup ? PLUSMockup.svg(garmentId(garment), { color: job.color_hex || '#141414', label: garment + ' design reference' }) : '';
    var paidDep = !!o.deposit_paid_at, paidBal = !!o.balance_paid_at;
    var status = { pending_deposit: 'Awaiting deposit', deposit_paid: 'In production', balance_paid: 'Paid in full', paid_in_full: 'Paid in full', complete: 'Complete', cancelled: 'Cancelled' }[o.status] || String(o.status || '').replace(/_/g, ' ');
    var bullets = [o.method && ('Method: ' + o.method), color && ('Color: ' + color), qty && ('Quantity: ' + qty), 'Turnaround: ' + turnaround].filter(Boolean);

    return '' +
      '<div class="po-paper" id="po-paper">' +
        '<header class="po-top">' +
          '<img class="po-logo" src="/img/logo-mark.png" alt="P.L.U.S.">' +
          '<div class="po-meta"><h1>PURCHASE ORDER</h1>' +
            '<dl><dt>PO NUMBER:</dt><dd>' + esc(plusPONumber(o.id)) + '</dd>' +
            '<dt>DATE:</dt><dd>' + esc(date(o.created_at)) + '</dd>' +
            '<dt>TURNAROUND:</dt><dd>' + esc(turnaround) + '</dd>' +
            '<dt>STATUS:</dt><dd>' + esc(status) + '</dd></dl></div>' +
        '</header>' +
        '<div class="po-rule"></div>' +
        '<section class="po-parties">' +
          '<div><h4>TO:</h4><p>' + esc(o.client_name || job.customer_name || 'Client') + '<br>' + esc(o.client_email || job.customer_email || '') + (job.country ? '<br>' + esc(job.country) : '') + '</p></div>' +
          '<div><h4>FROM:</h4><p>' + esc(o.producer_name || 'Producer') + '<br>' + esc(o.producer_email || '') + '<br><span class="po-via">via P.L.U.S. · People Like Us Studios</span></p></div>' +
        '</section>' +
        '<section class="po-item">' +
          '<div class="po-item-l">' +
            '<h4>PROJECT / ITEM</h4>' +
            '<h2>' + esc(String(title).toUpperCase()) + '</h2>' +
            '<p class="po-item-sub">' + esc(garment) + ' × ' + esc(qty) + (o.method ? ' · ' + esc(o.method) : '') + '</p>' +
            '<p class="po-item-ref">Design reference</p>' +
            '<h4>DESCRIPTION</h4>' +
            (desc ? '<p class="po-desc">' + esc(desc).replace(/\n/g, '<br>') + '</p>' : '<p class="po-desc">Custom ' + esc(garment.toLowerCase()) + ' made to the specs in job ' + esc((job.id ? 'JOB-' + String(job.id).replace(/-/g, '').slice(0, 6).toUpperCase() : '')) + ', as agreed on P.L.U.S.</p>') +
            '<ul>' + bullets.map(function (b) { return '<li>' + esc(b) + '</li>'; }).join('') + '</ul>' +
          '</div>' +
          '<div class="po-item-r"><div class="po-mock">' + mock + '</div></div>' +
        '</section>' +
        '<table class="po-table">' +
          '<thead><tr><th>DESCRIPTION</th><th>QTY</th><th>UNIT PRICE</th><th>TOTAL</th></tr></thead>' +
          '<tbody><tr><td>' + esc(title) + '</td><td>' + esc(qty) + '</td><td>' + esc(money(unit, cur)) + '</td><td>' + esc(money(total, cur)) + '</td></tr>' +
          '<tr class="po-sub"><td>Deposit (50%), due before production' + (paidDep ? ' · <b>PAID</b>' : '') + '</td><td></td><td></td><td>' + esc(money(o.deposit_amount, cur)) + '</td></tr>' +
          '<tr class="po-sub"><td>Balance (50%), due on completion' + (paidBal ? ' · <b>PAID</b>' : '') + '</td><td></td><td></td><td>' + esc(money(o.balance_amount, cur)) + '</td></tr></tbody>' +
          '<tfoot><tr><td colspan="2"></td><td class="po-total-l">TOTAL</td><td class="po-total">' + esc(money(total, cur)) + ' ' + esc(cur.toUpperCase()) + '</td></tr></tfoot>' +
        '</table>' +
        '<section class="po-notes">' +
          '<div><h4>NOTES</h4><p>Estimated production time: ' + esc(turnaround) + '.<br>Final artwork, color and placement as approved in the job post.<br>Payments are processed securely by Stripe through P.L.U.S.</p></div>' +
          '<div class="po-sign"><div class="po-sign-line"></div><p>Thank you,<br><b>' + esc(o.producer_name || 'P.L.U.S.') + '</b></p></div>' +
        '</section>' +
        '<footer class="po-foot"><p>Thank you for your order!</p><b>PEOPLELIKEUSSTUDIOS.COM</b></footer>' +
      '</div>';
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

  window.plusOpenPO = async function (id) {
    if (!id) return;
    var w = shell(), body = w.querySelector('.po-body');
    body.innerHTML = '<div class="po-loading">Loading purchase order…</div>';
    w.classList.add('open'); document.documentElement.classList.add('po-open');
    try {
      var d = await load(id);
      body.innerHTML = render(d);
      fit();
      document.title = plusPONumber(d.o.id) + ' · P.L.U.S. Purchase Order';
    } catch (e) {
      body.innerHTML = '<div class="po-loading">Couldn\'t load this purchase order. ' + esc(e.message || e) + '</div>';
    }
  };
  // phones: scale the 8.5in sheet down to the screen width
  function fit() {
    var p = document.getElementById('po-paper'); if (!p) return;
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
    w.classList.remove('open'); document.documentElement.classList.remove('po-open'); document.title = baseTitle;
  };
  window.plusPrintPO = function () {
    if (!document.getElementById('po-paper')) { toast('The purchase order is still loading.'); return; }
    window.print();
  };
  window.__plusPORender = render; // used by tests
})();
