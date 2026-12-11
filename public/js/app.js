/* PLUS Design Studio — customer app (customizer, accounts, uploads, saved designs, quotes) */

/* ═══════════════════════════════════════
   SUPABASE
═══════════════════════════════════════ */
const CFG = window.PLUS_CONFIG || {};
const sb = (CFG.supabaseUrl && CFG.supabaseAnonKey && window.supabase)
  ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey)
  : null;

const QUOTE_STATUS = {
  requested:     'Requested',
  quoted:        'Quote ready',
  deposit_paid:  'Deposit paid',
  in_production: 'In production',
  balance_paid:  'Paid in full',
  shipped:       'Shipped',
  cancelled:     'Cancelled',
};

/* ═══════════════════════════════════════
   HELPERS
═══════════════════════════════════════ */
function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function $(id) { return document.getElementById(id); }
function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return ([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
}
function fmtBytes(n) { return n > 1048576 ? (n/1048576).toFixed(1)+' MB' : Math.max(1, Math.round(n/1024))+' KB'; }
function fmtMoney(cents) { return cents == null ? '' : '$' + (cents/100).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2}); }
function fmtDate(iso) { return new Date(iso).toLocaleDateString('en-US', {month:'short', day:'numeric', year:'numeric'}); }
function shortRef(id) { return 'PLUS-' + String(id).slice(0, 8).toUpperCase(); }
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2500);
}
function friendlyError(err) {
  const m = (err && (err.message || err.error_description)) || String(err || 'Something went wrong');
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Could not reach the server. Check your connection and try again.';
  return m;
}

/* ═══════════════════════════════════════
   STATE
═══════════════════════════════════════ */
function freshState() {
  return {
    product: null, color: colors[0], placement: placements[0],
    artwork: {front: null, back: null, sleeve: null},   // {name, path, size, type}
    printMethod: printMethods[0].name,
    customText: '', font: 'bebas', textSize: 'md', textPlacement: textPlacements[0],
    fabric: '', lining: 'Black', zipper: 'Silver', pocket: 'Match garment',
    embroidery: 'White', tag: tagTypes[0], size: 'M', qty: 1,
  };
}
const state = freshState();
let draftId = uuid();                                   // folder for this design's uploads
const artPreview = {front: null, back: null, sleeve: null}; // local/signed image URLs for the mockup
const uploading = {front: false, back: false, sleeve: false};
let currentStep = 0, currentView = 'front', authMode = 'signin', currentUser = null;
let afterLogin = null;

/* ═══════════════════════════════════════
   SCREENS
═══════════════════════════════════════ */
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  $(id).classList.add('active');
  window.scrollTo(0, 0);
}

/* Realistic garment mockup (mockups.js), falling back to the emoji icon */
function mockupHTML(p, opts) {
  if (!window.PLUSMockup) return `<span class="picon">${p.icon}</span>`;
  return PLUSMockup.svg(p.id, Object.assign({label: p.name}, PLUSMockup.looks[p.id] || {}, opts || {}));
}

function renderGrid(cat) {
  const g = $('pgrid');
  g.innerHTML = '';
  products.filter(p => cat === 'all' || p.cat === cat).forEach(p => {
    const c = document.createElement('div');
    c.className = 'pcard';
    c.tabIndex = 0;
    c.innerHTML = `<div class="pthumb"><div class="pmock">${mockupHTML(p)}</div><div class="povl"><span class="pcta">Customize</span></div></div>
      <div class="pbody"><div class="pcat">${esc(p.cat)}</div><div class="pname">${esc(p.name)}</div><div class="pprice">From <strong>${esc(p.price)}</strong></div></div>`;
    c.onclick = () => openDetail(p);
    c.onkeydown = e => { if (e.key === 'Enter') openDetail(p); };
    g.appendChild(c);
  });
}
function filterGrid(el, cat) {
  document.querySelectorAll('.fpill').forEach(p => p.classList.remove('on'));
  el.classList.add('on');
  renderGrid(cat);
}

function openDetail(p) {
  if (state.product !== p) { Object.assign(state, freshState()); clearUploads(); }
  state.product = p;
  if (!p.fabrics.includes(state.fabric)) state.fabric = p.fabrics[0];
  $('d-icon').innerHTML = mockupHTML(p);
  $('d-cat').textContent = p.cat.toUpperCase();
  $('d-name').textContent = p.name;
  $('d-desc').textContent = p.desc;
  $('d-price').textContent = p.price;
  $('d-tags').innerHTML = p.tags.map(t => `<span class="dtag">${esc(t)}</span>`).join('');
  showScreen('screen-detail');
}

/* ═══════════════════════════════════════
   CUSTOMIZER
═══════════════════════════════════════ */
function startCustomizer() {
  currentStep = 0;
  $('c-product-tag').textContent = '— ' + state.product.name;
  $('color-name').textContent = state.color.name;

  buildSwatches('swatch-grid', colors, state.color, c => { state.color = c; $('color-name').textContent = c.name; syncPreview(); });
  buildOptGrid('placement-grid', placements, state.placement, v => { state.placement = v; syncPreview(); });
  buildOptGridObj('print-method-grid', printMethods, state.printMethod, v => { state.printMethod = v; syncPreview(); });
  buildOptGrid('text-placement-grid', textPlacements, state.textPlacement, v => { state.textPlacement = v; syncPreview(); });
  buildFabrics();
  buildDetails();
  buildSizeGrid();
  buildSizeChart();
  $('ctext').value = state.customText;
  $('cfont').value = state.font;
  $('csize').value = state.textSize;
  $('qty-val').textContent = state.qty;
  ['front', 'back', 'sleeve'].forEach(renderUploadZone);
  updateArtZone();
  syncPreview();
  updateSaveBanner();
  prefillOrderForm();
  renderSteps();
  showScreen('screen-customizer');
}

function buildSwatches(containerId, list, selected, onChange) {
  const c = $(containerId); c.innerHTML = '';
  list.forEach(item => {
    const s = document.createElement('div');
    s.className = 'swatch' + (item.name === selected.name ? ' on' : '');
    s.style.background = item.hex;
    if (item.border) s.style.border = `2px solid ${item.border}`;
    s.title = item.name;
    s.onclick = () => { c.querySelectorAll('.swatch').forEach(x => x.classList.remove('on')); s.classList.add('on'); onChange(item); };
    c.appendChild(s);
  });
}
function buildMiniSwatches(containerId, list, selectedName, onChange, labelId) {
  const c = $(containerId); c.innerHTML = '';
  $(labelId).textContent = selectedName;
  list.forEach(item => {
    const s = document.createElement('div');
    s.className = 'mswatch' + (item.name === selectedName ? ' on' : '');
    s.style.background = item.hex;
    if (item.border) s.style.border = `2px solid ${item.border}`;
    s.title = item.name;
    s.onclick = () => { c.querySelectorAll('.mswatch').forEach(x => x.classList.remove('on')); s.classList.add('on'); $(labelId).textContent = item.name; onChange(item.name); syncPreview(); };
    c.appendChild(s);
  });
}
function buildOptGrid(containerId, items, selected, onChange) {
  const c = $(containerId); c.innerHTML = '';
  items.forEach(item => {
    const el = document.createElement('div');
    el.className = 'opt' + (item === selected ? ' on' : '');
    el.innerHTML = `<div class="opt-name">${esc(item)}</div>`;
    el.onclick = () => { c.querySelectorAll('.opt').forEach(e => e.classList.remove('on')); el.classList.add('on'); onChange(item); };
    c.appendChild(el);
  });
}
function buildOptGridObj(containerId, items, selected, onChange) {
  const c = $(containerId); c.innerHTML = '';
  items.forEach(item => {
    const el = document.createElement('div');
    el.className = 'opt' + (item.name === selected ? ' on' : '');
    el.innerHTML = `<div class="opt-name">${esc(item.name)}</div><div class="opt-sub">${esc(item.sub)}</div>`;
    el.onclick = () => { c.querySelectorAll('.opt').forEach(e => e.classList.remove('on')); el.classList.add('on'); onChange(item.name); };
    c.appendChild(el);
  });
}
function buildFabrics() {
  const fl = $('fabric-list'); fl.innerHTML = '';
  const extras = ['Standard', '+ $4', '+ $7', '+ $6'];
  state.product.fabrics.forEach((f, i) => {
    const row = document.createElement('div');
    row.className = 'fabric-row' + (f === state.fabric ? ' on' : '');
    row.innerHTML = `<div><div class="fname">${esc(f)}</div></div><div class="fprice">${esc(extras[i] || '+ $5')}</div>`;
    row.onclick = () => { fl.querySelectorAll('.fabric-row').forEach(r => r.classList.remove('on')); row.classList.add('on'); state.fabric = f; syncPreview(); };
    fl.appendChild(row);
  });
}
function buildDetails() {
  const p = state.product;
  $('section-lining').style.display = p.hasLining ? 'block' : 'none';
  $('section-zipper').style.display = p.hasZipper ? 'block' : 'none';
  buildMiniSwatches('lining-swatches', colors, state.lining, v => { state.lining = v; }, 'lining-name');
  buildMiniSwatches('zipper-swatches', accentColors, state.zipper, v => { state.zipper = v; }, 'zipper-name');
  buildMiniSwatches('pocket-swatches', [{name: 'Match garment', hex: '#888780'}, ...accentColors], state.pocket, v => { state.pocket = v; }, 'pocket-name');
  buildMiniSwatches('embroidery-swatches', threadColors, state.embroidery, v => { state.embroidery = v; }, 'embroidery-name');
  const to = $('tag-opts'); to.innerHTML = '';
  $('tag-name').textContent = state.tag;
  tagTypes.forEach(t => {
    const el = document.createElement('div');
    el.className = 'tag-opt' + (t === state.tag ? ' on' : '');
    el.textContent = t;
    el.onclick = () => { to.querySelectorAll('.tag-opt').forEach(e => e.classList.remove('on')); el.classList.add('on'); state.tag = t; $('tag-name').textContent = t; syncPreview(); };
    to.appendChild(el);
  });
}
function buildSizeGrid() {
  const sg = $('size-grid'); sg.innerHTML = '';
  sizes.forEach(s => {
    const el = document.createElement('div');
    el.className = 'sz' + (s === state.size ? ' on' : '');
    el.textContent = s;
    el.onclick = () => { sg.querySelectorAll('.sz').forEach(e => e.classList.remove('on')); el.classList.add('on'); state.size = s; syncPreview(); };
    sg.appendChild(el);
  });
}
function buildSizeChart() {
  $('size-chart-body').innerHTML = sizeCharts.default.map(r =>
    `<tr><td>${r.s}</td><td>${r.chest}</td><td>${r.length}</td><td>${r.shoulder}</td></tr>`).join('');
}
function toggleSizeChart() {
  const t = $('size-chart');
  t.classList.toggle('open');
  document.querySelector('.size-chart-toggle').textContent = t.classList.contains('open') ? 'Hide size chart ↑' : 'View size chart ↓';
}

/* ═══════════════════════════════════════
   ARTWORK UPLOADS (Supabase Storage)
═══════════════════════════════════════ */
const ALLOWED_EXT = ['png', 'jpg', 'jpeg', 'svg', 'pdf', 'ai', 'eps', 'psd'];
const MIME_BY_EXT = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml', pdf: 'application/pdf',
  ai: 'application/postscript', eps: 'application/postscript', psd: 'image/vnd.adobe.photoshop',
};
const PREVIEWABLE = ['png', 'jpg', 'jpeg', 'svg'];

function extOf(name) { return (String(name).split('.').pop() || '').toLowerCase(); }
function safeName(name) { return String(name).replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+/, '').slice(-80) || 'file'; }

function switchZone(el, zone) {
  document.querySelectorAll('.ztab').forEach(t => t.classList.remove('on'));
  el.classList.add('on');
  document.querySelectorAll('.zone-panel').forEach(p => p.classList.remove('active'));
  $('zone-' + zone).classList.add('active');
  const tab = [...document.querySelectorAll('.zvtab')].find(t => t.textContent.toLowerCase() === zone);
  setView(tab, zone);
}
function setView(el, view) {
  currentView = view;
  if (el) { document.querySelectorAll('.zvtab').forEach(t => t.classList.remove('on')); el.classList.add('on'); }
  updateArtZone();
  drawGarment();
}

function pickFile(zone) {
  if (uploading[zone]) return;
  $('file-' + zone).click();
}
function handleFilePick(zone, input) {
  const f = input.files && input.files[0];
  input.value = '';
  if (f) uploadArtwork(zone, f);
}

async function uploadArtwork(zone, file) {
  const ext = extOf(file.name);
  const maxMB = CFG.maxUploadMB || 50;
  if (!ALLOWED_EXT.includes(ext)) return setUploadMsg(zone, 'That file type isn\'t supported. Use PNG, JPG, SVG, PDF, AI, EPS or PSD.', true);
  if (file.size > maxMB * 1048576) return setUploadMsg(zone, `That file is ${fmtBytes(file.size)} — the limit is ${maxMB} MB.`, true);
  if (!sb) return setUploadMsg(zone, 'Uploads are not connected yet.', true);

  uploading[zone] = true;
  const zoneEl = $('upload-' + zone);
  zoneEl.classList.remove('has-file');
  zoneEl.classList.add('is-uploading');
  $('uicon-' + zone).textContent = '…';
  $('utext-' + zone).textContent = 'Uploading ' + file.name + '…';
  setUploadMsg(zone, fmtBytes(file.size));

  const path = `${draftId}/${zone}-${Date.now()}-${safeName(file.name)}`;
  const contentType = file.type || MIME_BY_EXT[ext] || 'application/octet-stream';
  const { error } = await sb.storage.from(CFG.artworkBucket).upload(path, file, { contentType, upsert: false });

  uploading[zone] = false;
  zoneEl.classList.remove('is-uploading');
  if (error) {
    renderUploadZone(zone);
    return setUploadMsg(zone, 'Upload failed: ' + friendlyError(error), true);
  }
  state.artwork[zone] = { name: file.name, path, size: file.size, type: contentType };
  if (artPreview[zone] && artPreview[zone].startsWith('blob:')) URL.revokeObjectURL(artPreview[zone]);
  artPreview[zone] = PREVIEWABLE.includes(ext) ? URL.createObjectURL(file) : null;
  renderUploadZone(zone);
  if (currentView !== zone) {
    const tab = [...document.querySelectorAll('.zvtab')].find(t => t.textContent.toLowerCase() === zone);
    setView(tab, zone);
  }
  updateArtZone();
  syncPreview();
}

function removeArtwork(zone, ev) {
  if (ev) ev.stopPropagation();
  state.artwork[zone] = null;
  if (artPreview[zone] && artPreview[zone].startsWith('blob:')) URL.revokeObjectURL(artPreview[zone]);
  artPreview[zone] = null;
  renderUploadZone(zone);
  updateArtZone();
  syncPreview();
}

function setUploadMsg(zone, msg, isError) {
  const el = $('usub-' + zone);
  el.textContent = msg;
  el.classList.toggle('uerr', !!isError);
}

function renderUploadZone(zone) {
  const a = state.artwork[zone];
  const zoneEl = $('upload-' + zone);
  zoneEl.classList.toggle('has-file', !!a);
  $('uicon-' + zone).textContent = a ? '✓' : '↑';
  if (a) {
    $('utext-' + zone).innerHTML = `${esc(a.name)} <button type="button" class="link-btn uremove" onclick="removeArtwork('${zone}',event)">Remove</button>`;
    setUploadMsg(zone, (a.size ? fmtBytes(a.size) + ' · ' : '') + 'Click to replace');
  } else {
    $('utext-' + zone).textContent = 'Drop files here or click to browse';
    setUploadMsg(zone, `High-res files work best · max ${CFG.maxUploadMB || 50} MB`);
  }
}

function clearUploads() {
  ['front', 'back', 'sleeve'].forEach(z => {
    if (artPreview[z] && artPreview[z].startsWith('blob:')) URL.revokeObjectURL(artPreview[z]);
    artPreview[z] = null;
    state.artwork[z] = null;
  });
  draftId = uuid();
}

function initDropZones() {
  ['front', 'back', 'sleeve'].forEach(zone => {
    const el = $('upload-' + zone);
    el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('drag'); });
    el.addEventListener('dragleave', () => el.classList.remove('drag'));
    el.addEventListener('drop', e => {
      e.preventDefault(); el.classList.remove('drag');
      const f = e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) uploadArtwork(zone, f);
    });
    el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickFile(zone); } });
  });
}

/* Saved artwork (from a saved design or quote) → signed preview URLs */
async function loadArtPreviews() {
  if (!sb) return;
  for (const z of ['front', 'back', 'sleeve']) {
    const a = state.artwork[z];
    if (!a || !a.path || !PREVIEWABLE.includes(extOf(a.name))) continue;
    const { data } = await sb.storage.from(CFG.artworkBucket).createSignedUrl(a.path, 3600);
    if (data && data.signedUrl) artPreview[z] = data.signedUrl;
  }
  updateArtZone();
}

function updateArtZone() {
  const az = $('art-zone-front');
  if (!az) return;
  const a = state.artwork[currentView];
  const img = artPreview[currentView];
  az.classList.toggle('has-art', !!a);
  az.classList.toggle('has-img', !!img);
  az.style.backgroundImage = img ? `url("${img}")` : '';
  az.innerHTML = img ? '' : `<div class="art-zone-label">${a ? '✓ ' + esc(a.name) : esc(currentView) + ' artwork<br>(drag to reposition)'}</div>`;
  makeDraggable(az);
}

/* ═══════════════════════════════════════
   DRAG ARTWORK ON MOCKUP
═══════════════════════════════════════ */
function makeDraggable(el) {
  let startX, startY, startL, startT;
  function move(cx, cy, parent) {
    const newL = Math.max(0, Math.min(startL + cx - startX, parent.width - el.offsetWidth));
    const newT = Math.max(0, Math.min(startT + cy - startY, parent.height - el.offsetHeight));
    el.style.left = (newL / parent.width * 100) + '%';
    el.style.top = (newT / parent.height * 100) + '%';
  }
  el.onmousedown = function (e) {
    e.preventDefault();
    const parent = el.parentElement.getBoundingClientRect();
    startX = e.clientX; startY = e.clientY; startL = el.offsetLeft; startT = el.offsetTop;
    document.onmousemove = e2 => move(e2.clientX, e2.clientY, parent);
    document.onmouseup = () => { document.onmousemove = null; document.onmouseup = null; };
  };
  el.ontouchstart = function (e) {
    const t = e.touches[0];
    const parent = el.parentElement.getBoundingClientRect();
    startX = t.clientX; startY = t.clientY; startL = el.offsetLeft; startT = el.offsetTop;
    el.ontouchmove = e2 => { e2.preventDefault(); move(e2.touches[0].clientX, e2.touches[0].clientY, parent); };
    el.ontouchend = () => { el.ontouchmove = null; };
  };
}

/* ═══════════════════════════════════════
   GARMENT MOCKUP
═══════════════════════════════════════ */
function drawGarment() {
  if (!state.product) return;
  const svg = $('garment-svg');
  let extras = '';
  const zip = state.product.hasZipper ? (accentColors.find(c => c.name === state.zipper) || {}).hex : null;
  if (!window.PLUSMockup && state.product.id === 'jacket') {
    extras += `<line x1="100" y1="15" x2="100" y2="185" stroke="${(accentColors.find(c => c.name === state.zipper) || {}).hex || '#A8A8A8'}" stroke-width="2" stroke-dasharray="4,3"/>`;
  }
  if (state.product.hasLining) {
    const lc = colors.find(c => c.name === state.lining);
    if (lc) extras += `<text x="100" y="205" text-anchor="middle" font-size="9" fill="${lc.hex === '#FAFAF8' ? '#aaa' : lc.hex}" font-family="sans-serif">lining: ${esc(state.lining)}</text>`;
  }
  if (!window.PLUSMockup) extras += `<text x="100" y="16" text-anchor="middle" font-size="9" fill="rgba(0,0,0,0.3)" font-family="sans-serif">${currentView.toUpperCase()}</text>`;
  let printed = '';
  if (state.customText && state.textPlacement.toLowerCase() === currentView) {
    const fam = {bebas: 'Bebas Neue, sans-serif', dm: 'DM Sans, sans-serif', serif: 'Georgia, serif', mono: 'monospace'}[state.font];
    const fs = {sm: 8, md: 12, lg: 17}[state.textSize];
    const ink = state.color.name === 'White' || state.color.name === 'Cream' ? '#111110' : '#FAFAF8';
    printed = `<text x="100" y="150" text-anchor="middle" font-size="${fs}" fill="${ink}" font-family="${fam}">${esc(state.customText)}</text>`;
  }
  if (window.PLUSMockup) {
    // the text is printed into the fabric, under the folds and shading
    svg.innerHTML = PLUSMockup.inner(state.product.id, {color: state.color.hex, view: currentView, zip, after: printed}) + extras;
    return;
  }
  const strokeColor = state.color.name === 'White' || state.color.name === 'Cream' ? '#CCCCCC' : 'rgba(0,0,0,0.15)';
  const shape = getShape(state.product.id).replace(/FILL/g, state.color.hex).replace(/STROKE/g, strokeColor);
  svg.innerHTML = shape + extras + printed;
}

/* ═══════════════════════════════════════
   TEXT / QTY
═══════════════════════════════════════ */
function updateText() {
  state.customText = $('ctext').value;
  state.font = $('cfont').value;
  state.textSize = $('csize').value;
  syncPreview();
}
function changeQty(d) {
  state.qty = Math.max(1, Math.min(10000, state.qty + d));
  $('qty-val').textContent = state.qty;
  syncPreview();
}

/* ═══════════════════════════════════════
   PREVIEW SUMMARY
═══════════════════════════════════════ */
function syncPreview() {
  if (!state.product) return;
  drawGarment();
  const art = ['front', 'back', 'sleeve'].filter(z => state.artwork[z]).map(z => z[0].toUpperCase() + z.slice(1)).join(' · ') || 'None yet';
  const rows = [
    ['Garment', state.product.name], ['Color', state.color.name], ['Placement', state.placement],
    ['Artwork', art], ['Method', state.printMethod], ['Fabric', state.fabric],
    ['Thread', state.embroidery], ['Label', state.tag], ['Size / Qty', state.size + ' · ' + state.qty + 'u'],
  ];
  $('preview-summary').innerHTML = rows.map(([k, v]) =>
    `<div class="psum-row"><span class="psum-key">${esc(k)}</span><span class="psum-val">${esc(v)}</span></div>`).join('');
  saveDraft();
}

/* The design in progress is kept in this browser, so leaving the studio
   (posting a job, signing in, reloading) never loses it. */
const DRAFT_KEY = 'plus_studio_draft';
function saveDraft() {
  try { if (state.product) localStorage.setItem(DRAFT_KEY, JSON.stringify(serializeDesign())); } catch (e) {}
}
function readDraft() {
  try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch (e) { return null; }
}
function clearDraft() { try { localStorage.removeItem(DRAFT_KEY); } catch (e) {} }

/* ═══════════════════════════════════════
   STEPS
═══════════════════════════════════════ */
function renderSteps() {
  document.querySelectorAll('.sbtn').forEach((btn, i) => {
    btn.classList.remove('active', 'done');
    if (i === currentStep) btn.classList.add('active');
    else if (i < currentStep) btn.classList.add('done');
  });
  document.querySelectorAll('.step-panel').forEach((p, i) => p.classList.toggle('active', i === currentStep));
  window.scrollTo(0, 0);
}
function goStep(n) {
  currentStep = n;
  if (n === 6) buildReview();
  renderSteps();
  syncPreview();
}
function initStepButtons() {
  document.querySelectorAll('.sbtn').forEach(btn => { btn.onclick = () => goStep(+btn.dataset.step); });
}

/* ═══════════════════════════════════════
   DESIGN (de)serialization
═══════════════════════════════════════ */
function serializeDesign() {
  const art = {};
  ['front', 'back', 'sleeve'].forEach(z => { if (state.artwork[z]) art[z] = { ...state.artwork[z] }; });
  return {
    v: 1, productId: state.product.id, color: state.color.name, placement: state.placement, artwork: art,
    printMethod: state.printMethod, customText: state.customText, font: state.font, textSize: state.textSize,
    textPlacement: state.textPlacement, fabric: state.fabric, lining: state.lining, zipper: state.zipper,
    pocket: state.pocket, embroidery: state.embroidery, tag: state.tag, size: state.size, qty: state.qty,
  };
}
function loadDesign(d) {
  const p = products.find(x => x.id === d.productId);
  if (!p) { toast('That garment is no longer available.'); return false; }
  clearUploads();
  Object.assign(state, freshState(), {
    product: p,
    color: colors.find(c => c.name === d.color) || colors[0],
    placement: d.placement || placements[0],
    artwork: { front: null, back: null, sleeve: null, ...(d.artwork || {}) },
    printMethod: d.printMethod || printMethods[0].name,
    customText: d.customText || '', font: d.font || 'bebas', textSize: d.textSize || 'md',
    textPlacement: d.textPlacement || textPlacements[0],
    fabric: p.fabrics.includes(d.fabric) ? d.fabric : p.fabrics[0],
    lining: d.lining || 'Black', zipper: d.zipper || 'Silver', pocket: d.pocket || 'Match garment',
    embroidery: d.embroidery || 'White', tag: d.tag || tagTypes[0], size: d.size || 'M', qty: d.qty || 1,
  });
  openDetail(p);
  startCustomizer();
  loadArtPreviews();
  return true;
}

/* Summary rows used in the quote record + emails */
function orderFields() {
  const p = state.product, a = state.artwork;
  return [
    ['Garment', p.name + ' (' + p.price + ' base)'],
    ['Color', state.color.name + ' ' + state.color.hex],
    ['Placement', state.placement],
    ['Front artwork', a.front ? a.front.name : 'None'],
    ['Back artwork', a.back ? a.back.name : 'None'],
    ['Sleeve artwork', a.sleeve ? a.sleeve.name : 'None'],
    ['Print method', state.printMethod],
    ['Custom text', state.customText || 'None'],
    ['Text font / size', state.customText ? state.font + ' / ' + state.textSize : 'N/A'],
    ['Text placement', state.customText ? state.textPlacement : 'N/A'],
    ['Fabric', state.fabric],
    ['Lining', p.hasLining ? state.lining : 'N/A'],
    ['Zipper', p.hasZipper ? state.zipper : 'N/A'],
    ['Pocket', p.hasZipper ? state.pocket : 'N/A'],
    ['Embroidery thread', state.embroidery],
    ['Label type', state.tag],
    ['Size', state.size],
    ['Quantity', String(state.qty)],
  ];
}

/* ═══════════════════════════════════════
   REVIEW
═══════════════════════════════════════ */
function buildReview() {
  const a = state.artwork;
  $('rv-garment').textContent = state.product.name;
  $('rv-color').textContent = state.color.name;
  $('rv-placement').textContent = state.placement;
  $('rv-front').textContent = a.front ? a.front.name : 'None';
  $('rv-back').textContent = a.back ? a.back.name : 'None';
  $('rv-sleeve').textContent = a.sleeve ? a.sleeve.name : 'None';
  $('rv-method').textContent = state.printMethod;
  $('rv-text').textContent = state.customText || 'None';
  $('rv-fabric').textContent = state.fabric;
  $('rv-lining').textContent = state.product.hasLining ? state.lining : 'N/A';
  $('rv-emb').textContent = state.embroidery;
  $('rv-tag').textContent = state.tag;
  $('rv-size').textContent = state.size + ' · ' + state.qty + ' unit' + (state.qty > 1 ? 's' : '');
  $('rv-icon').textContent = state.product.icon;
  updateSaveBanner();
  prefillOrderForm();
}

/* ═══════════════════════════════════════
   QUOTE REQUEST
═══════════════════════════════════════ */
function prefillOrderForm(force) {
  if (!currentUser) return;
  if (force || !$('of-name').value) $('of-name').value = currentUser.name || '';
  if (force || !$('of-email').value) $('of-email').value = currentUser.email || '';
}
function showOrderError(msg) {
  const el = $('order-error');
  el.textContent = msg; el.hidden = !msg;
}

async function submitQuote(e) {
  e.preventDefault();
  showOrderError('');
  if (!state.product) return showScreen('screen-grid');
  const name = $('of-name').value.trim();
  const email = $('of-email').value.trim();
  const phone = $('of-phone').value.trim();
  const notes = $('of-notes').value.trim();
  if (!name) return showOrderError('Please enter your name.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return showOrderError('Please enter a valid email address.');
  if (Object.values(uploading).some(Boolean)) return showOrderError('Please wait for your artwork to finish uploading.');
  if (!sb) return showOrderError('Quote requests are not connected yet. Please try again later.');

  const btn = $('order-submit');
  btn.disabled = true; btn.textContent = 'Sending…';
  const id = uuid();
  const { error } = await sb.from('quotes').insert({
    id,
    user_id: currentUser ? currentUser.id : null,
    contact_name: name, contact_email: email, contact_phone: phone || null, notes: notes || null,
    design: serializeDesign(),
    summary: Object.fromEntries(orderFields()),
  });
  btn.disabled = false; btn.textContent = 'Send Quote Request →';
  if (error) return showOrderError('Your request did not go through: ' + friendlyError(error));

  clearDraft();
  $('success-ref').textContent = shortRef(id);
  $('of-notes').value = '';
  showScreen('screen-success');
}

function restart() {
  clearDraft();
  Object.assign(state, freshState());
  clearUploads();
  showScreen('screen-grid');
}

/* ═══════════════════════════════════════
   AUTH (Supabase Auth)
═══════════════════════════════════════ */
function userFromSession(session) {
  if (!session || !session.user) return null;
  const u = session.user;
  return { id: u.id, email: u.email, name: (u.user_metadata && u.user_metadata.full_name) || (u.email || '').split('@')[0] };
}

async function initAuth() {
  if (!sb) return;
  const { data } = await sb.auth.getSession();
  setUser(userFromSession(data.session));
  sb.auth.onAuthStateChange((event, session) => {
    setUser(userFromSession(session));
    if (event === 'PASSWORD_RECOVERY') { openLoginModal(); setAuthMode('newpass'); }
  });
}
function setUser(u) {
  const changed = (currentUser && currentUser.id) !== (u && u.id);
  currentUser = u;
  updateNavAuth();
  updateSaveBanner();
  if (changed) prefillOrderForm(true);
  if (changed && u && afterLogin) { const fn = afterLogin; afterLogin = null; fn(); }
  if (!u && $('screen-profile').classList.contains('active')) showScreen('screen-grid');
}
function updateNavAuth() {
  $('nav-acct-label').textContent = currentUser ? currentUser.name.split(' ')[0] : 'Sign in';
  $('nav-acct-icon').textContent = currentUser ? '●' : '○';
  $('nav-acct').classList.toggle('on', !!currentUser);
}
function handleAccountNav() {
  if (currentUser) openProfile(); else openLoginModal();
}

const AUTH_COPY = {
  signin:  { title: 'Sign in', sub: 'Sign in to save your designs and track your quotes.', btn: 'Sign in' },
  signup:  { title: 'Create account', sub: 'Join P.L.U.S. to save designs, track quotes and re-order in one click.', btn: 'Create account' },
  reset:   { title: 'Reset password', sub: "Enter your email and we'll send you a link to set a new password.", btn: 'Send reset link' },
  newpass: { title: 'New password', sub: 'Choose a new password for your account.', btn: 'Save password' },
};
function setAuthMode(mode) {
  authMode = mode;
  const c = AUTH_COPY[mode];
  $('m-title').textContent = c.title;
  $('m-sub').textContent = c.sub;
  $('m-submit').textContent = c.btn;
  $('m-name').style.display = mode === 'signup' ? 'block' : 'none';
  $('m-email').style.display = mode === 'newpass' ? 'none' : 'block';
  $('m-pass').style.display = mode === 'reset' ? 'none' : 'block';
  $('m-pass').autocomplete = mode === 'signin' ? 'current-password' : 'new-password';
  $('m-pass').placeholder = mode === 'signin' ? 'Password' : 'Password (8+ characters)';
  $('m-forgot').style.display = mode === 'signin' ? 'inline' : 'none';
  $('m-toggle').style.display = mode === 'newpass' ? 'none' : 'inline';
  $('m-toggle').textContent = mode === 'signin' ? "Don't have an account? Sign up" : 'Already have an account? Sign in';
  setAuthMsg('');
}
function setAuthMsg(msg, ok) {
  const el = $('m-msg');
  el.textContent = msg;
  el.classList.toggle('ok', !!ok);
}
function openLoginModal(then) {
  afterLogin = typeof then === 'function' ? then : null;
  if (!sb) { toast('Accounts are not connected yet.'); return; }
  setAuthMode('signin');
  $('login-modal').classList.add('open');
  setTimeout(() => $('m-email').focus(), 50);
}
function closeLoginModal() { $('login-modal').classList.remove('open'); $('m-pass').value = ''; }

async function handleAuthSubmit() {
  const email = $('m-email').value.trim();
  const pass = $('m-pass').value;
  const name = $('m-name').value.trim();
  const btn = $('m-submit');
  const redirectTo = location.origin + location.pathname;
  if (authMode !== 'newpass' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return setAuthMsg('Please enter a valid email address.');
  if ((authMode === 'signup' || authMode === 'newpass') && pass.length < 8) return setAuthMsg('Password must be at least 8 characters.');
  if (authMode === 'signin' && !pass) return setAuthMsg('Please enter your password.');

  btn.disabled = true; setAuthMsg('');
  try {
    if (authMode === 'signin') {
      const { error } = await sb.auth.signInWithPassword({ email, password: pass });
      if (error) throw error;
      closeLoginModal(); toast('Signed in');
    } else if (authMode === 'signup') {
      const { data, error } = await sb.auth.signUp({ email, password: pass, options: { data: { full_name: name || email.split('@')[0] }, emailRedirectTo: redirectTo } });
      if (error) throw error;
      if (data.session) { closeLoginModal(); toast('Account created'); }
      else setAuthMsg('Almost done — check your email and click the confirmation link.', true);
    } else if (authMode === 'reset') {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo });
      if (error) throw error;
      setAuthMsg('If that email has an account, a reset link is on its way.', true);
    } else if (authMode === 'newpass') {
      const { error } = await sb.auth.updateUser({ password: pass });
      if (error) throw error;
      closeLoginModal(); toast('Password updated');
    }
  } catch (err) {
    setAuthMsg(friendlyError(err));
  } finally {
    btn.disabled = false;
  }
}
async function signOut() {
  if (sb) await sb.auth.signOut();
  setUser(null);
  showScreen('screen-grid');
}

/* ═══════════════════════════════════════
   SAVED DESIGNS
═══════════════════════════════════════ */
function updateSaveBanner() {
  const banner = $('save-banner');
  if (!banner) return;
  banner.classList.remove('saved');
  if (!currentUser) {
    $('save-text').textContent = 'Sign in to save this design for easy re-ordering.';
    $('save-btn').textContent = 'Sign in to save';
    $('save-btn').onclick = () => openLoginModal(saveDesign);
  } else {
    $('save-text').textContent = 'Save this design to your account for easy re-ordering.';
    $('save-btn').textContent = 'Save Design';
    $('save-btn').onclick = saveDesign;
  }
  $('save-btn').disabled = false;
}

async function saveDesign() {
  if (!currentUser) { openLoginModal(saveDesign); return; }
  if (!state.product) return;
  const btn = $('save-btn');
  btn.disabled = true;
  const { error } = await sb.from('designs').insert({
    user_id: currentUser.id,
    name: state.product.name + ' — ' + state.color.name,
    data: serializeDesign(),
  });
  btn.disabled = false;
  if (error) { toast('Could not save: ' + friendlyError(error)); return; }
  $('save-banner').classList.add('saved');
  $('save-text').textContent = '✓ Design saved to your account!';
  btn.textContent = 'View account';
  btn.onclick = openProfile;
}

/* ═══════════════════════════════════════
   ACCOUNT PAGE
═══════════════════════════════════════ */
let designsCache = [], quotesCache = [];

async function openProfile() {
  if (!currentUser) { openLoginModal(openProfile); return; }
  $('profile-name').textContent = currentUser.name.split(' ')[0];
  $('quotes-container').innerHTML = '<div class="loading">Loading…</div>';
  $('designs-container').innerHTML = '<div class="loading">Loading…</div>';
  showScreen('screen-profile');
  const [q, d] = await Promise.all([
    sb.from('quotes').select('id, created_at, status, price_cents, deposit_cents, amount_paid_cents, design, summary').order('created_at', { ascending: false }),
    sb.from('designs').select('id, created_at, name, data').order('created_at', { ascending: false }),
  ]);
  quotesCache = q.data || [];
  designsCache = d.data || [];
  renderQuotes(q.error);
  renderDesigns(d.error);
}

function renderQuotes(err) {
  const c = $('quotes-container');
  if (err) { c.innerHTML = `<div class="empty-sub">Could not load quotes: ${esc(friendlyError(err))}</div>`; return; }
  if (!quotesCache.length) { c.innerHTML = '<div class="empty-sub small">No quote requests yet.</div>'; return; }
  c.innerHTML = `<div class="qlist">${quotesCache.map(q => {
    const p = products.find(x => x.id === (q.design && q.design.productId));
    const s = q.summary || {};
    return `<div class="qrow">
      <span class="qicon">${p ? p.icon : '✦'}</span>
      <div class="qmain">
        <div class="qtitle">${esc((p ? p.name : 'Custom piece') + ' — ' + ((q.design && q.design.color) || ''))}</div>
        <div class="qmeta">${esc(shortRef(q.id))} · ${esc(fmtDate(q.created_at))} · Qty ${esc(s.Quantity || (q.design && q.design.qty) || '')}</div>
      </div>
      <div class="qright">
        <span class="status-pill st-${esc(q.status)}">${esc(QUOTE_STATUS[q.status] || q.status)}</span>
        ${q.price_cents != null ? `<div class="qprice">${esc(fmtMoney(q.price_cents))}</div>` : ''}
        <button class="da" onclick="reorderQuote('${q.id}')">Order again</button>
      </div>
    </div>`;
  }).join('')}</div>`;
}

function renderDesigns(err) {
  const c = $('designs-container');
  if (err) { c.innerHTML = `<div class="empty-sub">Could not load designs: ${esc(friendlyError(err))}</div>`; return; }
  if (!designsCache.length) {
    c.innerHTML = `<div class="empty-state"><div style="font-size:48px;margin-bottom:1rem;">✦</div><div class="empty-title">No saved designs yet</div><div class="empty-sub">Customize a piece and save it here.</div><button class="btn-new" onclick="restart()">Browse products</button></div>`;
    return;
  }
  c.innerHTML = `<div class="dgrid">${designsCache.map(row => {
    const d = row.data || {};
    const p = products.find(x => x.id === d.productId);
    const col = colors.find(x => x.name === d.color);
    return `<div class="dcard">
      <div class="dthumb" style="${col ? 'background:' + col.hex + '22;' : ''}">
        <span style="font-size:52px;">${p ? p.icon : '✦'}</span>
        <div class="ddate">${esc(fmtDate(row.created_at))}</div>
      </div>
      <div class="dbody">
        <div class="dname">${esc(row.name || (p ? p.name : 'Design'))}</div>
        <div class="dmeta">${esc(d.fabric)} · ${esc(d.printMethod)}<br>${esc(d.placement)}${d.customText ? ' · "' + esc(d.customText) + '"' : ''}</div>
        <div class="dactions">
          <button class="da p" onclick="openSavedDesign('${row.id}')">Re-order</button>
          <button class="da" onclick="openSavedDesign('${row.id}')">Edit</button>
          <button class="da" onclick="shareDesign('${row.id}')">Share</button>
          <button class="da" onclick="deleteDesign('${row.id}')" style="color:var(--gray-400);" aria-label="Delete design">✕</button>
        </div>
      </div>
    </div>`;
  }).join('')}</div>`;
}

function openSavedDesign(id) {
  const row = designsCache.find(x => x.id === id);
  if (row) loadDesign(row.data || {});
}
function reorderQuote(id) {
  const q = quotesCache.find(x => x.id === id);
  if (q) loadDesign(q.design || {});
}
function shareDesign(id) {
  const row = designsCache.find(x => x.id === id);
  if (!row) return;
  const d = row.data || {};
  const p = products.find(x => x.id === d.productId);
  const txt = `Custom ${p ? p.name : 'piece'} from PeopleLikeUsStudios™\nColor: ${d.color} · ${d.fabric} · ${d.printMethod}\n${location.origin}`;
  (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => toast('Copied to clipboard'), () => toast('Could not copy'));
}
async function deleteDesign(id) {
  if (!confirm('Delete this saved design?')) return;
  const { error } = await sb.from('designs').delete().eq('id', id);
  if (error) { toast('Could not delete: ' + friendlyError(error)); return; }
  designsCache = designsCache.filter(d => d.id !== id);
  renderDesigns();
}

/* ═══════════════════════════════════════
   INIT
═══════════════════════════════════════ */
function init() {
  $('year').textContent = new Date().getFullYear();
  if (CFG.contactEmail) $('foot-links').innerHTML = `<a href="mailto:${esc(CFG.contactEmail)}">${esc(CFG.contactEmail)}</a>`;
  if (!sb) $('config-banner').hidden = false;
  renderGrid('all');
  initStepButtons();
  initDropZones();
  $('plus-order-form').addEventListener('submit', submitQuote);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeLoginModal(); });
  initAuth();
  initEmbed();
}

/* When the studio is shown inside the main site (index.html → Design Studio),
   it is loaded as /studio.html?embed=1&product=<id>: hide our own nav/footer,
   use the site's gold accent and jump straight into that product. */
function initEmbed() {
  const q = new URLSearchParams(location.search);
  if (q.get('embed') === '1') document.body.classList.add('embed');
  const p = products.find(x => x.id === q.get('product'));
  if (!p) return;
  const draft = readDraft();
  if (draft && draft.productId === p.id && loadDesign(draft)) return;
  openDetail(p); startCustomizer();
}
// Read by the main site's "Post to producers" button (same origin).
window.getStudioDesign = function () {
  if (!state.product) return null;
  const d = serializeDesign();
  d.colorHex = state.color.hex;
  d.artwork = Object.values(d.artwork).map(a => a.name);
  return d;
};
init();
