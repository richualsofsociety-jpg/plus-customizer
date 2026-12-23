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

  async function loadContract(id) {
    var c = sb();
    if (!c) return null;
    var r = await c.from('contracts').select('*').eq('id', id).maybeSingle();
    return r.data || null;
  }

  window.plusOpenPay = function (contractId, kind) {
    kind = kind === 'balance' ? 'balance' : 'deposit';
    signedIn(async function () {
      var st = getStripeClient();
      if (!st) { toast('Payments are not switched on yet. Please contact the studio.'); return; }
      var contract = await loadContract(contractId);
      if (!contract) { toast('We couldn’t find that order. Please refresh and try again.'); return; }
      var amount = kind === 'deposit' ? contract.deposit_amount : contract.balance_amount;

      var m = modal();
      document.getElementById('plus-pay-title').textContent = kind === 'deposit' ? 'Pay 50% deposit' : 'Pay remaining balance';
      document.getElementById('plus-pay-sum').innerHTML =
        '<div class="plus-pay-row"><span>Order</span><b>' + esc(contract.garment) + ' × ' + esc(contract.qty) + '</b></div>' +
        '<div class="plus-pay-row"><span>Producer</span><b>' + esc(contract.producer_name) + '</b></div>' +
        '<div class="plus-pay-row"><span>Order total</span><b>' + money(contract.total_amount, contract.currency) + '</b></div>' +
        '<div class="plus-pay-row due"><span>' + (kind === 'deposit' ? 'Deposit due now' : 'Balance due now') + '</span><b>' + money(amount, contract.currency) + '</b></div>';
      document.getElementById('plus-pay-element').innerHTML = '<div class="plus-pay-loading">Loading secure payment form…</div>';
      setErr('');
      setBusy(true, 'Pay ' + money(amount, contract.currency));
      m.style.display = 'flex';
      document.body.style.overflow = 'hidden';

      var res;
      try { res = await sb().functions.invoke('create-payment', { body: { contract_id: contractId, kind: kind } }); }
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
      state = { contract: contract, kind: kind, elements: elements };
      setBusy(false);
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
    var back = location.origin + location.pathname + '?order=' + encodeURIComponent(state.contract.id);
    var r = await st.confirmPayment({ elements: state.elements, redirect: 'if_required', confirmParams: { return_url: back } });
    if (r.error) {
      setErr(r.error.message || 'Your payment didn’t go through. Please check the details and try again.');
      setBusy(false, label);
      return;
    }
    var pi = r.paymentIntent;
    var id = state.contract.id, kind = state.kind;
    plusClosePay();
    if (pi && (pi.status === 'succeeded' || pi.status === 'processing')) {
      toast(pi.status === 'succeeded' ? 'Payment received. Confirming your order…' : 'Payment is processing. We’ll update your order shortly.');
      waitForPaid(id, kind);
    }
  };

  // The webhook marks the order paid a moment after Stripe confirms.
  async function waitForPaid(id, kind, tries) {
    tries = tries || 0;
    var c = await loadContract(id);
    var done = c && (kind === 'deposit' ? !!c.deposit_paid_at : !!c.balance_paid_at);
    if (done) {
      toast(kind === 'deposit' ? 'Deposit confirmed. Your order is now in production.' : 'Paid in full. Thank you!');
      renderOrders();
      return;
    }
    if (tries < 10) setTimeout(function () { waitForPaid(id, kind, tries + 1); }, 2000);
    else { toast('Payment received. Your order will update in a minute.'); renderOrders(); }
  }

  // Coming back from a bank / wallet page that redirected away
  (function handleReturn() {
    var q = new URLSearchParams(location.search);
    var secret = q.get('payment_intent_client_secret');
    var order = q.get('order');
    if (!secret || !order) return;
    history.replaceState(null, '', location.pathname);
    var st = getStripeClient();
    if (!st) return;
    st.retrievePaymentIntent(secret).then(function (r) {
      var pi = r.paymentIntent;
      if (pi && (pi.status === 'succeeded' || pi.status === 'processing')) {
        toast('Payment received. Confirming your order…');
        waitForPaid(order, (pi.metadata && pi.metadata.kind) || 'deposit');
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
      var r = await c.from('contracts').select('*').order('created_at', { ascending: false });
      if (r.error) html = '<div class="plus-orders-empty">Orders aren’t available yet. (' + esc(r.error.message) + ')</div>';
      else if (!r.data || !r.data.length) html = '<div class="plus-orders-empty">No orders yet. When you accept a producer’s bid, the order and its payments show up here.</div>';
      else html = r.data.map(function (o) {
        var mine = (o.client_email || '').toLowerCase() === me;
        var s = STATUS[o.status] || [String(o.status || '').toUpperCase(), ''];
        var actions = '';
        // tokens.js keeps the signed-in person's token balance (in cents) here
        var tokenBtn = function (kind, amt) {
          var cents = Math.round(Number(amt || 0) * 100);
          return (typeof window.plusTokenCents === 'number' && window.plusTokenCents >= cents && cents > 0 &&
                  String(o.currency || 'USD').toUpperCase() === 'USD')
            ? '<button class="plus-order-tokens" onclick="plusPayWithTokens(\'' + esc(o.id) + '\',\'' + kind + '\')">◆ PAY ' + (cents / 10).toLocaleString('en-US', { maximumFractionDigits: 1 }) + ' TOKENS</button>' : '';
        };
        if (mine && o.status === 'pending_deposit') {
          actions = '<button class="plus-order-pay" onclick="plusOpenPay(\'' + esc(o.id) + '\',\'deposit\')">PAY DEPOSIT ' + money(o.deposit_amount, o.currency) + ' →</button>' +
                    tokenBtn('deposit', o.deposit_amount) +
                    '<button class="plus-order-cancel" onclick="plusCancelOrder(\'' + esc(o.id) + '\')">CANCEL</button>';
        } else if (mine && o.status === 'deposit_paid') {
          actions = '<button class="plus-order-pay" onclick="plusOpenPay(\'' + esc(o.id) + '\',\'balance\')">PAY BALANCE ' + money(o.balance_amount, o.currency) + ' →</button>' +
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
        '<div><span>DEPOSIT (50%)</span><b>' + money(total / 2, 'USD') + '</b></div></div>' +
        (window.plusOpenStudioPO ? '<div class="plus-order-actions"><button class="plus-order-po" onclick="plusOpenStudioPO(\'' + esc(x.id) + '\')">PURCHASE ORDER ↓</button></div>' : '') +
        '</div>';
    }).join('');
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
