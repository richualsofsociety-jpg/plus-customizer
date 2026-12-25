/*
  P.L.U.S. payments — real Stripe checkout for deposits and balances.

  Flow:
    1. The client accepts a bid → a contract row is created. The database
       sets its price from the bid (supabase/payments.sql).
    2. "Pay deposit" asks the create-payment server function to start a
       Stripe payment for that contract. The server decides the amount.
    3. The card / Apple Pay / Google Pay form is Stripe's own Payment
       Element, so card numbers never touch this site.
    4. Stripe calls the stripe-webhook function, which marks the order paid.
       This page only shows the result; it can't mark anything paid itself.

  Only the publishable key (pk_...) is used here. The secret key lives in
  Supabase → Edge Functions → Secrets.
*/
(function () {
  'use strict';

  // Going live? Paste your pk_live_... key here (Stripe → Developers → API keys).
  // Left empty, the site's test key (pk_test_...) is used. It must be the same
  // mode as the STRIPE_SECRET_KEY saved in Supabase.
  var STRIPE_KEY = '';

  var PK = STRIPE_KEY || (window.PLUS_CONFIG && PLUS_CONFIG.stripePublishableKey) ||
           (typeof STRIPE_PUBLISHABLE_KEY !== 'undefined' ? STRIPE_PUBLISHABLE_KEY : '');
  var stripe = null;
  function getStripeClient() {
    if (!stripe && window.Stripe && /^pk_(test|live)_/.test(PK)) stripe = window.Stripe(PK);
    return stripe;
  }
  window.plusStripe = getStripeClient;   // shared with tokens.js
  var sb = function () { return typeof getSupabase === 'function' ? getSupabase() : null; };
  var toast = function (m) { if (typeof showToast === 'function') showToast(m); };
  var signedIn = window.plusWhenSignedIn || function (fn) { fn(); };
  // currentUser is a top-level `let` in the page, so not on window
  var user = function () { try { return currentUser || null; } catch (e) { return null; } };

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
  var STATUS = {
    pending_deposit: ['DEPOSIT DUE', 'due'],
    deposit_paid:    ['IN PRODUCTION', 'live'],
    balance_paid:    ['PAID IN FULL', 'done'],
    cancelled:       ['CANCELLED', 'off']
  };

  /* ── checkout modal ─────────────────────────────────────────────── */
  var state = null;   // {contract, kind, elements}

  function modal() {
    var m = document.getElementById('plus-pay');
    if (m) return m;
    document.body.insertAdjacentHTML('beforeend',
      '<div id="plus-pay" class="plus-pay" role="dialog" aria-modal="true" aria-labelledby="plus-pay-title" style="display:none">' +
      '<div class="plus-pay-box">' +
      '<div class="plus-pay-head"><div><div class="plus-pay-kicker">// SECURE CHECKOUT</div><div class="plus-pay-title" id="plus-pay-title">Pay deposit</div></div>' +
      '<button class="plus-pay-x" aria-label="Close" onclick="plusClosePay()">✕</button></div>' +
      '<div class="plus-pay-sum" id="plus-pay-sum"></div>' +
      '<div id="plus-pay-element" class="plus-pay-element"></div>' +
      '<div class="plus-pay-err" id="plus-pay-err" role="alert"></div>' +
      '<button class="plus-pay-btn" id="plus-pay-btn" onclick="plusSubmitPay()">Pay</button>' +
      '<div class="plus-pay-note">Payments are processed by Stripe. P.L.U.S. never sees your card details. Deposits are held until production is under way.</div>' +
      '</div></div>');
    m = document.getElementById('plus-pay');
    m.addEventListener('click', function (e) { if (e.target === m) plusClosePay(); });
    return m;
  }

  function setErr(msg) {
    var e = document.getElementById('plus-pay-err');
    e.textContent = msg || '';
    e.style.display = msg ? 'block' : 'none';
  }
  function setBusy(busy, label) {
    var b = document.getElementById('plus-pay-btn');
    b.disabled = !!busy;
    if (label) b.textContent = label;
  }

  /* P.L.U.S. service fee: the percent comes from the database (plus_fee_pct in fees.sql).
     Same rounding as the server: whole 10¢ steps, so it's always whole tokens. */
  var FEE_PCT = 5, feeLoaded = false;
  async function loadFee() {
    if (feeLoaded || !sb()) return FEE_PCT;
    try { var r = await sb().rpc('plus_fee_pct'); if (!r.error && r.data != null && isFinite(Number(r.data))) FEE_PCT = Number(r.data); } catch (e) {}
    feeLoaded = true; return FEE_PCT;
  }
  function feeCents(baseCents) { return Math.round(Math.max(0, baseCents) * FEE_PCT / 100 / 10) * 10; }
  window.plusFee = { pct: function () { return FEE_PCT; }, cents: feeCents, load: loadFee };

  async function loadRequest(id) {
    var c = sb(); if (!c) return null;
    var r = await c.from('production_requests').select('*').eq('id', id).maybeSingle();
    return r.data || null;
  }
  // what's owed on a studio quote, in cents (same rules as plus_request_due in fees.sql)
  function requestDue(x, kind) {
    var total = Math.round(Number(x.quote_total || 0) * 100);
    if (total <= 0) return 0;
    if (kind === 'deposit') return (!x.deposit_paid_at && (x.status === 'quoted' || x.status === 'approved')) ? Math.round(total * 0.5) : 0;
    return (x.deposit_paid_at && !x.balance_paid_at) ? Math.max(total - Math.round(Number(x.deposit_amount || 0) * 100), 0) : 0;
  }
  window.plusRequestDue = requestDue;

  async function loadContract(id) {
    var c = sb();
    if (!c) return null;
    var r = await c.from('contracts').select('*').eq('id', id).maybeSingle();
    return r.data || null;
  }

  // src: 'contract' (marketplace order, default), 'request' (studio quote) or 'asset' (Asset Store)
  window.plusOpenPay = function (id, kind, src) {
    kind = kind === 'balance' ? 'balance' : 'deposit';
    src = src === 'request' || src === 'asset' ? src : 'contract';
    signedIn(async function () {
      var st = getStripeClient();
      if (!st) { toast('Payments are not switched on yet. Please contact the studio.'); return; }
      await loadFee();
      var order, rows, base, cur, fee;
      if (src === 'asset') {
        var ar = await sb().from('assets').select('id,title,price_cents,formats,active').eq('id', id).maybeSingle();
        order = ar.data;
        if (!order || !order.active) { toast('That asset isn’t available right now.'); return; }
        base = order.price_cents; cur = 'USD'; fee = 0;
        rows = '<div class="plus-pay-row"><span>Asset</span><b>' + esc(order.title) + '</b></div>' +
          (order.formats ? '<div class="plus-pay-row"><span>Files</span><b>' + esc(order.formats) + '</b></div>' : '') +
          '<div class="plus-pay-row"><span>Sold by</span><b>P.L.U.S.</b></div>';
      } else if (src === 'request') {
        order = await loadRequest(id);
        if (!order) { toast('We couldn’t find that quote. Please refresh and try again.'); return; }
        base = requestDue(order, kind); cur = order.currency || 'USD';
        if (!base) { toast(kind === 'deposit' ? 'This deposit isn’t due.' : 'The balance isn’t due.'); return; }
        rows = '<div class="plus-pay-row"><span>Studio quote</span><b>' + esc(window.plusStudioPONumber ? plusStudioPONumber(order.id) : 'REQ') + (order.project_name ? ' · ' + esc(order.project_name) : '') + '</b></div>' +
          '<div class="plus-pay-row"><span>Made by</span><b>P.L.U.S. Studio</b></div>' +
          '<div class="plus-pay-row"><span>Quote total</span><b>' + money(order.quote_total, cur) + '</b></div>';
      } else {
        order = await loadContract(id);
        if (!order) { toast('We couldn’t find that order. Please refresh and try again.'); return; }
        cur = order.currency;
        base = Math.round(Number(kind === 'deposit' ? order.deposit_amount : order.balance_amount) * 100);
        rows = '<div class="plus-pay-row"><span>Order</span><b>' + esc(order.garment) + ' × ' + esc(order.qty) + '</b></div>' +
          '<div class="plus-pay-row"><span>Producer</span><b>' + esc(order.producer_name) + '</b></div>' +
          '<div class="plus-pay-row"><span>Order total</span><b>' + money(order.total_amount, cur) + '</b></div>';
      }
      if (fee == null) fee = feeCents(base);
      var amount = (base + fee) / 100;

      var m = modal();
      document.getElementById('plus-pay-title').textContent = src === 'asset' ? 'Buy asset' : kind === 'deposit' ? 'Pay 50% deposit' : 'Pay remaining balance';
      document.getElementById('plus-pay-sum').innerHTML = src === 'asset' ? rows +
        '<div class="plus-pay-row due"><span>Due now</span><b id="plus-pay-due">' + money(amount, cur) + '</b></div>' : rows +
        '<div class="plus-pay-row"><span>' + (kind === 'deposit' ? 'Deposit (50%)' : 'Balance') + '</span><b>' + money(base / 100, cur) + '</b></div>' +
        '<div class="plus-pay-row"><span>P.L.U.S. service fee (' + FEE_PCT + '%)</span><b>' + money(fee / 100, cur) + '</b></div>' +
        '<div class="plus-pay-row due"><span>Due now</span><b id="plus-pay-due">' + money(amount, cur) + '</b></div>';
      document.getElementById('plus-pay-element').innerHTML = '<div class="plus-pay-loading">Loading secure payment form…</div>';
      setErr('');
      setBusy(true, 'Pay ' + money(amount, cur));
      m.style.display = 'flex';
      document.body.style.overflow = 'hidden';

      var res;
      var payBody = src === 'asset' ? { kind: 'asset', asset_id: id } : src === 'request' ? { request_id: id, kind: kind } : { contract_id: id, kind: kind };
      try { res = await sb().functions.invoke('create-payment', { body: payBody }); }
      catch (e) { res = { error: e }; }
      var data = res && res.data;
      if (!data || !data.clientSecret) {
        var msg = (data && data.error) || '';
        if (!msg && res && res.error && res.error.context && res.error.context.json) {
          try { msg = (await res.error.context.json()).error; } catch (e) {}
        }
        document.getElementById('plus-pay-element').innerHTML = '';
        setErr(msg || 'Payments aren’t available right now. Please try again in a moment.');
        return;
      }

      var dark = !document.documentElement.classList.contains('light');
      var elements = st.elements({
        clientSecret: data.clientSecret,
        appearance: {
          theme: dark ? 'night' : 'stripe',
          variables: {
            colorPrimary: dark ? '#F4F2EE' : '#111111',
            colorBackground: dark ? '#111111' : '#FFFFFF',
            colorText: dark ? '#F4F2EE' : '#111111',
            borderRadius: '0px',
            fontFamily: 'DM Mono, ui-monospace, monospace'
          }
        }
      });
      document.getElementById('plus-pay-element').innerHTML = '';
      elements.create('payment', { layout: 'tabs' }).mount('#plus-pay-element');
      // the server's amount is the one that counts
      if (data.amount && data.amount !== base + fee) {
        var d = document.getElementById('plus-pay-due'); if (d) d.textContent = money(data.amount / 100, cur);
        amount = data.amount / 100;
      }
      state = { id: id, src: src, kind: kind, elements: elements };
      setBusy(false, 'Pay ' + money(amount, cur));
    });
  };

  window.plusClosePay = function () {
    var m = document.getElementById('plus-pay');
    if (m) m.style.display = 'none';
    document.body.style.overflow = '';
    state = null;
  };

  window.plusSubmitPay = async function () {
    if (!state) return;
    var st = getStripeClient();
    var label = document.getElementById('plus-pay-btn').textContent;
    setErr('');
    setBusy(true, 'Processing…');
    var back = location.origin + location.pathname + '?' + (state.src === 'request' ? 'request' : state.src === 'asset' ? 'asset' : 'order') + '=' + encodeURIComponent(state.id);
    var r = await st.confirmPayment({ elements: state.elements, redirect: 'if_required', confirmParams: { return_url: back } });
    if (r.error) {
      setErr(r.error.message || 'Your payment didn’t go through. Please check the details and try again.');
      setBusy(false, label);
      return;
    }
    var pi = r.paymentIntent;
    var id = state.id, kind = state.kind, src = state.src;
    plusClosePay();
    if (pi && (pi.status === 'succeeded' || pi.status === 'processing')) {
      toast(pi.status === 'succeeded' ? 'Payment received. Confirming your order…' : 'Payment is processing. We’ll update your order shortly.');
      waitForPaid(id, kind, 0, src);
    }
  };

  // The webhook marks the order paid a moment after Stripe confirms.
  async function waitForPaid(id, kind, tries, src) {
    tries = tries || 0;
    if (src === 'asset') {
      var u = user(), q = u ? await sb().from('asset_purchases').select('id').eq('asset_id', id).eq('buyer_id', u.id).eq('status', 'paid').limit(1) : null;
      if (q && q.data && q.data.length) { toast('Payment confirmed. Your download is ready in My library.'); if (window.plusAssetsRefresh) plusAssetsRefresh(id); return; }
      if (tries < 10) setTimeout(function () { waitForPaid(id, kind, tries + 1, src); }, 2000);
      else toast('Payment received. Your download will appear in My library in a minute.');
      return;
    }
    var c = src === 'request' ? await loadRequest(id) : await loadContract(id);
    var done = c && (kind === 'deposit' ? !!c.deposit_paid_at : !!c.balance_paid_at);
    if (done) {
      toast(kind === 'deposit' ? 'Deposit confirmed. Your order is now in production.' : 'Paid in full. Thank you!');
      renderOrders();
      return;
    }
    if (tries < 10) setTimeout(function () { waitForPaid(id, kind, tries + 1, src); }, 2000);
    else { toast('Payment received. Your order will update in a minute.'); renderOrders(); }
  }

  // Coming back from a bank / wallet page that redirected away
  (function handleReturn() {
    var q = new URLSearchParams(location.search);
    var secret = q.get('payment_intent_client_secret');
    var order = q.get('order') || q.get('request') || q.get('asset'), src = q.get('request') ? 'request' : q.get('asset') ? 'asset' : 'contract';
    if (!secret || !order) return;
    history.replaceState(null, '', location.pathname);
    var st = getStripeClient();
    if (!st) return;
    st.retrievePaymentIntent(secret).then(function (r) {
      var pi = r.paymentIntent;
      if (pi && (pi.status === 'succeeded' || pi.status === 'processing')) {
        toast('Payment received. Confirming your order…');
        waitForPaid(order, (pi.metadata && pi.metadata.kind) || 'deposit', 0, src);
      } else toast('That payment didn’t go through. You can try again from your Orders tab.');
    });
  })();

  /* ── Orders tab in both dashboards ─────────────────────────────── */
  function addOrdersTab(tabPrefix, panelPrefix, afterPanelId, show) {
    var lastPanel = document.getElementById(afterPanelId);
    if (!lastPanel || document.getElementById(panelPrefix + 'orders')) return;
    var anyTab = document.getElementById(tabPrefix + (tabPrefix === 'ctab-' ? 'vault' : 'queue'));
    var btn = document.createElement('button');
    btn.className = 'dash-tab';
    btn.id = tabPrefix + 'orders';
    btn.textContent = 'Orders';
    btn.onclick = function () { window[show]('orders'); };
    anyTab.parentNode.appendChild(btn);
    var panel = document.createElement('div');
    panel.id = panelPrefix + 'orders';
    panel.style.display = 'none';
    panel.innerHTML = '<div class="plus-orders" data-orders></div>';
    lastPanel.insertAdjacentElement('afterend', panel);
  }
  addOrdersTab('ctab-', 'creator-tab-', 'creator-tab-storefront', 'showCreatorTab');
  addOrdersTab('ptab-', 'producer-tab-', 'producer-tab-messages', 'showProducerTab');

  function wrapTabs(fnName, prefixTab, prefixPanel) {
    var orig = window[fnName];
    if (typeof orig !== 'function') return;
    window[fnName] = function (tab) {
      var p = document.getElementById(prefixPanel + 'orders');
      var b = document.getElementById(prefixTab + 'orders');
      if (tab === 'orders') {
        orig('__none__');  // hides every original panel
        if (p) p.style.display = 'block';
        if (b) b.classList.add('active');
        renderOrders();
        return;
      }
      if (p) p.style.display = 'none';
      if (b) b.classList.remove('active');
      return orig(tab);
    };
  }
  wrapTabs('showCreatorTab', 'ctab-', 'creator-tab-');
  wrapTabs('showProducerTab', 'ptab-', 'producer-tab-');

  async function renderOrders() {
    var boxes = document.querySelectorAll('[data-orders]');
    if (!boxes.length) return;
    var u = user(), me = (u && u.email || '').toLowerCase();
    var html;
    var c = sb();
    if (!c || !u) html = '<div class="plus-orders-empty">Sign in to see your orders.</div>';
    else {
      await loadFee();
      var r = await c.from('contracts').select('*').order('created_at', { ascending: false });
      if (r.error) html = '<div class="plus-orders-empty">Orders aren’t available yet. (' + esc(r.error.message) + ')</div>';
      else if (!r.data || !r.data.length) html = '<div class="plus-orders-empty">No orders yet. When you accept a producer’s bid, the order and its payments show up here.</div>';
      else html = r.data.map(function (o) {
        var mine = (o.client_email || '').toLowerCase() === me;
        var s = STATUS[o.status] || [String(o.status || '').toUpperCase(), ''];
        var actions = '';
        // tokens.js keeps the signed-in person's token balance (in cents) here
        var tokenBtn = function (kind, amt) {
          var cents = Math.round(Number(amt || 0) * 100); cents += feeCents(cents);
          return (typeof window.plusTokenCents === 'number' && window.plusTokenCents >= cents && cents > 0 &&
                  String(o.currency || 'USD').toUpperCase() === 'USD')
            ? '<button class="plus-order-tokens" onclick="plusPayWithTokens(\'' + esc(o.id) + '\',\'' + kind + '\')">◆ PAY ' + (cents / 10).toLocaleString('en-US', { maximumFractionDigits: 1 }) + ' TOKENS</button>' : '';
        };
        if (mine && o.status === 'pending_deposit') {
          actions = '<button class="plus-order-pay" onclick="plusOpenPay(\'' + esc(o.id) + '\',\'deposit\')">PAY DEPOSIT ' + money(o.deposit_amount, o.currency) + ' + FEE →</button>' +
                    tokenBtn('deposit', o.deposit_amount) +
                    '<button class="plus-order-cancel" onclick="plusCancelOrder(\'' + esc(o.id) + '\')">CANCEL</button>';
        } else if (mine && o.status === 'deposit_paid') {
          actions = '<button class="plus-order-pay" onclick="plusOpenPay(\'' + esc(o.id) + '\',\'balance\')">PAY BALANCE ' + money(o.balance_amount, o.currency) + ' + FEE →</button>' +
                    tokenBtn('balance', o.balance_amount);
        }
        return '<div class="plus-order">' +
          '<div class="plus-order-top"><span class="plus-order-ref">ORDER_' + esc(String(o.id).slice(0, 8).toUpperCase()) + '</span>' +
          '<span class="plus-order-status ' + s[1] + '">' + s[0] + '</span></div>' +
          '<div class="plus-order-name">' + esc(o.garment) + ' × ' + esc(o.qty) + (o.method ? ' · ' + esc(o.method) : '') + '</div>' +
          '<div class="plus-order-meta">' + (mine ? 'Producer: ' + esc(o.producer_name) : 'Client: ' + esc(o.client_name || o.client_email)) +
          ' · ' + money(o.price_per_unit, o.currency) + '/unit</div>' +
          '<div class="plus-order-money"><div><span>TOTAL</span><b>' + money(o.total_amount, o.currency) + '</b></div>' +
          '<div><span>PAID</span><b>' + money(o.amount_paid, o.currency) + '</b></div>' +
          '<div><span>DEPOSIT</span><b>' + (o.deposit_paid_at ? 'PAID' : money(o.deposit_amount, o.currency)) + '</b></div>' +
          '<div><span>BALANCE</span><b>' + (o.balance_paid_at ? 'PAID' : money(o.balance_amount, o.currency)) + '</b></div></div>' +
          (window.plusOpenPO ? (actions += '<button class="plus-order-po" onclick="plusOpenPO(\'' + esc(o.id) + '\')">PURCHASE ORDER ↓</button>', '') : '') +
          (actions ? '<div class="plus-order-actions">' + actions + '</div>' : '') +
          '</div>';
      }).join('');
    }
    if (c && u) {
      var studio = await studioQuotes(c, u);
      if (studio) html = (/plus-orders-empty/.test(html) && !/plus-order"/.test(html) ? '' : html) + studio;
    }
    boxes.forEach(function (b) { b.innerHTML = html; });
  }
  window.plusRenderOrders = renderOrders;

  // Studio quotes: the signed-in person's own Get It Made requests that P.L.U.S. has quoted
  var STUDIO = { quoted: ['QUOTE READY', 'due'], approved: ['APPROVED', 'live'], in_production: ['IN PRODUCTION', 'live'], complete: ['COMPLETE', ''], declined: ['DECLINED', 'off'] };
  async function studioQuotes(c, u) {
    var r = await c.from('production_requests').select('*').eq('user_id', u.id)
      .in('status', Object.keys(STUDIO)).order('created_at', { ascending: false });
    if (r.error || !r.data || !r.data.length) return '';
    var list = r.data.filter(function (x) { return x.quote_total != null || (Array.isArray(x.quote_items) && x.quote_items.length); });
    if (!list.length) return '';
    return '<div class="plus-orders-h">STUDIO QUOTES · MADE BY P.L.U.S.</div>' + list.map(function (x) {
      var s = STUDIO[x.status] || [String(x.status).toUpperCase(), ''];
      var total = window.plusStudioLines ? plusStudioLines(x).total : Number(x.quote_total || 0);
      return '<div class="plus-order plus-order-studio">' +
        '<div class="plus-order-top"><span class="plus-order-ref">' + esc(window.plusStudioPONumber ? plusStudioPONumber(x.id) : 'REQ') + '</span>' +
        '<span class="plus-order-status ' + s[1] + '">' + s[0] + '</span></div>' +
        '<div class="plus-order-name">' + esc(x.project_name || x.garment || 'Custom production') + '</div>' +
        '<div class="plus-order-meta">' + esc([(x.garment || 'Custom') + (x.total_qty ? ' × ' + x.total_qty : ''), x.quote_turnaround].filter(Boolean).join(' · ')) + '</div>' +
        '<div class="plus-order-money"><div><span>QUOTE</span><b>' + money(total, 'USD') + '</b></div>' +
        '<div><span>PAID</span><b>' + money(x.amount_paid || 0, 'USD') + '</b></div>' +
        '<div><span>DEPOSIT (50%)</span><b>' + (x.deposit_paid_at ? 'PAID' : money(total / 2, 'USD')) + '</b></div>' +
        '<div><span>BALANCE</span><b>' + (x.balance_paid_at ? 'PAID' : money(total - (x.deposit_paid_at ? Number(x.deposit_amount || 0) : total / 2), 'USD')) + '</b></div></div>' +
        '<div class="plus-order-actions">' + studioPay(x) +
        (window.plusOpenStudioPO ? '<button class="plus-order-po" onclick="plusOpenStudioPO(\'' + esc(x.id) + '\')">PURCHASE ORDER ↓</button>' : '') + '</div>' +
        '</div>';
    }).join('');
  }

  function studioPay(x) {
    var out = '';
    ['deposit', 'balance'].forEach(function (kind) {
      var base = requestDue(x, kind); if (!base) return;
      var all = base + feeCents(base);
      out += '<button class="plus-order-pay" onclick="plusOpenPay(\'' + esc(x.id) + '\',\'' + kind + '\',\'request\')">' +
        (kind === 'deposit' ? 'APPROVE &amp; PAY DEPOSIT ' : 'PAY BALANCE ') + money(base / 100, 'USD') + ' + FEE →</button>';
      if (typeof window.plusTokenCents === 'number' && window.plusTokenCents >= all && String(x.currency || 'USD').toUpperCase() === 'USD')
        out += '<button class="plus-order-tokens" onclick="plusPayRequestWithTokens(\'' + esc(x.id) + '\',\'' + kind + '\')">◆ PAY ' + (all / 10).toLocaleString('en-US', { maximumFractionDigits: 1 }) + ' TOKENS</button>';
    });
    return out;
  }

  window.plusCancelOrder = async function (id) {
    if (!confirm('Cancel this order? The producer will see it as cancelled.')) return;
    var r = await sb().from('contracts').update({ status: 'cancelled' }).eq('id', id);
    if (r.error) toast('Couldn’t cancel: ' + r.error.message); else { toast('Order cancelled.'); renderOrders(); }
  };

  /* ── hook the existing site flows into the real checkout ──────── */
  // "PAY DEPOSIT" in the contract modal shown after accepting a bid
  window.payDeposit = function (contractId) {
    var m = document.getElementById('contract-modal');
    if (!contractId) { toast('Your order was saved. Open Dashboard → Orders to pay the deposit.'); return; }
    if (m) m.remove();
    plusOpenPay(contractId, 'deposit');
  };
  // Old demo checkout paths: send people to the real one
  window.payForJob = window.openPaymentModal = function () {
    toast('Open your Dashboard → Orders tab to pay securely.');
    if (typeof showPage === 'function') showPage('profile');
    setTimeout(function () { try { showCreatorTab('orders'); } catch (e) {} }, 300);
  };
  window.submitPayment = function () {};
})();
