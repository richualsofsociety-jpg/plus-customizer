/*
  P.L.U.S. Tokens — 1 token = 10¢ of credit on P.L.U.S. ($1 = 10 tokens).
  Bigger packs get bonus tokens: +5% at $50, +10% at $100, +15% at $250 and up.

  • Buy tokens by card (Stripe Payment Element, same as order payments).
  • Send a gift: a note, a card style and an optional Design Studio design,
    paid by card or from your balance. The recipient claims it with a link
    (?gift=CODE) or the code.
  • Spend tokens on order deposits and balances (Orders tab).
  • Admin Control center → TOKENS: sales, balances, gifts, give tokens.

  Balances live in the database (supabase/tokens.sql). This page only asks
  for them; card purchases are credited by the stripe-webhook function.
*/
(function () {
  'use strict';

  // Turn on once the notify-gift email function is set up (README step 10),
  // so the confirmation says the recipient was emailed.
  var GIFT_EMAILS = false;

  var sb = function () { return typeof getSupabase === 'function' ? getSupabase() : null; };
  var toast = function (m) { if (typeof showToast === 'function') showToast(m); };
  var signedIn = window.plusWhenSignedIn || function (fn) { fn(); };
  var user = function () { try { return currentUser || null; } catch (e) { return null; } };
  var PRODUCTS = typeof products !== 'undefined' ? products : [];
  var COLORS = typeof colors !== 'undefined' ? colors : [];
  // Packs are dollar amounts. 1 token = 10 cents.
  var PACKS = [10, 25, 50, 100, 250];
  var PER_DOLLAR = 10, TOKEN_CENTS = 10;
  function bonusPct(d) { return d >= 250 ? 15 : d >= 100 ? 10 : d >= 50 ? 5 : 0; }
  function bonusTokens(d) { return Math.round(d * PER_DOLLAR * bonusPct(d) / 100); }
  // tokens you get for d dollars (by card: with the bonus)
  function tokensFor(d, card) { return d * PER_DOLLAR + (card ? bonusTokens(d) : 0); }
  var worth = function (t) { return Number(t || 0) / PER_DOLLAR; };   // tokens → dollars
  var THEMES = [['cement', 'Cement'], ['black', 'Black'], ['paper', 'Paper'], ['blueprint', 'Blueprint']];

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var fmt = function (n) { return Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }); };
  var money = function (n) { return '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  async function fnError(res) {
    var msg = res && res.data && res.data.error;
    if (!msg && res && res.error && res.error.context && res.error.context.json) {
      try { msg = (await res.error.context.json()).error; } catch (e) {}
    }
    return msg || (res && res.error && res.error.message) || 'Something went wrong. Please try again.';
  }
  var cleanErr = function (e) { return String((e && e.message) || e || '').replace(/^.*?ERROR:\s*/, ''); };

  /* ── balance ─────────────────────────────────────────────────────── */
  window.plusTokenCents = null;
  async function refreshBalance() {
    var c = sb(), s = null;
    if (c) { try { s = (await c.auth.getSession()).data.session; } catch (e) {} }
    if (!s) { window.plusTokenCents = null; paintBalance(); return null; }
    var r = await c.rpc('plus_token_balance');
    window.plusTokenCents = r.error ? null : Number(r.data || 0);
    paintBalance();
    return window.plusTokenCents;
  }
  window.plusTokensRefresh = function () { return refreshBalance(); };
  function tokens() { return window.plusTokenCents == null ? null : window.plusTokenCents / TOKEN_CENTS; }
  function paintBalance() {
    var t = tokens();
    var chip = document.getElementById('nav-tokens');
    if (chip) { chip.textContent = t == null ? 'Tokens' : '◆ ' + fmt(t); chip.title = t == null ? 'P.L.U.S. Tokens' : 'Your token balance'; }
    document.querySelectorAll('.credit-balance-display').forEach(function (el) { el.textContent = (t == null ? 0 : fmt(t)) + ' tokens'; });
    document.querySelectorAll('.credit-dollar-display').forEach(function (el) { el.textContent = money(worth(t)); });
    var bal = document.getElementById('tk-bal');
    if (bal) bal.innerHTML = t == null
      ? '<span>Sign in to see your balance and history.</span><button class="tk-link" onclick="plusTokensSignIn()">Sign in →</button>'
      : '<span>YOUR BALANCE</span><b>◆ ' + fmt(t) + '</b><i>= ' + money(worth(t)) + ' to spend on P.L.U.S.</i><button class="tk-link" onclick="document.getElementById(\'tk-history\').scrollIntoView({behavior:\'smooth\'})">History ↓</button>';
    if (typeof window.plusRenderOrders === 'function' && document.querySelector('[data-orders]')) window.plusRenderOrders();
  }
  window.plusTokensSignIn = function () { signedIn(function () { refreshBalance().then(function () { render(); loadHistory(); }); }); };

  /* ── state ───────────────────────────────────────────────────────── */
  var T = {
    tab: 'gift', pack: 50, custom: '', name: '', email: '', message: '', theme: 'cement',
    attach: false, pay: 'card', code: '', preview: null, sent: null
  };
  function amount() {
    var c = parseInt(T.custom, 10);
    return T.custom !== '' ? (isNaN(c) ? 0 : c) : T.pack;
  }
  function studio() {
    try {
      var d = JSON.parse(localStorage.getItem('plus_studio_draft') || 'null');
      var p = d && PRODUCTS.find(function (x) { return x.id === d.productId; });
      if (!p) return null;
      var col = COLORS.find(function (c) { return c.n === d.color; });
      return { product: p.name, product_id: p.id, color: d.color || '', color_hex: col ? col.h : '', text: (d.customText || '').slice(0, 40) };
    } catch (e) { return null; }
  }
  function senderName() { var u = user(); return (u && (u.name || (u.email || '').split('@')[0])) || ''; }

  /* ── page ────────────────────────────────────────────────────────── */
  function mount() {
    if (document.getElementById('page-tokens')) return;
    var page = document.createElement('div');
    page.className = 'screen'; page.id = 'page-tokens';
    page.innerHTML =
      '<div class="tk-wrap">' +
        '<div class="tk-head">' +
          '<div class="rq-kicker">// P.L.U.S. TOKENS</div>' +
          '<h1 class="rq-title">Send a design. Send a <em>gift.</em></h1>' +
          '<p class="rq-sub">$1 = 10 tokens, with bonus tokens on bigger packs. Top up your own balance, or send tokens to anyone with a note and your design, so they can get something made.</p>' +
          '<div class="tk-bal" id="tk-bal"></div>' +
        '</div>' +
        '<div class="tk-tabs" role="tablist">' +
          '<button role="tab" data-tab="gift">Send a gift</button><button role="tab" data-tab="self">Top up</button><button role="tab" data-tab="redeem">Redeem a code</button>' +
        '</div>' +
        '<div class="tk-layout"><div class="tk-form" id="tk-form"></div><div class="tk-side" id="tk-side"></div></div>' +
        '<div class="tk-how">' +
          '<div><i>01</i><b>Buy</b><span>$1 = 10 tokens, plus up to 15% bonus. Card, Apple Pay or Google Pay through Stripe.</span></div>' +
          '<div><i>02</i><b>Send</b><span>With a note, a card style and your Design Studio design.</span></div>' +
          '<div><i>03</i><b>Spend</b><span>On order deposits and balances. Tokens never expire.</span></div>' +
        '</div>' +
        '<div class="tk-history" id="tk-history"></div>' +
      '</div>';
    var anchor = document.getElementById('page-contact') || document.querySelector('.screen');
    anchor.parentNode.insertBefore(page, anchor);
  }

  /* gift card preview */
  function card(o) {
    var d = o.design;
    var mock = '';
    if (d && d.product_id && window.PLUSMockup && PLUSMockup.ids.indexOf(d.product_id) !== -1) {
      mock = '<div class="tk-gc-mock">' + PLUSMockup.svg(d.product_id, {
        color: d.color_hex || (PLUSMockup.looks[d.product_id] || {}).color,
        print: d.text ? { text: String(d.text).toUpperCase().slice(0, 12) } : undefined, label: d.product
      }) + '</div>';
    }
    return '<div class="tk-gc theme-' + esc(o.theme || 'cement') + (mock ? ' has-mock' : '') + '">' +
      '<div class="tk-gc-top"><span>[P.L.U.S.] TOKENS</span><span>' + (o.gift === false ? 'BALANCE' : 'GIFT') + '</span></div>' +
      '<div class="tk-gc-body"><div class="tk-gc-main">' +
        '<div class="tk-gc-amt">◆ ' + fmt(o.tokens) + '</div>' +
        (o.gift === false ? '<div class="tk-gc-for">FOR YOU · ' + money(worth(o.tokens)) + ' CREDIT</div>'
          : '<div class="tk-gc-for">FOR ' + esc((o.to || 'SOMEONE').toUpperCase()) + '</div>') +
        (o.message ? '<div class="tk-gc-msg">' + esc(o.message) + '</div>' : '') +
        (d && d.product ? '<div class="tk-gc-design">DESIGN · ' + esc([d.product, d.color, d.text ? '"' + d.text + '"' : ''].filter(Boolean).join(' · ').toUpperCase()) + '</div>' : '') +
      '</div>' + mock + '</div>' +
      '<div class="tk-gc-foot"><span>' + (o.gift === false ? 'TOP UP' : 'FROM ' + esc((o.from || 'YOU').toUpperCase())) + '</span><span>' + esc(o.code || 'XXXX-XXXX-XXXX-XXXX') + '</span></div>' +
    '</div>';
  }

  function render() {
    mount();
    document.querySelectorAll('#page-tokens .tk-tabs button').forEach(function (b) {
      var on = b.dataset.tab === T.tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on);
    });
    var f = document.getElementById('tk-form'), side = document.getElementById('tk-side');
    if (T.sent) { f.innerHTML = sentHTML(); side.innerHTML = card(T.sent.card); return; }
    if (T.tab === 'redeem') { f.innerHTML = redeemHTML(); side.innerHTML = T.preview ? card(T.preview) : '<div class="tk-empty-card">Enter a gift code to see the card.</div>'; return; }
    var gift = T.tab === 'gift', dol = amount(), t = tokens(), d = T.attach ? studio() : null;
    var canBalance = gift && t != null && t >= tokensFor(dol, false) && dol >= 1;
    if (!canBalance && T.pay === 'balance') T.pay = 'card';
    var byCard = !(gift && T.pay === 'balance'), n = tokensFor(dol, byCard);
    if (!canBalance && T.pay === 'balance') T.pay = 'card';
    f.innerHTML =
      '<label class="rq-label">How many tokens <span>$1 = 10 tokens' + (byCard ? ' · bonus on $50+' : '') + '</span></label>' +
      '<div class="tk-packs">' + PACKS.map(function (p) {
        var b = byCard ? bonusPct(p) : 0;
        return '<button type="button" class="tk-pack' + (T.custom === '' && T.pack === p ? ' on' : '') + '" data-pack="' + p + '">' +
          (b ? '<i class="tk-bonus">+' + b + '% BONUS</i>' : '') + '<b>◆ ' + fmt(tokensFor(p, byCard)) + '</b><span>' + money(p) + '</span></button>';
      }).join('') +
      '<label class="tk-pack tk-custom' + (T.custom !== '' ? ' on' : '') + '"><b>Custom $</b><input class="rq-input" data-t="custom" inputmode="numeric" placeholder="e.g. 75" value="' + esc(T.custom) + '" aria-label="Custom amount in dollars"></label></div>' +
      '<p class="tk-get" id="tk-get">' + getLine(dol, byCard) + '</p>' +
      (gift ?
        '<div class="rq-row"><div><label class="rq-label">To</label><input class="rq-input" data-t="name" placeholder="Their name" value="' + esc(T.name) + '" maxlength="100"></div>' +
        '<div><label class="rq-label">Their email</label><input class="rq-input" type="email" data-t="email" placeholder="them@example.com" value="' + esc(T.email) + '"></div></div>' +
        '<label class="rq-label">Note <span><i id="tk-left">' + (280 - T.message.length) + '</i> left</span></label>' +
        '<textarea class="rq-input" data-t="message" rows="3" maxlength="280" placeholder="Happy birthday. Go make the hoodie you keep talking about.">' + esc(T.message) + '</textarea>' +
        '<label class="rq-label">Card style</label><div class="rq-chips">' + THEMES.map(function (th) {
          return '<button type="button" class="rq-chip tk-theme' + (T.theme === th[0] ? ' on' : '') + '" data-theme="' + th[0] + '"><i class="tk-dot theme-' + th[0] + '"></i>' + th[1] + '</button>';
        }).join('') + '</div>' +
        (studio() ? '<label class="rq-check"><input type="checkbox" data-t="attach"' + (T.attach ? ' checked' : '') + '> <span>Attach my Design Studio design (' + esc(studio().product + ' · ' + studio().color) + ')</span></label>'
          : '<p class="rq-hint">Tip: make something in the <a href="#" onclick="showPage(\'studio\');return false">Design Studio</a> first and you can attach it to the gift.</p>') +
        '<label class="rq-label">Pay with</label><div class="tk-pay">' +
          '<button type="button" class="rq-card' + (T.pay === 'card' ? ' on' : '') + '" data-pay="card"><b>Card</b><span>Card, Apple Pay or Google Pay</span></button>' +
          '<button type="button" class="rq-card' + (T.pay === 'balance' ? ' on' : '') + '" data-pay="balance"' + (canBalance ? '' : ' disabled') + '><b>My tokens</b><span>' +
            (t == null ? 'Sign in to use your balance' : 'Balance ◆ ' + fmt(t) + (canBalance ? '' : ' (not enough)')) + '</span></button></div>'
        : '<p class="rq-p" style="margin-top:1rem">Tokens go straight to your balance once the payment clears. Spend them on order deposits and balances, or gift them later.</p>') +
      '<div class="rq-err" id="tk-err" role="alert"></div>' +
      '<button type="button" class="rq-next tk-go" id="tk-go" onclick="plusTokensGo()">' + goLabel() + '</button>' +
      '<p class="rq-fine">1 token = 10¢. Tokens are P.L.U.S. credit and never expire. They can\'t be exchanged for cash except where the law requires.</p>';
    side.innerHTML = card({ gift: gift, tokens: n, to: T.name, from: senderName(), message: gift ? T.message : '', design: d, theme: gift ? T.theme : 'black' });
  }
  function byCardNow() { return !(T.tab === 'gift' && T.pay === 'balance'); }
  function getLine(dol, card) {
    if (!dol) return '';
    var b = card ? bonusTokens(dol) : 0;
    return card ? money(dol) + ' gets you <b>◆ ' + fmt(tokensFor(dol, true)) + '</b>' + (b ? ' (' + fmt(dol * PER_DOLLAR) + ' + <b>' + fmt(b) + ' bonus</b>)' : '') + '.' +
        (bonusPct(dol) < 15 ? ' <span>' + nextBonus(dol) + '</span>' : '')
      : 'Sends <b>◆ ' + fmt(dol * PER_DOLLAR) + '</b> from your balance.';
  }
  function nextBonus(d) {
    var step = d < 50 ? [50, 5] : d < 100 ? [100, 10] : [250, 15];
    return 'Spend ' + money(step[0]) + ' for +' + step[1] + '% bonus.';
  }
  function goLabel() {
    var dol = amount(), n = tokensFor(dol, byCardNow());
    if (T.tab === 'self') return 'Buy ◆ ' + fmt(n) + ' · ' + money(dol) + ' →';
    return T.pay === 'balance' ? 'Send ◆ ' + fmt(n) + ' from my balance →' : 'Pay ' + money(dol) + ' & send ◆ ' + fmt(n) + ' →';
  }
  function sideOnly() {
    if (T.tab === 'redeem' || T.sent) return;
    var gift = T.tab === 'gift';
    var gl = document.getElementById('tk-get'); if (gl) gl.innerHTML = getLine(amount(), byCardNow());
    document.getElementById('tk-side').innerHTML = card({ gift: gift, tokens: tokensFor(amount(), byCardNow()), to: T.name, from: senderName(), message: gift ? T.message : '', design: T.attach ? studio() : null, theme: gift ? T.theme : 'black' });
    var go = document.getElementById('tk-go'); if (go) go.textContent = goLabel();
  }

  function redeemHTML() {
    var p = T.preview;
    return '<label class="rq-label">Gift code</label>' +
      '<div class="tk-redeem"><input class="rq-input" data-t="code" placeholder="XXXX-XXXX-XXXX-XXXX" value="' + esc(T.code) + '" autocapitalize="characters" spellcheck="false">' +
      '<button type="button" class="rq-back" onclick="plusTokensLookup()">Look up</button></div>' +
      '<div class="rq-err" id="tk-err" role="alert"></div>' +
      (p ? (p.status === 'sent'
        ? '<p class="rq-p" style="margin-top:1rem"><b>' + esc(p.from) + '</b> sent you <b>◆ ' + fmt(p.tokens) + '</b>. Claim them into your balance to spend on P.L.U.S.</p>' +
          '<button type="button" class="rq-next tk-go" onclick="plusTokensClaim()">Claim ◆ ' + fmt(p.tokens) + ' →</button>'
        : '<p class="rq-p" style="margin-top:1rem">' + (p.status === 'claimed' ? 'This gift has already been claimed.' : 'This gift was cancelled by the sender.') + '</p>') : '');
  }

  function sentHTML() {
    var s = T.sent;
    if (s.kind === 'self') {
      return '<div class="rq-kicker">// TOP UP COMPLETE</div><h2 class="rq-h">◆ ' + fmt(s.tokens) + ' added.</h2>' +
        '<p class="rq-p">Your balance is now <b>◆ ' + fmt(tokens()) + '</b>. Use it to pay order deposits and balances in <b>Dashboard → Orders</b>, or send some as a gift.</p>' +
        '<div class="rq-done-btns"><button class="rq-next" onclick="plusTokensReset(\'gift\')">Send a gift</button><button class="rq-back" onclick="showPage(\'profile\')">Go to my orders</button></div>';
    }
    if (s.kind === 'claimed') {
      return '<div class="rq-kicker">// CLAIMED</div><h2 class="rq-h">◆ ' + fmt(s.tokens) + ' is yours.</h2>' +
        '<p class="rq-p">Your balance is now <b>◆ ' + fmt(tokens()) + '</b>. Design something and get it made: tokens pay order deposits and balances.</p>' +
        '<div class="rq-done-btns"><button class="rq-next" onclick="showPage(\'studio\')">Open the Design Studio</button><button class="rq-back" onclick="plusOpenRequest && plusOpenRequest()">Get something made</button></div>';
    }
    var link = location.origin + location.pathname + '?gift=' + encodeURIComponent(s.code || '');
    return '<div class="rq-kicker">// GIFT SENT</div><h2 class="rq-h">On its way to ' + esc(s.card.to || s.email) + '.</h2>' +
      (s.code ? '<p class="rq-p">' + (GIFT_EMAILS ? 'We emailed <b>' + esc(s.email) + '</b> their claim link. You can share it yourself too:' : 'Send <b>' + esc(s.card.to || s.email) + '</b> this claim link:') + '</p>' +
        '<div class="tk-share"><input class="rq-input" readonly value="' + esc(link) + '" onclick="this.select()"><button class="rq-back" onclick="plusTokensCopy(this)" data-link="' + esc(link) + '">Copy</button>' +
        (navigator.share ? '<button class="rq-back" onclick="plusTokensShare(this)" data-link="' + esc(link) + '">Share</button>' : '') + '</div>' +
        '<p class="rq-hint">Code: <b class="tk-code">' + esc(s.code) + '</b>. Unclaimed gifts can be cancelled from your history and the tokens come back to you.</p>'
        : '<p class="rq-p">Your payment went through. The gift link will appear in your history below in a moment.</p>') +
      '<div class="rq-done-btns"><button class="rq-next" onclick="plusTokensReset(\'gift\')">Send another</button></div>';
  }

  /* ── events ──────────────────────────────────────────────────────── */
  document.addEventListener('click', function (e) {
    var b = e.target.closest('#page-tokens [data-tab], #page-tokens [data-pack], #page-tokens [data-theme], #page-tokens [data-pay]');
    if (!b || b.disabled) return;
    if (b.dataset.tab) { T.tab = b.dataset.tab; T.sent = null; render(); return; }
    if (b.dataset.pack) { T.pack = +b.dataset.pack; T.custom = ''; render(); return; }
    if (b.dataset.theme) { T.theme = b.dataset.theme; render(); return; }
    if (b.dataset.pay) { T.pay = b.dataset.pay; render(); }
  });
  document.addEventListener('input', function (e) {
    var t = e.target; if (!t.closest || !t.closest('#page-tokens') || !t.dataset.t) return;
    var k = t.dataset.t;
    if (k === 'attach') { T.attach = t.checked; sideOnly(); return; }
    T[k] = k === 'custom' ? t.value.replace(/[^\d]/g, '').slice(0, 4) : t.value;
    if (k === 'custom') {
      if (t.value !== T.custom) t.value = T.custom;
      document.querySelectorAll('#page-tokens .tk-pack').forEach(function (p) { p.classList.toggle('on', T.custom !== '' ? p.classList.contains('tk-custom') : +p.dataset.pack === T.pack); });
    }
    if (k === 'message') { var l = document.getElementById('tk-left'); if (l) l.textContent = 280 - T.message.length; }
    if (k === 'code') { T.preview = null; return; }
    sideOnly();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target.dataset && e.target.dataset.t === 'code' && e.target.closest('#page-tokens')) plusTokensLookup();
  });

  function setErr(m) { var e = document.getElementById('tk-err'); if (e) { e.textContent = m || ''; e.style.display = m ? 'block' : 'none'; } }
  function busy(on, label) { var g = document.getElementById('tk-go'); if (g) { g.disabled = on; if (label) g.textContent = label; } }

  window.plusTokensReset = function (tab) { T.sent = null; T.tab = tab || 'gift'; T.message = ''; T.name = ''; T.email = ''; T.attach = false; render(); };
  window.plusTokensCopy = function (b) {
    var l = b.dataset.link;
    (navigator.clipboard ? navigator.clipboard.writeText(l) : Promise.reject()).then(function () { toast('Link copied'); }, function () { window.prompt('Copy this link:', l); });
  };
  window.plusTokensShare = function (b) { navigator.share({ title: 'You got P.L.U.S. Tokens', text: 'I sent you P.L.U.S. Tokens. Claim them here:', url: b.dataset.link }).catch(function () {}); };

  window.plusTokensGo = function () {
    var dol = amount(), gift = T.tab === 'gift', fromBal = gift && T.pay === 'balance';
    if (!(dol >= (fromBal ? 1 : 5)) || dol > (fromBal ? 3000 : 2000)) { setErr(fromBal ? 'Send between ◆ 10 and ◆ 30,000.' : 'Buy between $5 and $2,000 of tokens.'); return; }
    var n = tokensFor(dol, !fromBal);
    if (gift) {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(T.email.trim())) { setErr('Add their email so they can claim it.'); return; }
      var u = user();
      if (u && u.email && u.email.toLowerCase() === T.email.trim().toLowerCase()) { setErr('That\'s your own email: use Top up instead.'); return; }
    }
    setErr('');
    signedIn(async function () {
      await refreshBalance();
      var giftData = gift ? {
        email: T.email.trim(), name: T.name.trim(), message: T.message.trim(), theme: T.theme,
        design: T.attach ? studio() : null, sender_name: senderName()
      } : null;
      var cardData = { gift: gift, tokens: n, to: T.name.trim(), from: senderName(), message: gift ? T.message.trim() : '', design: giftData && giftData.design, theme: gift ? T.theme : 'black' };
      if (fromBal) return sendFromBalance(n, giftData, cardData);
      payByCard(dol, n, giftData, cardData);
    });
  };

  async function sendFromBalance(n, g, cardData) {
    busy(true, 'Sending…');
    var r = await sb().rpc('plus_send_gift', { p_email: g.email, p_name: g.name, p_tokens: n, p_message: g.message, p_design: g.design, p_theme: g.theme, p_sender_name: g.sender_name });
    busy(false, goLabel());
    if (r.error) { setErr(cleanErr(r.error)); return; }
    cardData.code = r.data.code;
    T.sent = { kind: 'gift', code: r.data.code, email: g.email, card: cardData };
    await refreshBalance(); render(); loadHistory();
    toast('Gift sent: ◆ ' + fmt(n));
  }

  /* ── card checkout (Stripe Payment Element) ──────────────────────── */
  var pay = null;   // {elements, order_id, gift_id, n, gift, cardData}
  function payModal() {
    var m = document.getElementById('tk-pay');
    if (m) return m;
    document.body.insertAdjacentHTML('beforeend',
      '<div id="tk-pay" class="plus-pay" role="dialog" aria-modal="true" aria-labelledby="tk-pay-title" style="display:none">' +
      '<div class="plus-pay-box"><div class="plus-pay-head"><div><div class="plus-pay-kicker">// SECURE CHECKOUT</div><div class="plus-pay-title" id="tk-pay-title">Buy tokens</div></div>' +
      '<button class="plus-pay-x" aria-label="Close" onclick="plusTokensClosePay()">✕</button></div>' +
      '<div class="plus-pay-sum" id="tk-pay-sum"></div><div id="tk-pay-element" class="plus-pay-element"></div>' +
      '<div class="plus-pay-err" id="tk-pay-err" role="alert"></div>' +
      '<button class="plus-pay-btn" id="tk-pay-btn" onclick="plusTokensSubmitPay()">Pay</button>' +
      '<div class="plus-pay-note">Payments are processed by Stripe. P.L.U.S. never sees your card details.</div></div></div>');
    m = document.getElementById('tk-pay');
    m.addEventListener('click', function (e) { if (e.target === m) plusTokensClosePay(); });
    return m;
  }
  function payErr(m) { var e = document.getElementById('tk-pay-err'); e.textContent = m || ''; e.style.display = m ? 'block' : 'none'; }
  window.plusTokensClosePay = function () { var m = document.getElementById('tk-pay'); if (m) m.style.display = 'none'; document.body.style.overflow = ''; pay = null; };

  async function payByCard(dol, n, g, cardData) {
    var st = window.plusStripe && window.plusStripe();
    if (!st) { setErr('Card payments are not switched on yet.'); return; }
    var m = payModal();
    document.getElementById('tk-pay-title').textContent = g ? 'Send a token gift' : 'Buy tokens';
    document.getElementById('tk-pay-sum').innerHTML =
      '<div class="plus-pay-row"><span>Tokens</span><b>◆ ' + fmt(n) + '</b></div>' +
      (bonusTokens(dol) ? '<div class="plus-pay-row"><span>Includes bonus</span><b>+' + bonusPct(dol) + '% · ◆ ' + fmt(bonusTokens(dol)) + '</b></div>' : '') +
      (g ? '<div class="plus-pay-row"><span>Gift for</span><b>' + esc(g.name || g.email) + '</b></div>' : '') +
      '<div class="plus-pay-row due"><span>Total</span><b>' + money(dol) + '</b></div>';
    document.getElementById('tk-pay-element').innerHTML = '<div class="plus-pay-loading">Loading secure payment form…</div>';
    payErr('');
    var btn = document.getElementById('tk-pay-btn'); btn.disabled = true; btn.textContent = 'Pay ' + money(dol);
    m.style.display = 'flex'; document.body.style.overflow = 'hidden';

    var res;
    try { res = await sb().functions.invoke('create-payment', { body: { kind: 'tokens', dollars: dol, gift: g } }); }
    catch (e) { res = { error: e }; }
    if (!res || !res.data || !res.data.clientSecret) {
      document.getElementById('tk-pay-element').innerHTML = '';
      payErr(await fnError(res));
      return;
    }
    var dark = !document.documentElement.classList.contains('light');
    var elements = st.elements({
      clientSecret: res.data.clientSecret,
      appearance: { theme: dark ? 'night' : 'stripe', variables: {
        colorPrimary: dark ? '#F4F2EE' : '#111111', colorBackground: dark ? '#111111' : '#FFFFFF',
        colorText: dark ? '#F4F2EE' : '#111111', borderRadius: '0px', fontFamily: 'DM Mono, ui-monospace, monospace' } }
    });
    document.getElementById('tk-pay-element').innerHTML = '';
    elements.create('payment', { layout: 'tabs' }).mount('#tk-pay-element');
    pay = { elements: elements, order_id: res.data.order_id, gift_id: res.data.gift_id, n: n, gift: g, cardData: cardData };
    btn.disabled = false;
  }

  window.plusTokensSubmitPay = async function () {
    if (!pay) return;
    var st = window.plusStripe(), btn = document.getElementById('tk-pay-btn'), label = btn.textContent;
    payErr(''); btn.disabled = true; btn.textContent = 'Processing…';
    var back = location.origin + location.pathname + '?tokens_order=' + encodeURIComponent(pay.order_id);
    var r = await st.confirmPayment({ elements: pay.elements, redirect: 'if_required', confirmParams: { return_url: back } });
    if (r.error) { payErr(r.error.message || 'Your payment didn\'t go through.'); btn.disabled = false; btn.textContent = label; return; }
    var p = pay; plusTokensClosePay();
    toast('Payment received. Confirming…');
    var ok = await waitForOrder(p.order_id);
    await refreshBalance();
    if (p.gift) {
      var code = null;
      if (ok && p.gift_id) { var g = await sb().from('token_gifts').select('code,status').eq('id', p.gift_id).maybeSingle(); code = g.data && g.data.status === 'sent' ? g.data.code : null; }
      p.cardData.code = code;
      T.sent = { kind: 'gift', code: code, email: p.gift.email, card: p.cardData };
    } else {
      T.sent = { kind: 'self', tokens: p.n, card: Object.assign({}, p.cardData, { code: 'PAID' }) };
    }
    if (!ok) toast('Payment received. It can take a minute to show up.');
    showPage('tokens'); render(); loadHistory();
  };

  // The webhook marks the purchase paid a moment after Stripe confirms.
  async function waitForOrder(id) {
    for (var i = 0; i < 12; i++) {
      var r = await sb().from('token_orders').select('status').eq('id', id).maybeSingle();
      if (r.data && r.data.status === 'paid') return true;
      await new Promise(function (ok) { setTimeout(ok, 2000); });
    }
    return false;
  }

  /* ── redeem ──────────────────────────────────────────────────────── */
  window.plusTokensLookup = async function () {
    var raw = T.code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (raw.length !== 16) { setErr('Gift codes look like XXXX-XXXX-XXXX-XXXX.'); return; }
    var code = raw.match(/.{4}/g).join('-');
    var r = await sb().rpc('plus_gift_preview', { p_code: code });
    if (r.error || !r.data) { T.preview = null; render(); setErr('That gift code wasn\'t found. Check it and try again.'); return; }
    var d = r.data;
    T.code = code;
    T.preview = { gift: true, tokens: Number(d.tokens), to: d.recipient_name || 'you', from: d.sender_name, message: d.message, design: d.design, theme: d.theme, code: code, status: d.status };
    render();
  };
  window.plusTokensClaim = function () {
    var code = T.code;
    signedIn(async function () {
      var r = await sb().rpc('plus_claim_gift', { p_code: code });
      if (r.error) { showPage('tokens'); render(); setErr(cleanErr(r.error)); return; }
      await refreshBalance();
      T.sent = { kind: 'claimed', tokens: Number(r.data.tokens), card: Object.assign({}, T.preview, { code: 'CLAIMED' }) };
      T.preview = null; T.code = '';
      showPage('tokens'); render(); loadHistory();
      toast('◆ ' + fmt(r.data.tokens) + ' added to your balance');
    });
  };

  /* ── history ─────────────────────────────────────────────────────── */
  var KIND = { purchase: 'Bought', gift_sent: 'Gift sent', gift_received: 'Gift received', gift_returned: 'Gift cancelled', order_payment: 'Order payment', grant: 'From P.L.U.S.', adjustment: 'Adjustment' };
  async function loadHistory() {
    var el = document.getElementById('tk-history'); if (!el) return;
    if (tokens() == null) { el.innerHTML = ''; return; }
    var c = sb(), uid = null;
    try { uid = (await c.auth.getSession()).data.session.user.id; } catch (e) {}
    var res = await Promise.all([
      c.from('token_ledger').select('*').eq('user_id', uid).order('created_at', { ascending: false }).limit(50),
      c.from('token_gifts').select('*').eq('sender_id', uid).neq('status', 'pending_payment').order('created_at', { ascending: false }).limit(50)
    ]);
    var led = res[0].data || [], gifts = res[1].data || [];
    var link = function (code) { return location.origin + location.pathname + '?gift=' + encodeURIComponent(code); };
    el.innerHTML =
      '<div class="tk-hcol"><div class="ra-label">Activity</div>' + (led.length ? led.map(function (l) {
        var label = l.kind === 'order_payment' ? 'Order ' + String(l.ref || '').slice(0, 8).toUpperCase() + (l.note ? ' · ' + l.note : '') : (l.note || '');
        return '<div class="tk-row"><span><b>' + esc(KIND[l.kind] || l.kind) + '</b><i>' + (label ? esc(label) + ' · ' : '') + esc(new Date(l.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })) + '</i></span>' +
          '<em class="' + (l.cents > 0 ? 'plus' : 'minus') + '">' + (l.cents > 0 ? '+' : '−') + fmt(Math.abs(l.cents) / TOKEN_CENTS) + '</em></div>';
      }).join('') : '<div class="ra-empty small">No activity yet.</div>') + '</div>' +
      '<div class="tk-hcol"><div class="ra-label">Gifts you\'ve sent</div>' + (gifts.length ? gifts.map(function (g) {
        var st = { sent: 'WAITING TO BE CLAIMED', claimed: 'CLAIMED', cancelled: 'CANCELLED' }[g.status] || g.status;
        return '<div class="tk-row"><span><b>◆ ' + fmt(g.cents / TOKEN_CENTS) + ' → ' + esc(g.recipient_name || g.recipient_email) + '</b><i>' + esc(st) + ' · ' + esc(new Date(g.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) + '</i></span>' +
          (g.status === 'sent' ? '<span class="tk-row-btns"><button class="ra-btn" data-link="' + esc(link(g.code)) + '" onclick="plusTokensCopy(this)">Copy link</button><button class="ra-btn" onclick="plusTokensCancel(\'' + esc(g.id) + '\')">Cancel</button></span>' : '') + '</div>';
      }).join('') : '<div class="ra-empty small">No gifts sent yet.</div>') + '</div>';
  }
  window.plusTokensCancel = async function (id) {
    if (!confirm('Cancel this gift? The tokens come back to your balance and the link stops working.')) return;
    var r = await sb().rpc('plus_cancel_gift', { p_id: id });
    if (r.error) { toast(cleanErr(r.error)); return; }
    toast('Gift cancelled. Tokens returned.'); await refreshBalance(); loadHistory(); render();
  };

  /* ── pay an order with tokens (Orders tab) ───────────────────────── */
  // The P.L.U.S. service fee is added to production payments (plusFee from payments.js, fees.sql on the server)
  function withFee(dollars) {
    var base = Math.round(Number(dollars || 0) * 100);
    var fee = window.plusFee ? plusFee.cents(base) : 0;
    return { base: base, fee: fee, all: base + fee, pct: window.plusFee ? plusFee.pct() : 0 };
  }
  function confirmTokens(what, f) {
    return confirm('Pay ' + what + ' with tokens?\n\n' + money(f.base / 100) + ' + ' + money(f.fee / 100) + ' P.L.U.S. service fee (' + f.pct + '%)\n= ◆ ' + fmt(Math.round(f.all / TOKEN_CENTS * 10) / 10) + ' tokens');
  }
  window.plusPayWithTokens = function (contractId, kind) {
    signedIn(async function () {
      if (window.plusFee) await plusFee.load();
      var c = await sb().from('contracts').select('*').eq('id', contractId).maybeSingle();
      var o = c.data; if (!o) { toast('Order not found.'); return; }
      var f = withFee(kind === 'deposit' ? o.deposit_amount : o.balance_amount);
      if (!confirmTokens(kind === 'deposit' ? 'the deposit' : 'the balance', f)) return;
      var r = await sb().rpc('plus_pay_with_tokens', { p_contract: contractId, p_kind: kind });
      if (r.error) { toast(cleanErr(r.error)); return; }
      toast(kind === 'deposit' ? 'Deposit paid with tokens. Your order is in production.' : 'Paid in full with tokens. Thank you!');
      await refreshBalance(); if (window.plusRenderOrders) plusRenderOrders();
    });
  };
  window.plusPayRequestWithTokens = function (requestId, kind) {
    signedIn(async function () {
      if (window.plusFee) await plusFee.load();
      var q = await sb().from('production_requests').select('*').eq('id', requestId).maybeSingle();
      var x = q.data; if (!x) { toast('Quote not found.'); return; }
      var base = window.plusRequestDue ? plusRequestDue(x, kind) : 0;
      if (!base) { toast('This payment isn’t due.'); return; }
      var f = withFee(base / 100);
      if (!confirmTokens(kind === 'deposit' ? 'the deposit for this studio quote' : 'the balance for this studio quote', f)) return;
      var r = await sb().rpc('plus_pay_request_with_tokens', { p_request: requestId, p_kind: kind });
      if (r.error) { toast(cleanErr(r.error)); return; }
      toast(kind === 'deposit' ? 'Deposit paid with tokens. Your piece is going into production.' : 'Paid in full with tokens. Thank you!');
      await refreshBalance(); if (window.plusRenderOrders) plusRenderOrders();
    });
  };

  /* ── open ────────────────────────────────────────────────────────── */
  window.plusOpenTokens = function (tab) {
    mount();
    if (tab) { T.tab = tab; T.sent = null; }
    showPage('tokens');
  };

  /* ── the old demo "credits" wallet now opens real tokens ─────────── */
  window.openCreditWallet = function () { plusOpenTokens('self'); };
  window.buyCredits = function () { plusOpenTokens('self'); };
  window.getCreditBalance = function () { return tokens() || 0; };
  window.updateCreditDisplay = paintBalance;
  window.awardCredits = function () {};      // rewards can only come from the server now
  window.spendCredits = function () { plusOpenTokens('self'); return false; };

  /* ════════════════════════════════════════════════════════════════
     STUDIO SIDE — admin Control center → TOKENS
  ════════════════════════════════════════════════════════════════ */
  function adminMount() {
    var reqTab = document.getElementById('admin-tab-requests') || document.querySelector('.admin-tab');
    if (!reqTab || document.getElementById('admin-tab-tokens')) return;
    reqTab.insertAdjacentHTML('afterend',
      '<button class="admin-tab" id="admin-tab-tokens" onclick="adminTab(this,\'tokens\')" style="padding:10px 20px;background:none;border:none;border-bottom:2px solid transparent;color:var(--muted);font-family:var(--fm);font-size:10px;letter-spacing:.1em;cursor:pointer;">TOKENS</button>');
    document.getElementById('admin-panel-jobs').insertAdjacentHTML('beforebegin', '<div id="admin-panel-tokens" style="display:none;"><div id="ta"></div></div>');
    var _tab = window.adminTab;
    window.adminTab = function (btn, tab) {
      _tab(btn, tab);
      document.getElementById('admin-panel-tokens').style.display = tab === 'tokens' ? 'block' : 'none';
      if (tab === 'tokens') adminLoad();
    };
  }
  async function adminLoad() {
    var el = document.getElementById('ta'); if (!el) return;
    el.innerHTML = '<div class="ra-empty">Loading tokens…</div>';
    var c = sb();
    var res = await Promise.all([
      c.from('token_ledger').select('*').order('created_at', { ascending: false }).limit(1000),
      c.from('token_gifts').select('*').order('created_at', { ascending: false }).limit(200),
      c.from('users').select('id,name,email'),
      c.from('token_orders').select('cents,bonus_cents').eq('status', 'paid').limit(5000)
    ]);
    if (res[0].error) {
      el.innerHTML = '<div class="ra-empty">Couldn\'t load tokens: ' + esc(res[0].error.message) +
        (/token_ledger/.test(res[0].error.message) ? '<br>Run <code>supabase/tokens.sql</code> in the Supabase SQL Editor first.' : '') + '</div>';
      return;
    }
    var led = res[0].data || [], gifts = res[1].data || [], people = {};
    (res[2].data || []).forEach(function (u) { people[u.id] = u.name || u.email; });
    var sum = function (f) { return led.filter(f).reduce(function (a, l) { return a + l.cents; }, 0) / TOKEN_CENTS; };
    var orders = (res[3] && res[3].data) || [];
    var sold = orders.reduce(function (a, o) { return a + o.cents; }, 0) / 100;   // dollars actually paid by card
    var bonus = orders.reduce(function (a, o) { return a + (o.bonus_cents || 0); }, 0) / TOKEN_CENTS;
    var outstanding = sum(function () { return true; });
    var waiting = gifts.filter(function (g) { return g.status === 'sent'; });
    var spent = -sum(function (l) { return l.kind === 'order_payment'; });
    el.innerHTML =
      '<div class="ta-stats">' +
        '<div><span>Sold by card</span><b>' + money(sold) + '</b><i>◆ ' + fmt(bonus) + ' given as pack bonus</i></div>' +
        '<div><span>In people\'s balances</span><b>◆ ' + fmt(outstanding) + '</b></div>' +
        '<div><span>Gifts waiting to be claimed</span><b>◆ ' + fmt(waiting.reduce(function (a, g) { return a + g.cents; }, 0) / TOKEN_CENTS) + '</b><i>' + waiting.length + ' gifts</i></div>' +
        '<div><span>Spent on orders</span><b>◆ ' + fmt(spent) + '</b></div>' +
      '</div>' +
      '<div class="ta-grid"><div>' +
        '<div class="ra-label">Give tokens</div>' +
        '<div class="ta-grant"><input class="rq-input" id="ta-email" type="email" placeholder="Their account email">' +
        '<input class="rq-input" id="ta-amt" inputmode="decimal" placeholder="◆ 250 tokens = $25 (use −250 to take back)">' +
        '<input class="rq-input" id="ta-note" placeholder="Note they\'ll see, e.g. Welcome gift" maxlength="300">' +
        '<button class="rq-next" onclick="plusTokensGrant()">Give tokens</button><span id="ta-out" class="rq-hint"></span></div>' +
        '<div class="ra-label">Recent gifts</div>' + (gifts.length ? gifts.slice(0, 40).map(function (g) {
          return '<div class="tk-row"><span><b>◆ ' + fmt(g.cents / TOKEN_CENTS) + ' · ' + esc(g.sender_name || people[g.sender_id] || 'Someone') + ' → ' + esc(g.recipient_name || g.recipient_email) + '</b>' +
            '<i>' + esc(g.status.replace('_', ' ').toUpperCase()) + ' · ' + esc(g.funded_by) + ' · ' + esc(new Date(g.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) + '</i></span></div>';
        }).join('') : '<div class="ra-empty small">No gifts yet.</div>') +
      '</div><div>' +
        '<div class="ra-label">All activity</div>' + (led.length ? led.slice(0, 80).map(function (l) {
          return '<div class="tk-row"><span><b>' + esc(people[l.user_id] || String(l.user_id).slice(0, 8)) + ' · ' + esc(KIND[l.kind] || l.kind) + '</b><i>' + (l.note ? esc(l.note) + ' · ' : '') + esc(new Date(l.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })) + '</i></span>' +
            '<em class="' + (l.cents > 0 ? 'plus' : 'minus') + '">' + (l.cents > 0 ? '+' : '−') + fmt(Math.abs(l.cents) / TOKEN_CENTS) + '</em></div>';
        }).join('') : '<div class="ra-empty small">No activity yet.</div>') +
      '</div></div>';
  }
  window.plusTokensGrant = async function () {
    var out = document.getElementById('ta-out');
    var email = document.getElementById('ta-email').value.trim(), amt = parseFloat(String(document.getElementById('ta-amt').value).replace(/[◆$,\s]/g, '').replace('−', '-'));
    if (!email || !amt) { out.textContent = 'Add an email and an amount.'; return; }
    out.textContent = 'Saving…';
    var r = await sb().rpc('plus_grant_tokens', { p_email: email, p_tokens: amt, p_note: document.getElementById('ta-note').value });
    if (r.error) { out.textContent = cleanErr(r.error); return; }
    toast((amt > 0 ? 'Gave ◆ ' : 'Took back ◆ ') + fmt(Math.abs(amt)) + '. Their balance: ◆ ' + fmt(r.data.balance));
    adminLoad();
  };

  /* ── ways in ─────────────────────────────────────────────────────── */
  function entryPoints() {
    var after = document.getElementById('nav-request') || document.querySelector('#nav-links .nav-link[onclick*="studio"]');
    if (after && !document.getElementById('nav-tokens')) {
      after.insertAdjacentHTML('afterend', '<button class="nav-link tk-nav" id="nav-tokens" onclick="plusOpenTokens()">Tokens</button>');
    }
    var mob = document.getElementById('mob-request') || document.querySelector('[onclick*="showPage(\'studio\');closeMobileMenu()"]');
    if (mob && !document.getElementById('mob-tokens')) {
      var b = mob.cloneNode(true); b.id = 'mob-tokens'; b.textContent = 'Tokens & Gifts';
      b.setAttribute('onclick', 'plusOpenTokens();closeMobileMenu()'); mob.insertAdjacentElement('afterend', b);
    }
  }

  // Arriving from a gift link (?gift=CODE) or back from a bank page (?tokens_order=)
  function handleUrl() {
    var q = new URLSearchParams(location.search);
    var code = q.get('gift'), order = q.get('tokens_order');
    if (!code && !order) return;
    q.delete('gift'); q.delete('tokens_order'); q.delete('payment_intent'); q.delete('payment_intent_client_secret'); q.delete('redirect_status');
    history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
    if (code) { T.tab = 'redeem'; T.code = code.toUpperCase(); plusOpenTokens(); plusTokensLookup(); }
    else if (order) {
      plusOpenTokens();
      toast('Confirming your payment…');
      waitForOrder(order).then(function (ok) { refreshBalance(); loadHistory(); toast(ok ? 'Payment confirmed.' : 'Payment received. It can take a minute to show up.'); });
    }
  }

  /* ── start ───────────────────────────────────────────────────────── */
  mount();
  entryPoints();
  adminMount();
  var _show = window.showPage;
  window.showPage = function (id) {
    var r = _show.apply(this, arguments);
    if (id === 'tokens') { render(); refreshBalance().then(function () { render(); loadHistory(); }); }
    else if (id === 'profile') refreshBalance();
    return r;
  };
  var c0 = sb();
  if (c0) c0.auth.onAuthStateChange(function (ev) {
    if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') setTimeout(function () {
      refreshBalance().then(function () {
        var pg = document.getElementById('page-tokens');
        if (pg && pg.classList.contains('active')) { render(); loadHistory(); }
      });
    }, 0);
  });
  refreshBalance();
  handleUrl();
})();
