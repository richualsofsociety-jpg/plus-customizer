/*
  P.L.U.S. production requests — "Get it made".

  Customer side: a six-step form (project → garment → quantities →
  decoration → files & timing → contact) with a live spec sheet beside it.
  Photos and artwork upload straight to the private "requests" bucket.
  Anyone can send one; no account needed.

  Studio side: a REQUESTS tab in the admin Control center with every
  request as a spec sheet, its files, and a sourcing sheet (suppliers,
  unit costs, lead times) that works out cost, margin and a quote.

  Database rules: supabase/requests.sql. Email alerts: the notify-request
  Edge Function.
*/
(function () {
  'use strict';

  var sb = function () { return typeof getSupabase === 'function' ? getSupabase() : null; };
  var toast = function (m) { if (typeof showToast === 'function') showToast(m); };
  var user = function () { try { return currentUser || null; } catch (e) { return null; } };
  var PRODUCTS = typeof products !== 'undefined' ? products : [];
  var COLORS = typeof colors !== 'undefined' ? colors : [];
  var BUCKET = 'requests';
  var DRAFT = 'plus_request_draft_v1';
  var MAX_FILES = 12, MAX_MB = 25;

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
    });
  }
  var ref = function (id) { return 'REQ-' + String(id).replace(/-/g, '').slice(0, 6).toUpperCase(); };
  var fmtBytes = function (n) { return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; };
  var money = function (n) { return '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var product = function (id) { return PRODUCTS.find(function (p) { return p.id === id; }); };
  function fabricNames(p) {
    return (p && p.fabrics || []).map(function (f) { return typeof f === 'string' ? f : f.n; });
  }

  /* ── options ─────────────────────────────────────────────────────── */
  var SERVICES = [
    { id: 'ai',       t: 'AI design → real piece', d: 'Upload an image you made with AI. We work out how to make it and match a verified producer.' },
    { id: 'decorate', t: 'Blanks + decoration', d: 'Print, embroider or dye on ready-made blanks.' },
    { id: 'cutsew',   t: 'Cut & sew',           d: 'Made from scratch to your pattern or reference.' },
    { id: 'sample',   t: 'Sample / prototype',  d: 'One-offs to perfect fit and finish before a run.' },
    { id: 'source',   t: 'Sourcing only',       d: 'We find the blanks, fabric or trims for you.' }
  ];
  var SOURCES = [
    { id: 'plus',     t: 'P.L.U.S. sources it',   d: 'We find the best blank or fabric for the price.' },
    { id: 'specific', t: 'A specific brand/style', d: 'e.g. a certain blank, mill or fabric you love.' },
    { id: 'supply',   t: "I'll send the garments", d: 'You ship us your own blanks to decorate.' }
  ];
  var FITS = ['Regular', 'Oversized', 'Boxy', 'Cropped', 'Slim', 'Relaxed', 'Not sure'];
  var SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', 'OS'];
  var METHODS = ['Screen print', 'Embroidery', 'DTG', 'Puff print', 'Heat transfer', 'Sublimation', 'Garment dye', 'Distressing', 'Patches', 'Not sure yet'];
  var PLACES = ['Front', 'Back', 'Left chest', 'Sleeve', 'Neck / nape', 'Hem', 'All-over'];
  var TRIMS = ['Custom neck label', 'Woven label', 'Hang tags', 'Size stickers', 'Custom packaging', 'Folding & bagging'];
  var BUDGETS = ['Under $500', '$500 – $1k', '$1k – $2.5k', '$2.5k – $5k', '$5k – $10k', '$10k+', 'Not sure yet'];
  var CONTACT = ['Email', 'Text', 'Call'];
  var STEPS = ['Project', 'Garment', 'Quantities', 'Decoration', 'Files & timing', 'Contact'];

  /* ── state ───────────────────────────────────────────────────────── */
  function fresh() {
    return {
      id: uuid(), step: 0,
      service: '', project_name: '', brand: '', about: '',
      garment: '', garment_other: '', source: 'plus', blank_style: '', fabric: '', weight: '',
      colors: [], color_other: '', fit: '',
      sizes: {}, samples: false, sample_qty: '',
      methods: [], places: [], art_colors: '', trims: [],
      files: [], links: '', deadline: '', flexible: false, budget: '', unit_target: '', ship_to: '',
      name: '', email: '', phone: '', contact_pref: 'Email', instagram: '', notes: '',
      studio: null
    };
  }
  var F = load() || fresh();
  var uploading = 0, sending = false;

  function load() {
    try {
      var d = JSON.parse(localStorage.getItem(DRAFT) || 'null');
      if (!d || !d.id) return null;
      // an upload cut off by a reload never finished
      d.files = (d.files || []).filter(function (f) { return f.status === 'ok' && f.path; });
      return Object.assign(fresh(), d);
    }
    catch (e) { return null; }
  }
  function save() { try { localStorage.setItem(DRAFT, JSON.stringify(F)); } catch (e) {} }
  function total() {
    var n = 0; SIZES.forEach(function (s) { n += Math.max(0, parseInt(F.sizes[s], 10) || 0); }); return n;
  }
  function garmentName() {
    if (F.garment === 'other') return F.garment_other || 'Other';
    var p = product(F.garment); return p ? p.name : '';
  }
  function colorList() { return F.colors.concat(F.color_other ? [F.color_other] : []); }
  function opt(list, id) { var o = list.find(function (x) { return x.id === id; }); return o ? o.t : ''; }

  /* ── page ────────────────────────────────────────────────────────── */
  function mount() {
    if (document.getElementById('page-request')) return;
    var page = document.createElement('div');
    page.className = 'screen'; page.id = 'page-request';
    page.innerHTML =
      '<div class="rq-wrap">' +
        '<div class="rq-head">' +
          '<div class="rq-kicker">// PRODUCTION REQUEST</div>' +
          '<h1 class="rq-title">Let\'s get it <em>made.</em></h1>' +
          '<p class="rq-sub">Tell us what you\'re making. We source the blanks, fabric and trims, line up the right studio, and send you a full quote within 24 hours. Free, no commitment.</p>' +
        '</div>' +
        '<div class="rq-layout">' +
          '<div class="rq-main">' +
            '<ol class="rq-steps" id="rq-steps"></ol>' +
            '<form class="rq-form" id="rq-form" novalidate onsubmit="event.preventDefault()"></form>' +
            '<div class="rq-err" id="rq-err" role="alert"></div>' +
            '<div class="rq-nav">' +
              '<button type="button" class="rq-back" id="rq-back" onclick="plusRequestStep(-1)">← Back</button>' +
              '<span class="rq-save" id="rq-save">Draft saved on this device</span>' +
              '<button type="button" class="rq-next" id="rq-next" onclick="plusRequestStep(1)">Continue →</button>' +
            '</div>' +
          '</div>' +
          '<aside class="rq-sheet" id="rq-sheet" aria-label="Your spec sheet"></aside>' +
        '</div>' +
      '</div>';
    var anchor = document.getElementById('page-contact') || document.querySelector('.screen');
    anchor.parentNode.insertBefore(page, anchor);
  }

  /* ── field helpers ───────────────────────────────────────────────── */
  function label(t, hint) { return '<label class="rq-label">' + t + (hint ? ' <span>' + hint + '</span>' : '') + '</label>'; }
  function input(key, ph, type, extra) {
    return '<input class="rq-input" type="' + (type || 'text') + '" data-k="' + key + '" value="' + esc(F[key]) + '" placeholder="' + esc(ph || '') + '"' + (extra || '') + '>';
  }
  function cards(key, list) {
    return '<div class="rq-cards">' + list.map(function (o) {
      return '<button type="button" class="rq-card' + (F[key] === o.id ? ' on' : '') + '" data-pick="' + key + '" data-v="' + o.id + '">' +
        '<b>' + esc(o.t) + '</b><span>' + esc(o.d) + '</span></button>';
    }).join('') + '</div>';
  }
  function chips(key, list, multi) {
    return '<div class="rq-chips">' + list.map(function (v) {
      var on = multi ? F[key].indexOf(v) !== -1 : F[key] === v;
      return '<button type="button" class="rq-chip' + (on ? ' on' : '') + '" data-' + (multi ? 'tog' : 'pick') + '="' + key + '" data-v="' + esc(v) + '" aria-pressed="' + on + '">' + esc(v) + '</button>';
    }).join('') + '</div>';
  }

  /* ── steps ───────────────────────────────────────────────────────── */
  var VIEWS = [
    function project() {
      return '<h2 class="rq-h">What are we making?</h2>' +
        cards('service', SERVICES) +
        '<div class="rq-row">' +
          '<div>' + label('Project name', 'optional') + input('project_name', 'e.g. Spring drop, Tour merch, Team kit') + '</div>' +
          '<div>' + label('Brand / company', 'optional') + input('brand', 'Your brand') + '</div>' +
        '</div>' +
        label('Tell us about it', 'the vibe, who it\'s for, anything we should know') +
        '<textarea class="rq-input" data-k="about" rows="4" placeholder="A heavyweight boxy tee with a cracked puff print on the back, for our pop-up in March…">' + esc(F.about) + '</textarea>';
    },
    function garment() {
      var studio = readStudio();
      var p = product(F.garment);
      return '<h2 class="rq-h">Pick your blank</h2>' +
        (studio ? '<button type="button" class="rq-studio" onclick="plusRequestUseStudio()"><b>Use my Design Studio design</b><span>' +
          esc((product(studio.productId) || {}).name || 'Design') + ' · ' + esc(studio.color || '') + (F.studio ? ' · attached ✓' : '') + '</span></button>' : '') +
        '<div class="rq-garments">' + PRODUCTS.map(function (q) {
          return '<button type="button" class="rq-g' + (F.garment === q.id ? ' on' : '') + '" data-pick="garment" data-v="' + q.id + '">' +
            '<span class="rq-g-img">' + mockup(q.id, null) + '</span><span class="rq-g-n">' + esc(q.name) + '</span></button>';
        }).join('') +
        '<button type="button" class="rq-g rq-g-other' + (F.garment === 'other' ? ' on' : '') + '" data-pick="garment" data-v="other"><span class="rq-g-img">+</span><span class="rq-g-n">Something else</span></button>' +
        '</div>' +
        (F.garment === 'other' ? label('What is it?') + input('garment_other', 'e.g. Varsity jacket, tank top, apron') : '') +
        label('Where should the blank come from?') + cards('source', SOURCES) +
        (F.source === 'specific' ? label('Brand / style / fabric', 'as specific as you like') + input('blank_style', 'e.g. 6.5oz garment-dyed heavyweight tee, boxy fit') : '') +
        '<div class="rq-row">' +
          '<div>' + label('Fabric') + '<select class="rq-input" data-k="fabric"><option value="">No preference</option>' +
            fabricNames(p).concat(['Other — see notes']).map(function (f) { return '<option' + (F.fabric === f ? ' selected' : '') + '>' + esc(f) + '</option>'; }).join('') +
          '</select></div>' +
          '<div>' + label('Weight', 'optional') + input('weight', 'e.g. 280 GSM / heavyweight') + '</div>' +
        '</div>' +
        label('Colors', 'pick any') +
        '<div class="rq-swatches">' + COLORS.map(function (c) {
          var on = F.colors.indexOf(c.n) !== -1;
          return '<button type="button" class="rq-sw' + (on ? ' on' : '') + '" data-tog="colors" data-v="' + esc(c.n) + '" title="' + esc(c.n) + '" aria-label="' + esc(c.n) + '" aria-pressed="' + on + '" style="--c:' + esc(c.h) + '"></button>';
        }).join('') + '</div>' +
        input('color_other', 'Another color, Pantone or reference (optional)') +
        label('Fit') + chips('fit', FITS);
    },
    function quantities() {
      var n = total();
      return '<h2 class="rq-h">How many?</h2>' +
        '<p class="rq-p">Enter a quantity for each size. Leave the rest empty.</p>' +
        '<div class="rq-sizes">' + SIZES.map(function (s) {
          return '<label class="rq-size"><span>' + s + '</span><input class="rq-input" type="number" min="0" inputmode="numeric" data-size="' + s + '" value="' + esc(F.sizes[s] || '') + '" placeholder="0"></label>';
        }).join('') + '</div>' +
        '<div class="rq-total"><span>TOTAL UNITS</span><b id="rq-total">' + n + '</b></div>' +
        '<p class="rq-hint" id="rq-moq">' + moqHint(n) + '</p>' +
        '<label class="rq-check"><input type="checkbox" data-k="samples"' + (F.samples ? ' checked' : '') + '> <span>I\'d like a sample first</span></label>' +
        (F.samples ? '<div class="rq-row"><div>' + label('How many samples?') + input('sample_qty', 'e.g. 1 per color', 'text') + '</div><div></div></div>' : '');
    },
    function decoration() {
      return '<h2 class="rq-h">Decoration &amp; finishing</h2>' +
        label('Methods', 'pick any') + chips('methods', METHODS, true) +
        label('Placements') + chips('places', PLACES, true) +
        '<div class="rq-row"><div>' + label('Colors in the artwork', 'for screen print') + input('art_colors', 'e.g. 2 colors', 'text') + '</div><div></div></div>' +
        label('Labels, tags &amp; packaging') + chips('trims', TRIMS, true);
    },
    function filesTiming() {
      return '<h2 class="rq-h">Files &amp; timing</h2>' +
        label(F.service === 'ai' ? 'Your AI design (and any references)' : 'Artwork, references, photos', 'up to ' + MAX_FILES + ' files, ' + MAX_MB + ' MB each') +
        (F.service === 'ai' ? '<p class="rq-fine" style="margin:-4px 0 10px">Upload the biggest version of the image you have. If the AI tool gave you several versions, add the ones you like most.</p>' : '') +
        '<label class="rq-drop" id="rq-drop"><input type="file" id="rq-file" multiple accept="image/*,.pdf,.ai,.eps,.psd,.svg,.zip" hidden>' +
          '<b>Drop files here or tap to upload</b><span>PNG, JPG, HEIC, PDF, AI, PSD, SVG, ZIP — sketches, mood boards and photos of things you love all help.</span></label>' +
        '<div class="rq-files" id="rq-files">' + filesHTML() + '</div>' +
        label('Links', 'Drive, Dropbox, Pinterest, Instagram') +
        '<textarea class="rq-input" data-k="links" rows="2" placeholder="One per line">' + esc(F.links) + '</textarea>' +
        '<div class="rq-row">' +
          '<div>' + label('Need it by') + input('deadline', '', 'date', ' min="' + new Date().toISOString().slice(0, 10) + '"') +
            '<label class="rq-check small"><input type="checkbox" data-k="flexible"' + (F.flexible ? ' checked' : '') + '> <span>Date is flexible</span></label></div>' +
          '<div>' + label('Ship to', 'city / ZIP') + input('ship_to', 'e.g. Los Angeles, 90028') + '</div>' +
        '</div>' +
        label('Budget for the whole order') + chips('budget', BUDGETS) +
        '<div class="rq-row"><div>' + label('Target price per piece', 'optional') + input('unit_target', 'e.g. $18') + '</div><div></div></div>';
    },
    function contact() {
      var u = user();
      if (u) { if (!F.name && u.name) F.name = u.name; if (!F.email && u.email) F.email = u.email; }
      return '<h2 class="rq-h">Where do we send your quote?</h2>' +
        '<div class="rq-row">' +
          '<div>' + label('Name') + input('name', 'Your name', 'text', ' autocomplete="name" required') + '</div>' +
          '<div>' + label('Email') + input('email', 'you@example.com', 'email', ' autocomplete="email" required') + '</div>' +
        '</div>' +
        '<div class="rq-row">' +
          '<div>' + label('Phone', 'optional') + input('phone', '(555) 555-5555', 'tel', ' autocomplete="tel"') + '</div>' +
          '<div>' + label('Instagram', 'optional') + input('instagram', '@yourbrand') + '</div>' +
        '</div>' +
        label('Best way to reach you') + chips('contact_pref', CONTACT) +
        label('Anything else?', 'optional') +
        '<textarea class="rq-input" data-k="notes" rows="3" placeholder="Questions, must-haves, deal-breakers…">' + esc(F.notes) + '</textarea>' +
        '<div class="rq-review">' + reviewHTML() + '</div>' +
        '<p class="rq-fine">By sending this you agree we can contact you about this project. Your files stay private to you and the P.L.U.S. team.</p>';
    }
  ];

  function moqHint(n) {
    if (!n) return 'Most decoration runs start at 12–24 pieces; cut &amp; sew usually starts at 50. Samples can be one-offs.';
    if (n < 12 && F.service !== 'sample') return 'Small run: we\'ll check which studios take orders this size (or suggest samples first).';
    return n >= 250 ? 'Nice — at this volume we can usually get better unit pricing.' : 'Good run size.';
  }

  /* ── render ──────────────────────────────────────────────────────── */
  function render() {
    mount();
    var s = F.step;
    document.getElementById('rq-steps').innerHTML = STEPS.map(function (t, i) {
      return '<li class="' + (i === s ? 'on' : i < s ? 'done' : '') + '"><button type="button" data-goto="' + i + '"' + (i > s ? ' disabled' : '') + '><i>' + (i < s ? '✓' : String(i + 1).padStart(2, '0')) + '</i><span>' + t + '</span></button></li>';
    }).join('');
    document.getElementById('rq-form').innerHTML = VIEWS[s]();
    document.getElementById('rq-back').style.visibility = s === 0 ? 'hidden' : 'visible';
    var next = document.getElementById('rq-next');
    next.textContent = s === STEPS.length - 1 ? 'Send request →' : 'Continue →';
    next.classList.toggle('send', s === STEPS.length - 1);
    setErr('');
    if (s === 4) bindDrop();
    sheet();
  }

  function sheet() {
    var el = document.getElementById('rq-sheet'); if (!el) return;
    var n = total(), cl = colorList(), firstHex = (COLORS.find(function (c) { return c.n === F.colors[0]; }) || {}).h;
    var rows = [
      ['Service', opt(SERVICES, F.service)],
      ['Garment', garmentName()],
      ['Blank', F.garment ? (F.source === 'specific' ? (F.blank_style || 'Specific style') : opt(SOURCES, F.source)) : ''],
      ['Fabric', [F.fabric, F.weight].filter(Boolean).join(' · ')],
      ['Colors', cl.join(', ')],
      ['Fit', F.fit],
      ['Units', n ? n + sizeBreakdown() : ''],
      ['Samples', F.samples ? (F.sample_qty || 'Yes') : ''],
      ['Decoration', F.methods.join(', ')],
      ['Placement', F.places.join(', ')],
      ['Finishing', F.trims.join(', ')],
      ['Files', F.files.length ? F.files.length + ' attached' : ''],
      ['Need by', F.deadline ? F.deadline + (F.flexible ? ' (flexible)' : '') : ''],
      ['Budget', F.budget]
    ];
    el.innerHTML =
      '<div class="rq-sheet-top"><span>SPEC SHEET</span><span>' + ref(F.id) + '</span></div>' +
      '<div class="rq-sheet-img">' + (F.garment && F.garment !== 'other' ? mockup(F.garment, firstHex) : '<div class="rq-sheet-ph">' + (F.garment === 'other' ? esc(F.garment_other || 'Custom piece') : 'Pick a garment') + '</div>') + '</div>' +
      (F.project_name ? '<div class="rq-sheet-name">' + esc(F.project_name) + '</div>' : '') +
      '<dl class="rq-dl">' + rows.map(function (r) {
        return '<div' + (r[1] ? '' : ' class="empty"') + '><dt>' + r[0] + '</dt><dd>' + (r[1] ? esc(r[1]) : '—') + '</dd></div>';
      }).join('') + '</dl>' +
      '<div class="rq-sheet-foot">' + (F.studio ? 'Design Studio design attached · ' : '') + 'Quote in 24h · No payment now</div>';
  }
  function sizeBreakdown() {
    var parts = SIZES.filter(function (s) { return parseInt(F.sizes[s], 10) > 0; }).map(function (s) { return s + ' ' + parseInt(F.sizes[s], 10); });
    return parts.length ? ' (' + parts.join(' / ') + ')' : '';
  }
  function reviewHTML() {
    var missing = [];
    if (!F.service) missing.push('what we\'re making');
    if (!F.garment) missing.push('a garment');
    if (!total() && F.service !== 'source') missing.push('quantities');
    return '<div class="rq-review-h">READY TO SEND</div>' +
      '<p>' + esc(garmentName() || 'Your piece') + (total() ? ' × ' + total() : '') + (F.methods.length ? ' · ' + esc(F.methods.join(', ')) : '') +
      (F.files.length ? ' · ' + F.files.length + ' file' + (F.files.length > 1 ? 's' : '') : '') + '</p>' +
      (missing.length ? '<p class="rq-warn">Still missing: ' + esc(missing.join(', ')) + '. You can send anyway and we\'ll ask.</p>' : '');
  }
  function mockup(id, hex) {
    if (!window.PLUSMockup || PLUSMockup.ids.indexOf(id) === -1) {
      var p = product(id); return '<span class="rq-emoji">' + (p ? p.icon : '✦') + '</span>';
    }
    // plain blank (no print) in the chosen color
    var p = product(id);
    return PLUSMockup.svg(id, { color: hex || (PLUSMockup.looks[id] || {}).color, label: p ? p.name : id });
  }

  /* ── files ───────────────────────────────────────────────────────── */
  function filesHTML() {
    return F.files.map(function (f, i) {
      var img = f.preview ? '<img src="' + esc(f.preview) + '" alt="">' : '<span>' + esc((f.name.split('.').pop() || 'file').toUpperCase().slice(0, 4)) + '</span>';
      return '<div class="rq-file' + (f.status === 'up' ? ' busy' : f.status === 'err' ? ' bad' : '') + '">' +
        '<div class="rq-file-th">' + img + '</div>' +
        '<div class="rq-file-meta"><b>' + esc(f.name) + '</b><span>' + (f.status === 'up' ? 'Uploading…' : f.status === 'err' ? esc(f.err || 'Upload failed') : fmtBytes(f.size)) + '</span></div>' +
        '<button type="button" class="rq-file-x" aria-label="Remove ' + esc(f.name) + '" onclick="plusRequestRemoveFile(' + i + ')">✕</button></div>';
    }).join('');
  }
  function refreshFiles() { var el = document.getElementById('rq-files'); if (el) el.innerHTML = filesHTML(); sheet(); }
  function bindDrop() {
    var drop = document.getElementById('rq-drop'), inp = document.getElementById('rq-file');
    inp.onchange = function () { addFiles(inp.files); inp.value = ''; };
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { addFiles(e.dataTransfer.files); });
  }
  function addFiles(list) {
    Array.prototype.forEach.call(list || [], function (file) {
      if (F.files.length >= MAX_FILES) { setErr('Up to ' + MAX_FILES + ' files. Add a Drive or Dropbox link for more.'); return; }
      if (file.size > MAX_MB * 1048576) { setErr(file.name + ' is over ' + MAX_MB + ' MB. Add it as a link instead.'); return; }
      var f = { name: file.name, size: file.size, type: file.type || 'application/octet-stream', status: 'up' };
      F.files.push(f);
      if (/^image\/(png|jpe?g|webp|gif)$/.test(file.type) && file.size < 8 * 1048576) {
        var rd = new FileReader();
        rd.onload = function () { shrink(rd.result, function (small) { f.preview = small; refreshFiles(); save(); }); };
        rd.readAsDataURL(file);
      }
      upload(f, file);
    });
    refreshFiles();
  }
  // small thumbnail kept in the draft, so a reload still shows it
  function shrink(src, done) {
    var im = new Image();
    im.onload = function () {
      var s = 160 / Math.max(im.width, im.height, 1), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(im.width * Math.min(1, s))); c.height = Math.max(1, Math.round(im.height * Math.min(1, s)));
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      try { done(c.toDataURL('image/jpeg', 0.7)); } catch (e) { done(null); }
    };
    im.onerror = function () { done(null); };
    im.src = src;
  }
  async function upload(f, file) {
    var client = sb();
    if (!client) { f.status = 'err'; f.err = 'Uploads unavailable right now'; refreshFiles(); return; }
    uploading++;
    var safe = file.name.replace(/[^\w.\-]+/g, '_').slice(-80);
    f.path = F.id + '/' + Date.now() + '-' + safe;
    var r = await client.storage.from(BUCKET).upload(f.path, file, { contentType: f.type, upsert: false });
    uploading--;
    if (r.error) { f.status = 'err'; f.err = 'Upload failed — try again'; delete f.path; }
    else f.status = 'ok';
    save(); refreshFiles();
  }
  window.plusRequestRemoveFile = function (i) { F.files.splice(i, 1); save(); refreshFiles(); };

  /* ── Design Studio hand-off ──────────────────────────────────────── */
  function readStudio() {
    try { return JSON.parse(localStorage.getItem('plus_studio_draft') || 'null'); } catch (e) { return null; }
  }
  function useStudio(d) {
    if (!d || !product(d.productId)) return;
    F.studio = d;
    F.garment = d.productId;
    if (d.color && F.colors.indexOf(d.color) === -1) F.colors = [d.color].concat(F.colors);
    if (d.fabric && !F.fabric) F.fabric = typeof d.fabric === 'string' ? d.fabric : d.fabric.n || '';
    if (d.printMethod && F.methods.indexOf(d.printMethod) === -1) F.methods.push(d.printMethod);
    if (d.placement && F.places.indexOf(d.placement) === -1 && PLACES.indexOf(d.placement) !== -1) F.places.push(d.placement);
    if (d.qty && !total()) F.sizes[d.size && SIZES.indexOf(d.size) !== -1 ? d.size : 'M'] = d.qty;
    if (!F.service) F.service = 'decorate';
    Object.keys(d.artwork || {}).forEach(function (z) {
      var a = d.artwork[z];
      if (a && a.path && !F.files.some(function (f) { return f.path === a.path; })) {
        F.files.push({ name: z + ' — ' + a.name, size: a.size || 0, type: a.type || '', path: a.path, bucket: 'artwork', status: 'ok' });
      }
    });
    save();
  }
  window.plusRequestUseStudio = function () { useStudio(readStudio()); render(); toast('Design attached'); };

  /* ── navigation ──────────────────────────────────────────────────── */
  function setErr(m) { var e = document.getElementById('rq-err'); if (e) { e.textContent = m || ''; e.style.display = m ? 'block' : 'none'; } }
  function check(step) {
    if (step === 0 && !F.service) return 'Pick what we\'re making.';
    if (step === 1 && !F.garment) return 'Pick a garment (or "Something else").';
    if (step === 1 && F.garment === 'other' && !F.garment_other.trim()) return 'Tell us what the garment is.';
    if (step === 2 && !total() && F.service !== 'source' && !F.samples) return 'Add at least one size quantity (or tick "sample first").';
    if (step === 5) {
      if (!F.name.trim()) return 'Add your name.';
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(F.email.trim())) return 'Add a valid email so we can send your quote.';
    }
    return '';
  }
  window.plusRequestStep = function (dir) {
    if (dir > 0) {
      var e = check(F.step);
      if (e) { setErr(e); return; }
      if (F.step === STEPS.length - 1) return send();
    }
    F.step = Math.max(0, Math.min(STEPS.length - 1, F.step + dir));
    save(); render();
    var top = document.querySelector('#page-request .rq-main');
    if (top) window.scrollTo({ top: Math.max(0, top.getBoundingClientRect().top + window.scrollY - 90), behavior: 'smooth' });
  };

  document.addEventListener('click', function (e) {
    var t = e.target.closest('#page-request [data-pick], #page-request [data-tog], #page-request [data-goto]');
    if (!t) return;
    if (t.dataset.goto != null) { F.step = +t.dataset.goto; save(); render(); return; }
    var k = t.dataset.pick || t.dataset.tog, v = t.dataset.v;
    if (t.dataset.pick) {
      F[k] = F[k] === v && k !== 'garment' && k !== 'source' && k !== 'contact_pref' ? '' : v;
      if (k === 'garment' && F.fabric && fabricNames(product(v)).indexOf(F.fabric) === -1) F.fabric = '';
    } else {
      var i = F[k].indexOf(v); if (i === -1) F[k].push(v); else F[k].splice(i, 1);
    }
    save();
    // re-render the step when the choice shows/hides fields; otherwise just update in place
    if (k === 'garment' || k === 'source') { render(); return; }
    if (t.dataset.pick) t.parentNode.querySelectorAll('[data-pick="' + k + '"]').forEach(function (b) {
      var on = b.dataset.v === F[k]; b.classList.toggle('on', on); if (b.hasAttribute('aria-pressed')) b.setAttribute('aria-pressed', on);
    });
    else { t.classList.toggle('on'); t.setAttribute('aria-pressed', t.classList.contains('on')); }
    setErr(''); sheet();
  });
  document.addEventListener('input', function (e) {
    var t = e.target; if (!t.closest || !t.closest('#page-request')) return;
    if (t.dataset.size) {
      F.sizes[t.dataset.size] = t.value;
      var n = total(), el = document.getElementById('rq-total'); if (el) el.textContent = n;
      var h = document.getElementById('rq-moq'); if (h) h.innerHTML = moqHint(n);
    } else if (t.dataset.k) {
      F[t.dataset.k] = t.type === 'checkbox' ? t.checked : t.value;
      if (t.type === 'checkbox' && t.dataset.k === 'samples') { save(); render(); return; }
    } else return;
    save(); sheet();
  });
  document.addEventListener('change', function (e) {
    var t = e.target; if (!t.closest || !t.closest('#page-request') || !t.dataset.k) return;
    F[t.dataset.k] = t.type === 'checkbox' ? t.checked : t.value; save(); sheet();
  });

  /* ── send ────────────────────────────────────────────────────────── */
  async function send() {
    if (sending) return;
    if (uploading) { setErr('Hang on — files are still uploading.'); return; }
    var client = sb();
    if (!client) { setErr('We couldn\'t reach the server. Check your connection and try again.'); return; }
    sending = true;
    var btn = document.getElementById('rq-next'); btn.disabled = true; btn.textContent = 'Sending…';
    var session = null;
    try { session = (await client.auth.getSession()).data.session; } catch (e) {}
    var files = F.files.filter(function (f) { return f.status === 'ok' && f.path; })
      .map(function (f) { return { name: f.name, path: f.path, size: f.size, type: f.type, bucket: f.bucket || BUCKET }; });
    var sizes = {}; SIZES.forEach(function (s) { var n = parseInt(F.sizes[s], 10); if (n > 0) sizes[s] = n; });
    var row = {
      id: F.id,
      user_id: session ? session.user.id : null,
      contact_name: F.name.trim().slice(0, 200),
      contact_email: F.email.trim().slice(0, 320),
      contact_phone: F.phone.trim().slice(0, 50) || null,
      brand: F.brand.trim().slice(0, 200) || null,
      project_name: F.project_name.trim().slice(0, 200) || null,
      service: opt(SERVICES, F.service) || null,
      garment: garmentName().slice(0, 100) || null,
      total_qty: total(),
      deadline: F.deadline || null,
      budget: F.budget || null,
      files: files,
      spec: {
        about: F.about, garment_id: F.garment, blank_source: opt(SOURCES, F.source), blank_style: F.blank_style,
        fabric: F.fabric, weight: F.weight, colors: colorList(), fit: F.fit,
        sizes: sizes, samples: F.samples ? (F.sample_qty || 'yes') : '',
        methods: F.methods, placements: F.places, art_colors: F.art_colors, finishing: F.trims,
        links: F.links, flexible_date: F.flexible, unit_target: F.unit_target, ship_to: F.ship_to,
        contact_pref: F.contact_pref, instagram: F.instagram, notes: F.notes,
        studio_design: F.studio ? { product: F.studio.productId, color: F.studio.color, print_method: F.studio.printMethod,
          placement: F.studio.placement, text: F.studio.customText, fabric: F.studio.fabric, size: F.studio.size, qty: F.studio.qty } : null
      }
    };
    var r = await client.from('production_requests').insert(row);
    sending = false; btn.disabled = false;
    if (r.error) {
      btn.textContent = 'Send request →';
      setErr(/duplicate|already exists/i.test(r.error.message) ? 'This request was already sent.' : 'Couldn\'t send: ' + r.error.message + '. Please try again.');
      return;
    }
    var done = { id: F.id, name: F.name, email: F.email, garment: garmentName(), garment_id: F.garment, hex: (COLORS.find(function (c) { return c.n === F.colors[0]; }) || {}).h, qty: total() };
    try { localStorage.removeItem(DRAFT); } catch (e) {}
    F = fresh();
    success(done);
  }

  function success(d) {
    document.getElementById('rq-steps').innerHTML = '';
    document.querySelector('#page-request .rq-nav').style.display = 'none';
    setErr('');
    document.getElementById('rq-form').innerHTML =
      '<div class="rq-done">' +
        '<div class="rq-kicker">// REQUEST RECEIVED</div>' +
        '<h2 class="rq-h">Thanks, ' + esc(String(d.name).split(' ')[0]) + '. We\'re on it.</h2>' +
        '<div class="rq-ref">' + ref(d.id) + '</div>' +
        '<p class="rq-p">Keep this reference. We sent a confirmation to <b>' + esc(d.email) + '</b>.</p>' +
        '<ol class="rq-next-steps">' +
          '<li><b>Review</b><span>We check your spec and files, usually same day.</span></li>' +
          '<li><b>Source</b><span>We price blanks, fabric, trims and the right studio for your run.</span></li>' +
          '<li><b>Quote</b><span>You get a full quote within 24 hours. Questions first, if we have any.</span></li>' +
          '<li><b>Make it</b><span>Approve, pay the deposit, and production starts.</span></li>' +
        '</ol>' +
        '<div class="rq-done-btns"><button type="button" class="rq-next" onclick="plusOpenRequest()">Start another request</button>' +
        '<button type="button" class="rq-back" onclick="showPage(\'home\')">Back to home</button></div>' +
      '</div>';
    document.getElementById('rq-sheet').innerHTML =
      '<div class="rq-sheet-top"><span>SENT</span><span>' + ref(d.id) + '</span></div>' +
      '<div class="rq-sheet-img">' + (product(d.garment_id) ? mockup(d.garment_id, d.hex) : '<div class="rq-sheet-ph">✓</div>') + '</div>' +
      '<dl class="rq-dl"><div><dt>Garment</dt><dd>' + esc(d.garment || '—') + '</dd></div><div><dt>Units</dt><dd>' + (d.qty || '—') + '</dd></div><div><dt>Status</dt><dd>Received</dd></div></dl>';
    window.scrollTo(0, 0);
  }

  /* ── open ────────────────────────────────────────────────────────── */
  window.plusOpenRequest = function (garmentId, opts) {
    mount();
    var nav = document.querySelector('#page-request .rq-nav'); if (nav) nav.style.display = '';
    if (garmentId && product(garmentId) && F.garment !== garmentId) {
      F.garment = garmentId; if (!F.service) F.service = 'decorate'; F.step = Math.max(F.step, 1);
    }
    if (opts && opts.studio) { useStudio(readStudio()); F.step = Math.max(F.step, 1); }
    if (opts && opts.service && SERVICES.some(function (x) { return x.id === opts.service; })) { F.service = opts.service; }
    save();
    showPage('request');
    render();
  };

  /* ── ways in ─────────────────────────────────────────────────────── */
  function entryPoints() {
    // top bar + mobile menu
    var studioLink = document.querySelector('#nav-links .nav-link[onclick*="studio"]');
    if (studioLink && !document.getElementById('nav-request')) {
      studioLink.insertAdjacentHTML('afterend', '<button class="nav-link" id="nav-request" onclick="plusOpenRequest()">Get It Made</button>');
    }
    var mob = document.querySelector('[onclick*="showPage(\'studio\');closeMobileMenu()"]');
    if (mob && !document.getElementById('mob-request')) {
      var b = mob.cloneNode(true); b.id = 'mob-request'; b.textContent = 'Get It Made';
      b.setAttribute('onclick', 'plusOpenRequest();closeMobileMenu()'); mob.insertAdjacentElement('afterend', b);
    }
    // homepage hero: "Start your project" now opens the request form
    document.querySelectorAll('.hx-ctas .hx-btn').forEach(function (b) {
      if (/START YOUR PROJECT/.test(b.textContent)) { b.setAttribute('onclick', 'plusOpenRequest()'); b.textContent = '▸ GET IT MADE'; }
    });
    // studio bar: hand the design to the studio team
    var bar = document.querySelector('.studio-embed-bar .gold');
    if (bar && !document.getElementById('studio-get-made')) {
      bar.insertAdjacentHTML('beforebegin', '<button id="studio-get-made" onclick="plusOpenRequest(null,{studio:true})">GET IT MADE BY P.L.U.S.</button>');
    }
  }
  // product page: a second button under "Start Customizing"
  var _openDetail = window.openDetail;
  if (typeof _openDetail === 'function') {
    window.openDetail = function (p) {
      _openDetail(p);
      var start = document.querySelector('#studio-detail .btn-start');
      var btn = document.getElementById('d-request');
      if (start && !btn) {
        start.insertAdjacentHTML('afterend', '<button type="button" class="rq-detail-btn" id="d-request">Request production →</button>');
        btn = document.getElementById('d-request');
      }
      if (btn) btn.onclick = function () { plusOpenRequest(p.id); };
    };
  }

  /* ════════════════════════════════════════════════════════════════
     STUDIO SIDE — admin Control center → REQUESTS
  ════════════════════════════════════════════════════════════════ */
  var STATUS = {
    new: 'New', reviewing: 'Reviewing', sourcing: 'Sourcing', quoted: 'Quoted',
    approved: 'Approved', in_production: 'In production', complete: 'Complete', declined: 'Declined'
  };
  var LINE_STATUS = ['Needed', 'Asked supplier', 'Sample in', 'Ordered', 'Received'];
  var A = { list: [], filter: 'open', q: '', sel: null, sourcing: null };

  function adminMount() {
    var first = document.querySelector('.admin-tab');
    if (!first || document.getElementById('admin-tab-requests')) return;
    first.insertAdjacentHTML('beforebegin',
      '<button class="admin-tab" id="admin-tab-requests" onclick="adminTab(this,\'requests\')" style="padding:10px 20px;background:none;border:none;border-bottom:2px solid transparent;color:var(--muted);font-family:var(--fm);font-size:10px;letter-spacing:.1em;cursor:pointer;">REQUESTS <span id="rq-badge" class="rq-badge" style="display:none">0</span></button>');
    var jobs = document.getElementById('admin-panel-jobs');
    jobs.insertAdjacentHTML('beforebegin', '<div id="admin-panel-requests" style="display:none;"><div class="ra" id="ra"></div></div>');

    var _tab = window.adminTab;
    window.adminTab = function (btn, tab) {
      _tab(btn, tab);
      document.getElementById('admin-panel-requests').style.display = tab === 'requests' ? 'block' : 'none';
      if (tab === 'requests') adminLoad();
    };
    var _dash = window.loadAdminDashboard;
    window.loadAdminDashboard = function () {
      var r = _dash.apply(this, arguments);
      adminTab(document.getElementById('admin-tab-requests'), 'requests');
      return r;
    };
  }

  async function adminLoad() {
    var root = document.getElementById('ra'); if (!root) return;
    if (!root.innerHTML) root.innerHTML = '<div class="ra-empty">Loading requests…</div>';
    var r = await sb().from('production_requests').select('*').order('created_at', { ascending: false }).limit(500);
    if (r.error) {
      root.innerHTML = '<div class="ra-empty">Couldn\'t load requests: ' + esc(r.error.message) +
        (/production_requests/.test(r.error.message) ? '<br>Run <code>supabase/requests.sql</code> in the Supabase SQL Editor first.' : '') + '</div>';
      return;
    }
    A.list = r.data || [];
    var fresh = A.list.filter(function (x) { return x.status === 'new'; }).length;
    var badge = document.getElementById('rq-badge');
    if (badge) { badge.textContent = fresh; badge.style.display = fresh ? 'inline-block' : 'none'; }
    adminRender();
    if (A.sel && !document.querySelector('#ra-detail .ra-head')) adminSelect(A.sel);
  }

  function adminVisible() {
    var q = A.q.trim().toLowerCase();
    return A.list.filter(function (x) {
      if (A.filter === 'open' && ['complete', 'declined'].indexOf(x.status) !== -1) return false;
      if (A.filter !== 'open' && A.filter !== 'all' && x.status !== A.filter) return false;
      if (!q) return true;
      return [ref(x.id), x.contact_name, x.contact_email, x.brand, x.project_name, x.garment].join(' ').toLowerCase().indexOf(q) !== -1;
    });
  }

  function adminRender() {
    var root = document.getElementById('ra'); if (!root) return;
    var counts = {}; A.list.forEach(function (x) { counts[x.status] = (counts[x.status] || 0) + 1; });
    var pills = Object.assign({ open: 'Open', all: 'All' }, STATUS);
    var list = adminVisible();
    var keep = A.sel && document.getElementById('ra-detail');  // keep unsaved edits in the open request
    root.innerHTML =
      '<div class="ra-bar">' +
        '<div class="ra-pills">' + Object.keys(pills).map(function (k) {
          var n = k === 'all' ? A.list.length : k === 'open' ? A.list.filter(function (x) { return ['complete', 'declined'].indexOf(x.status) === -1; }).length : (counts[k] || 0);
          return '<button class="ra-pill' + (A.filter === k ? ' on' : '') + '" onclick="plusRA.filter(\'' + k + '\')">' + pills[k] + ' <i>' + n + '</i></button>';
        }).join('') + '</div>' +
        '<input class="rq-input ra-search" placeholder="Search name, brand, REQ-…" value="' + esc(A.q) + '" oninput="plusRA.search(this.value)">' +
      '</div>' +
      '<div class="ra-layout">' +
        '<div class="ra-list">' + (list.length ? list.map(function (x) {
          return '<button class="ra-row' + (x.id === A.sel ? ' on' : '') + '" onclick="plusRA.select(\'' + x.id + '\')">' +
            '<span class="ra-row-img">' + (product((x.spec || {}).garment_id) ? mockup(x.spec.garment_id) : '<span class="rq-emoji">✦</span>') + '</span>' +
            '<span class="ra-row-main"><b>' + esc(x.brand || x.contact_name) + ' — ' + esc(x.garment || 'Custom') + (x.total_qty ? ' × ' + x.total_qty : '') + '</b>' +
            '<span>' + ref(x.id) + ' · ' + esc(new Date(x.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) +
              (x.deadline ? ' · due ' + esc(x.deadline) : '') + (x.files && x.files.length ? ' · ' + x.files.length + ' files' : '') + '</span></span>' +
            '<span class="ra-st st-' + esc(x.status) + '">' + esc(STATUS[x.status] || x.status) + '</span></button>';
        }).join('') : '<div class="ra-empty">No requests here yet.</div>') + '</div>' +
        '<div class="ra-detail" id="ra-detail"><div class="ra-empty">Pick a request to see its spec sheet.</div></div>' +
      '</div>';
    if (keep) { var ph = document.getElementById('ra-detail'); ph.parentNode.replaceChild(keep, ph); }
  }

  async function adminSelect(id) {
    A.sel = id;
    document.querySelectorAll('.ra-row').forEach(function (b) { b.classList.toggle('on', b.getAttribute('onclick').indexOf(id) !== -1); });
    var x = A.list.find(function (y) { return y.id === id; }); if (!x) return;
    var s = await sb().from('request_sourcing').select('*').eq('request_id', id).maybeSingle();
    A.sourcing = s.data || { request_id: id, lines: [], margin_pct: 35, notes: '' };
    if (!A.sourcing.lines.length) A.sourcing.lines = suggestLines(x);
    A.po = (Array.isArray(x.quote_items) ? x.quote_items : []).map(function (l) { return { d: l.d || '', q: l.q == null ? '' : l.q, u: l.u == null ? '' : l.u }; });
    adminDetail(x);
  }

  function specRows(x) {
    var p = x.spec || {};
    var sizes = Object.keys(p.sizes || {}).map(function (k) { return k + ' ' + p.sizes[k]; }).join(' / ');
    return [
      ['Service', x.service], ['Project', x.project_name], ['Garment', x.garment],
      ['Blank', [p.blank_source, p.blank_style].filter(Boolean).join(' — ')],
      ['Fabric', [p.fabric, p.weight].filter(Boolean).join(' · ')], ['Colors', (p.colors || []).join(', ')], ['Fit', p.fit],
      ['Units', x.total_qty ? x.total_qty + (sizes ? ' (' + sizes + ')' : '') : ''], ['Samples', p.samples],
      ['Decoration', (p.methods || []).join(', ')], ['Placement', (p.placements || []).join(', ')], ['Art colors', p.art_colors],
      ['Finishing', (p.finishing || []).join(', ')], ['Need by', x.deadline ? x.deadline + (p.flexible_date ? ' (flexible)' : '') : ''],
      ['Budget', x.budget], ['Target / piece', p.unit_target], ['Ship to', p.ship_to]
    ].filter(function (r) { return r[1]; });
  }

  function suggestLines(x) {
    var p = x.spec || {}, q = x.total_qty || 0, lines = [];
    var add = function (item) { lines.push({ item: item, supplier: '', unit: '', qty: q || '', lead: '', status: 'Needed' }); };
    if (p.blank_source !== "I'll send the garments") add('Blank — ' + [x.garment, p.blank_style || p.fabric, p.weight].filter(Boolean).join(', '));
    (p.methods || []).filter(function (m) { return m !== 'Not sure yet'; }).forEach(function (m) { add(m + (p.placements && p.placements.length ? ' — ' + p.placements.join(', ') : '')); });
    (p.finishing || []).forEach(add);
    if (p.samples) lines.push({ item: 'Samples', supplier: '', unit: '', qty: '', lead: '', status: 'Needed' });
    return lines;
  }

  function costs() {
    var c = 0;
    (A.sourcing.lines || []).forEach(function (l) { c += (parseFloat(String(l.unit).replace(/[$,]/g, '')) || 0) * (parseFloat(l.qty) || 0); });
    var m = parseFloat(A.sourcing.margin_pct) || 0;
    return { cost: c, quote: c * (1 + m / 100) };
  }

  function adminDetail(x) {
    var p = x.spec || {}, el = document.getElementById('ra-detail'); if (!el) return;
    var c = costs(), u = x.total_qty || 0;
    var links = String(p.links || '').split(/\s+/).filter(function (l) { return /^https?:\/\//i.test(l); });
    el.innerHTML =
      '<div class="ra-head"><div><div class="rq-kicker">' + ref(x.id) + ' · ' + esc(new Date(x.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })) + (x.user_id ? ' · has account' : ' · guest') + '</div>' +
        '<h3>' + esc(x.project_name || x.garment || 'Request') + '</h3></div>' +
        '<select class="rq-input ra-status" id="ra-status">' + Object.keys(STATUS).map(function (k) { return '<option value="' + k + '"' + (k === x.status ? ' selected' : '') + '>' + STATUS[k] + '</option>'; }).join('') + '</select></div>' +

      '<div class="ra-contact"><b>' + esc(x.contact_name) + '</b>' + (x.brand ? ' · ' + esc(x.brand) : '') + '<br>' +
        '<a href="mailto:' + esc(x.contact_email) + '?subject=' + encodeURIComponent('Your P.L.U.S. request ' + ref(x.id)) + '">' + esc(x.contact_email) + '</a>' +
        (x.contact_phone ? ' · <a href="tel:' + esc(x.contact_phone) + '">' + esc(x.contact_phone) + '</a>' : '') +
        (p.instagram ? ' · <a href="https://instagram.com/' + esc(String(p.instagram).replace(/^@/, '')) + '" target="_blank" rel="noopener">' + esc(p.instagram) + '</a>' : '') +
        (p.contact_pref ? '<br><span>Prefers: ' + esc(p.contact_pref) + '</span>' : '') + '</div>' +

      (p.about ? '<div class="ra-label">About</div><div class="ra-note">' + esc(p.about) + '</div>' : '') +
      '<div class="ra-label">Spec sheet</div><dl class="rq-dl ra-dl">' + specRows(x).map(function (r) { return '<div><dt>' + r[0] + '</dt><dd>' + esc(r[1]) + '</dd></div>'; }).join('') + '</dl>' +
      (p.studio_design ? '<div class="ra-label">Design Studio design</div><div class="ra-note">' + esc([p.studio_design.product, p.studio_design.color, p.studio_design.print_method, p.studio_design.placement, p.studio_design.text ? '"' + p.studio_design.text + '"' : ''].filter(Boolean).join(' · ')) + '</div>' : '') +
      (p.notes ? '<div class="ra-label">Customer notes</div><div class="ra-note">' + esc(p.notes) + '</div>' : '') +

      '<div class="ra-label">Files (' + (x.files || []).length + ')</div><div class="ra-files">' + ((x.files || []).length ? x.files.map(function (f, i) {
        return '<div class="ra-file"><span class="ra-file-th" id="ra-th-' + i + '">' + esc((f.name.split('.').pop() || '').toUpperCase().slice(0, 4)) + '</span><span class="ra-file-n">' + esc(f.name) + '</span>' +
          '<button class="ra-btn" onclick="plusRA.file(' + i + ')">Open</button></div>';
      }).join('') : '<div class="ra-empty small">No files.</div>') + '</div>' +
      (links.length ? '<div class="ra-label">Links</div><div class="ra-links">' + links.map(function (l) { return '<a href="' + esc(l) + '" target="_blank" rel="noopener">' + esc(l) + '</a>'; }).join('') + '</div>' : '') +

      '<div class="ra-label ra-label-row">Sourcing sheet <span><button class="ra-btn" onclick="plusRA.addLine()">+ Line</button> <button class="ra-btn" onclick="plusRA.brief()">Copy supplier brief</button></span></div>' +
      '<div class="ra-table-wrap"><table class="ra-table"><thead><tr><th>Item</th><th>Supplier</th><th>Unit $</th><th>Qty</th><th>Lead time</th><th>Status</th><th></th></tr></thead><tbody>' +
        A.sourcing.lines.map(function (l, i) {
          var f = function (k, ph, w) { return '<td><input class="ra-cell" data-line="' + i + '" data-f="' + k + '" value="' + esc(l[k]) + '" placeholder="' + ph + '"' + (w ? ' style="width:' + w + '"' : '') + '></td>'; };
          return '<tr>' + f('item', 'What', '') + f('supplier', 'Who', '') + f('unit', '0.00', '70px') + f('qty', '0', '60px') + f('lead', 'e.g. 7 days', '90px') +
            '<td><select class="ra-cell" data-line="' + i + '" data-f="status">' + LINE_STATUS.map(function (s) { return '<option' + (l.status === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></td>' +
            '<td><button class="ra-x" aria-label="Remove line" onclick="plusRA.delLine(' + i + ')">✕</button></td></tr>';
        }).join('') +
      '</tbody></table></div>' +
      '<div class="ra-sum">' +
        '<div><span>Cost</span><b id="ra-cost">' + money(c.cost) + '</b></div>' +
        '<div><span>Margin %</span><input class="ra-cell" id="ra-margin" value="' + esc(A.sourcing.margin_pct) + '" inputmode="decimal" style="width:60px"></div>' +
        '<div><span>Suggested quote</span><b id="ra-sugg">' + money(c.quote) + '</b></div>' +
        '<div><span>Per piece</span><b id="ra-unit">' + (u ? money(c.quote / u) : '—') + '</b></div>' +
      '</div>' +

      '<div class="ra-label">Quote to customer</div>' +
      '<div class="rq-row"><div><label class="rq-label">Total ($)</label><input class="rq-input" id="ra-quote" inputmode="decimal" value="' + esc(x.quote_total == null ? '' : x.quote_total) + '" placeholder="' + c.quote.toFixed(2) + '"></div><div></div></div>' +
      '<textarea class="rq-input" id="ra-msg" rows="3" placeholder="What\'s included, lead time, deposit…">' + esc(x.quote_message || '') + '</textarea>' +
      '<div class="ra-label ra-label-row">Purchase order <span><button class="ra-btn" onclick="plusRA.poAdd()">+ Line</button> <button class="ra-btn" onclick="plusRA.poFill()">Fill from request</button></span></div>' +
      '<div class="ra-po-help">The lines on the customer\'s PO. Leave empty to show one line for the whole quote. The customer sees the PO in Dashboard → Orders once the status is Quoted or later.</div>' +
      '<div id="ra-po">' + poTable() + '</div>' +
      '<div class="rq-row"><div><label class="rq-label">Turnaround</label><input class="rq-input" id="ra-turn" maxlength="200" value="' + esc(x.quote_turnaround || '') + '" placeholder="e.g. 3–4 weeks from approval"></div><div></div></div>' +
      '<div class="ra-label">Internal notes (customer never sees these)</div>' +
      '<textarea class="rq-input" id="ra-notes" rows="3" placeholder="Supplier contacts, issues, decisions…">' + esc(A.sourcing.notes || '') + '</textarea>' +
      '<div class="ra-actions"><button class="rq-next" id="ra-save" onclick="plusRA.save()">Save</button>' +
        '<button class="rq-back" onclick="plusRA.email()">Email quote</button>' +
        (window.plusOpenStudioPO ? '<button class="rq-back" onclick="plusRA.poPreview()">Preview PO ' + esc(window.plusStudioPONumber ? plusStudioPONumber(x.id) : '') + '</button>' : '') +
        '<span id="ra-msg-out"></span></div>';

    // thumbnails for images
    (x.files || []).forEach(function (f, i) {
      if (!/^image\/(png|jpe?g|webp|gif)/.test(f.type || '')) return;
      sb().storage.from(f.bucket || BUCKET).createSignedUrl(f.path, 600).then(function (r) {
        var th = document.getElementById('ra-th-' + i);
        if (th && r.data && r.data.signedUrl) {
          var im = new Image(); im.alt = '';
          im.onload = function () { th.innerHTML = ''; th.appendChild(im); };
          im.src = r.data.signedUrl;
        }
      });
    });
  }

  function poTable() {
    if (!A.po || !A.po.length) return '<div class="ra-empty small">No lines yet: the PO shows one line for the whole quote.</div>';
    var tot = 0;
    var rows = A.po.map(function (l, i) {
      var q = parseFloat(l.q) || 0, u = parseFloat(String(l.u).replace(/[$,]/g, '')) || 0; tot += (q || 1) * u;
      var f = function (k, ph, w, mode) { return '<td><input class="ra-cell" data-po="' + i + '" data-f="' + k + '" value="' + esc(l[k]) + '" placeholder="' + ph + '"' + (mode ? ' inputmode="' + mode + '"' : '') + (w ? ' style="width:' + w + '"' : '') + '></td>'; };
      return '<tr>' + f('d', 'Description', '') + f('q', '0', '60px', 'numeric') + f('u', '0.00', '80px', 'decimal') +
        '<td class="ra-po-t">' + money((q || 1) * u) + '</td><td><button class="ra-x" aria-label="Remove line" onclick="plusRA.poDel(' + i + ')">✕</button></td></tr>';
    }).join('');
    return '<div class="ra-table-wrap"><table class="ra-table"><thead><tr><th>Description</th><th>Qty</th><th>Unit $</th><th>Line total</th><th></th></tr></thead><tbody>' + rows +
      '</tbody></table></div><div class="ra-po-sum">Lines add up to <b id="ra-po-sum">' + money(tot) + '</b>. If the quote total differs, the PO adds the difference as its own line. <button class="ra-btn" onclick="plusRA.poUseSum()">Use lines total as quote</button></div>';
  }
  function poRefresh() { var el = document.getElementById('ra-po'); if (el) el.innerHTML = poTable(); }
  function poClean() {
    return (A.po || []).filter(function (l) { return String(l.d || '').trim(); }).slice(0, 40).map(function (l) {
      var q = parseFloat(l.q), u = parseFloat(String(l.u).replace(/[$,\s]/g, ''));
      return { d: String(l.d).trim().slice(0, 300), q: isFinite(q) ? q : null, u: isFinite(u) ? u : 0 };
    });
  }

  function recalc() {
    var c = costs(), x = A.list.find(function (y) { return y.id === A.sel; }) || {}, u = x.total_qty || 0;
    var set = function (id, v) { var e = document.getElementById(id); if (e) e.textContent = v; };
    set('ra-cost', money(c.cost)); set('ra-sugg', money(c.quote)); set('ra-unit', u ? money(c.quote / u) : '—');
    var q = document.getElementById('ra-quote'); if (q) q.placeholder = c.quote.toFixed(2);
  }
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t.classList && t.classList.contains('ra-cell') && t.dataset.line != null) { A.sourcing.lines[+t.dataset.line][t.dataset.f] = t.value; recalc(); }
    else if (t.id === 'ra-margin') { A.sourcing.margin_pct = t.value; recalc(); }
    else if (t.classList && t.classList.contains('ra-cell') && t.dataset.po != null) {
      A.po[+t.dataset.po][t.dataset.f] = t.value;
      var tr = t.closest('tr'), l = A.po[+t.dataset.po], q = parseFloat(l.q) || 0, u = parseFloat(String(l.u).replace(/[$,]/g, '')) || 0;
      if (tr) tr.querySelector('.ra-po-t').textContent = money((q || 1) * u);
      var sum = 0; A.po.forEach(function (k) { sum += (parseFloat(k.q) || 1) * (parseFloat(String(k.u).replace(/[$,]/g, '')) || 0); });
      var se = document.getElementById('ra-po-sum'); if (se) se.textContent = money(sum);
    }
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.classList && t.classList.contains('ra-cell') && t.dataset.line != null) A.sourcing.lines[+t.dataset.line][t.dataset.f] = t.value;
  });

  window.plusRA = {
    filter: function (f) { A.filter = f; adminRender(); },
    search: function (q) {
      A.q = q; adminRender();
      var s = document.querySelector('.ra-search'); if (s) { s.focus(); s.setSelectionRange(q.length, q.length); }
    },
    select: adminSelect,
    addLine: function () { A.sourcing.lines.push({ item: '', supplier: '', unit: '', qty: '', lead: '', status: 'Needed' }); adminDetail(A.list.find(function (y) { return y.id === A.sel; })); },
    delLine: function (i) { A.sourcing.lines.splice(i, 1); adminDetail(A.list.find(function (y) { return y.id === A.sel; })); },
    file: async function (i) {
      var x = A.list.find(function (y) { return y.id === A.sel; }), f = x && x.files[i]; if (!f) return;
      var r = await sb().storage.from(f.bucket || BUCKET).createSignedUrl(f.path, 300);
      if (r.error) { toast('Couldn\'t open file: ' + r.error.message); return; }
      window.open(r.data.signedUrl, '_blank', 'noopener');
    },
    brief: function () {
      var x = A.list.find(function (y) { return y.id === A.sel; }); if (!x) return;
      var p = x.spec || {};
      var text = 'P.L.U.S. sourcing brief — ' + ref(x.id) + '\n\n' +
        specRows(x).filter(function (r) { return ['Budget', 'Target / piece', 'Ship to'].indexOf(r[0]) === -1; }).map(function (r) { return r[0] + ': ' + r[1]; }).join('\n') +
        (p.about ? '\n\nNotes: ' + p.about : '') +
        '\n\nPlease send unit pricing at this quantity, minimums, lead time and sample availability.';
      (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(
        function () { toast('Supplier brief copied — paste it into an email or DM'); },
        function () { window.prompt('Copy the brief:', text); });
    },
    email: function () {
      var x = A.list.find(function (y) { return y.id === A.sel; }); if (!x) return;
      var amt = document.getElementById('ra-quote').value || x.quote_total;
      var body = 'Hi ' + String(x.contact_name).split(' ')[0] + ',\n\nThanks for your request ' + ref(x.id) + ' (' + (x.garment || 'your piece') + (x.total_qty ? ' × ' + x.total_qty : '') + ').\n\n' +
        (amt ? 'Your quote: $' + Number(String(amt).replace(/[$,]/g, '')).toFixed(2) + (x.total_qty ? ' ($' + (Number(String(amt).replace(/[$,]/g, '')) / x.total_qty).toFixed(2) + ' per piece)' : '') + '\n\n' : '') +
        (document.getElementById('ra-msg').value || '') + '\n\n— P.L.U.S. Studio';
      window.location.href = 'mailto:' + encodeURIComponent(x.contact_email) + '?subject=' + encodeURIComponent('Your P.L.U.S. quote — ' + ref(x.id)) + '&body=' + encodeURIComponent(body);
    },
    poUseSum: function () {
      var sum = 0; (A.po || []).forEach(function (k) { if (String(k.d || '').trim()) sum += (parseFloat(k.q) || 1) * (parseFloat(String(k.u).replace(/[$,]/g, '')) || 0); });
      var q = document.getElementById('ra-quote'); if (q) q.value = sum.toFixed(2);
      toast('Quote total set to ' + money(sum));
    },
    poAdd: function () { A.po.push({ d: '', q: '', u: '' }); poRefresh(); },
    poDel: function (i) { A.po.splice(i, 1); poRefresh(); },
    poFill: function () {
      var x = A.list.find(function (y) { return y.id === A.sel; }); if (!x) return;
      var p = x.spec || {}, q = x.total_qty || '', amt = parseFloat(String(document.getElementById('ra-quote').value || x.quote_total || '').replace(/[$,]/g, '')) || 0;
      var methods = (p.methods || []).filter(function (m) { return m !== 'Not sure yet'; });
      A.po = [{ d: [x.garment, p.blank_style || p.fabric, (p.colors || []).join('/')].filter(Boolean).join(', ') + (methods.length ? ' · ' + methods.join(', ') : ''), q: q, u: q && amt ? (amt / q).toFixed(2) : '' }];
      (p.finishing || []).forEach(function (f) { A.po.push({ d: f, q: q, u: '' }); });
      if (p.samples) A.po.push({ d: 'Samples', q: parseInt(p.samples, 10) || 1, u: '' });
      poRefresh();
    },
    poPreview: function () {
      var x = A.list.find(function (y) { return y.id === A.sel; }); if (!x) return;
      var qv = document.getElementById('ra-quote').value.replace(/[$,\s]/g, '');
      plusOpenStudioPO(Object.assign({}, x, {
        status: document.getElementById('ra-status').value, quote_total: qv === '' ? x.quote_total : Number(qv),
        quote_message: document.getElementById('ra-msg').value || null, quote_items: poClean(),
        quote_turnaround: document.getElementById('ra-turn').value || null, updated_at: new Date().toISOString()
      }));
    },
    save: async function () {
      var x = A.list.find(function (y) { return y.id === A.sel; }); if (!x) return;
      var out = document.getElementById('ra-msg-out'), btn = document.getElementById('ra-save');
      var qv = document.getElementById('ra-quote').value.replace(/[$,\s]/g, '');
      var quote = qv === '' ? null : Number(qv);
      if (quote != null && !(quote >= 0)) { out.textContent = 'Quote must be a number, e.g. 1450'; return; }
      var margin = parseFloat(A.sourcing.margin_pct); if (!(margin >= 0)) margin = 0;
      btn.disabled = true; out.textContent = 'Saving…';
      var upd = { status: document.getElementById('ra-status').value, quote_total: quote, quote_message: document.getElementById('ra-msg').value || null,
                  quote_items: poClean(), quote_turnaround: document.getElementById('ra-turn').value || null };
      var res = await Promise.all([
        sb().from('production_requests').update(upd).eq('id', x.id),
        sb().from('request_sourcing').upsert({ request_id: x.id, lines: A.sourcing.lines, margin_pct: margin, notes: document.getElementById('ra-notes').value || null, updated_at: new Date().toISOString() })
      ]);
      btn.disabled = false;
      var err = res[0].error || res[1].error;
      out.textContent = err ? 'Error: ' + err.message + (/quote_items|quote_turnaround/.test(err.message) ? ' (run supabase/studio-po.sql in the Supabase SQL Editor first)' : '') : 'Saved ✓';
      if (!err) {
        Object.assign(x, upd); toast('Request updated'); adminRender();
        await adminSelect(x.id);
        var o2 = document.getElementById('ra-msg-out'); if (o2) o2.textContent = 'Saved ✓';
      }
    }
  };

  /* ── start ───────────────────────────────────────────────────────── */
  mount();
  entryPoints();
  adminMount();
  var _show = window.showPage;
  window.showPage = function (id) {
    var r = _show.apply(this, arguments);
    if (id === 'request') render();
    return r;
  };
})();
