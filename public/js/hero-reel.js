/* P.L.U.S. hero reel: a 12-second loop drawn in code from the garment mockups.
   01 Design it → 02 Post it → 03 Get it made.
   Every frame is computed from the time t, so the same reel can be exported to MP4
   (open /reel.html?render=1 and call PLUSReel.seek(t)).

   PLUSReel.mount(element, { autoplay: true, chrome: true })                         */
(function () {
  'use strict';
  var W = 1280, H = 720, LEN = 12;
  // stage size and the few positions the animation needs, per orientation
  var LAYOUT = {
    h: { W: 1280, H: 720, swX: 1010, swY: 236, printX: 640, printY: 360, lineX: 520 },
    v: { W: 720, H: 1280, swX: 298, swY: 886, printX: 360, printY: 612, lineX: 140 }
  };
  var COLORS = [['CEMENT', '#B9B5AC'], ['BLACK', '#161616'], ['COBALT', '#2F4A7A'], ['OLIVE', '#3E4A35'], ['BONE', '#E9E3D6']];
  var FINAL = 1;                       // the colorway they "pick"
  var PRINT = { text: 'PLUS LA', sub: 'PEOPLE LIKE US' };
  var LINE = ['tshirt', 'hoodie', 'hat', 'jacket', 'bag', 'tshirt', 'hoodie', 'hat'];
  var BIDS = [
    { who: 'Eastside Print Co.', v: true, price: '$13.20', days: '9d' },
    { who: 'Thread Lab', v: true, price: '$14.50', days: '12d' },
    { who: 'Quick Prints', v: false, price: '$9.00', days: '20d' }
  ];

  var clamp = function (x, a, b) { return Math.max(a == null ? 0 : a, Math.min(b == null ? 1 : b, x)); };
  var seg = function (t, a, b) { return clamp((t - a) / (b - a)); };
  var ease = function (x) { return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
  var out = function (x) { return 1 - Math.pow(1 - x, 3); };
  var back = function (x) { var c = 1.6; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
  var lerp = function (a, b, x) { return a + (b - a) * x; };
  var mk = function (id, o) { return window.PLUSMockup ? PLUSMockup.svg(id, o) : ''; };

  function build(root, opts) {
    var L = opts.vertical ? LAYOUT.v : LAYOUT.h;
    root.classList.add('pr-reel');
    if (opts.vertical) root.classList.add('pr-v');
    root.innerHTML =
      '<div class="pr-stage" style="width:' + L.W + 'px;height:' + L.H + 'px">' +
        '<div class="pr-grid"></div>' +
        // scene 1: design
        '<div class="pr-s1">' +
          '<div class="pr-k">01 // DESIGN IT</div><div class="pr-title">Design it.</div>' +
          '<div class="pr-sub">Pick a blank. Pick a colorway. Drop your art.</div>' +
          '<div class="pr-hood">' + COLORS.map(function (c, i) { return '<div class="pr-layer" data-c="' + i + '">' + mk('hoodie', { color: c[1] }) + '</div>'; }).join('') +
            '<div class="pr-layer pr-printed">' + mk('hoodie', { color: COLORS[FINAL][1], print: PRINT }) + '</div>' +
            '<div class="pr-stamp">PLUS LA</div></div>' +
          '<div class="pr-swatches"><div class="pr-k">COLORWAY</div>' + COLORS.map(function (c, i) {
            return '<div class="pr-sw" data-i="' + i + '"><i style="background:' + c[1] + '"></i><span>' + c[0] + '</span></div>';
          }).join('') + '<div class="pr-ring"></div></div>' +
          '<div class="pr-cursor"></div>' +
        '</div>' +
        // scene 2: post
        '<div class="pr-s2">' +
          '<div class="pr-k">02 // POST IT</div><div class="pr-title">Post it.</div>' +
          '<div class="pr-sub">Verified studios send you bids.</div>' +
          '<div class="pr-spec"><div class="pr-spec-mock">' + mk('hoodie', { color: COLORS[FINAL][1], print: PRINT }) + '</div>' +
            '<div class="pr-spec-body"><div class="pr-k">JOB-PLS026 · OPEN</div><b>Hoodie × 50</b>' +
            '<dl><div><dt>METHOD</dt><dd>Screen print</dd></div><div><dt>COLOR</dt><dd>Black</dd></div><div><dt>TIMELINE</dt><dd>3 weeks</dd></div></dl></div></div>' +
          '<div class="pr-bids"><div class="pr-k pr-bids-k">BIDS · VERIFIED FIRST</div>' + BIDS.map(function (b, i) {
            return '<div class="pr-bid" data-i="' + i + '"><span class="pr-bid-who">' + b.who + (b.v ? ' <em>✓ VERIFIED</em>' : ' <u>NOT VERIFIED</u>') + '</span>' +
              '<span class="pr-bid-n"><b>' + b.price + '</b><i>/ unit</i></span><span class="pr-bid-n"><b>' + b.days + '</b><i>turnaround</i></span>' +
              '<span class="pr-acc">ACCEPTED</span></div>';
          }).join('') + '</div>' +
        '</div>' +
        // scene 3: made
        '<div class="pr-s3">' +
          '<div class="pr-k">03 // GET IT MADE</div><div class="pr-title">Get it made.</div>' +
          '<div class="pr-sub">Deposit paid. Production tracked. Delivered.</div>' +
          '<div class="pr-line"><div class="pr-belt"></div>' + LINE.map(function (id, i) {
            return '<div class="pr-item" data-i="' + i + '">' + mk(id, { color: COLORS[FINAL][1], print: id === 'hat' ? { text: 'PLUS', size: 18 } : id === 'jacket' ? { text: 'P', size: 18 } : PRINT }) + '</div>';
          }).join('') + '<div class="pr-press"><span></span></div></div>' +
          '<div class="pr-count"><div class="pr-k">UNITS</div><b><span class="pr-n">00</span><i>/50</i></b></div>' +
          '<div class="pr-chip"><span class="pr-chip-a">● IN PRODUCTION</span><span class="pr-chip-b">✓ COMPLETE</span></div>' +
        '</div>' +
        // end card
        '<div class="pr-end"><div class="pr-end-logo">[P.L.U.S.]<sup>™</sup></div><div class="pr-end-t">Design it. Post it. Get it made.</div>' +
          '<div class="pr-k">PEOPLELIKEUSSTUDIOS™ · DESIGN × MANUFACTURING · HOLLYWOOD, CA</div></div>' +
        // camera chrome
        (opts.chrome === false ? '' :
        '<div class="pr-chrome"><span class="pr-rec">● REC</span><span>PLUS://STUDIO-CAM 01</span><span class="pr-scene">DESIGN</span><span class="pr-tc">00:00:00:00</span></div>' +
        '<span class="pr-c tl"></span><span class="pr-c tr"></span><span class="pr-c bl"></span><span class="pr-c br"></span>' +
        '<div class="pr-prog"><div data-s="0"><i></i><span>DESIGN</span></div><div data-s="1"><i></i><span>POST</span></div><div data-s="2"><i></i><span>MADE</span></div></div>') +
      '</div>';
    var q = function (s) { return root.querySelector(s); }, qa = function (s) { return Array.prototype.slice.call(root.querySelectorAll(s)); };
    return {
      L: L,
      stage: q('.pr-stage'), s1: q('.pr-s1'), s2: q('.pr-s2'), s3: q('.pr-s3'), end: q('.pr-end'),
      layers: qa('.pr-layer[data-c]'), printed: q('.pr-printed'), stamp: q('.pr-stamp'), hood: q('.pr-hood'),
      sws: qa('.pr-sw'), ring: q('.pr-ring'), cursor: q('.pr-cursor'), swatches: q('.pr-swatches'),
      spec: q('.pr-spec'), bids: qa('.pr-bid'), bidsK: q('.pr-bids-k'),
      items: qa('.pr-item'), belt: q('.pr-belt'), press: q('.pr-press'), n: q('.pr-n'), chipA: q('.pr-chip-a'), chipB: q('.pr-chip-b'), count: q('.pr-count'), chip: q('.pr-chip'),
      scene: q('.pr-scene'), tc: q('.pr-tc'), prog: qa('.pr-prog > div'), rec: q('.pr-rec'),
      titles: qa('.pr-title'), ks: qa('.pr-s1 > .pr-k, .pr-s2 > .pr-k, .pr-s3 > .pr-k'), subs: qa('.pr-sub')
    };
  }

  // set style helpers
  var op = function (el, v) { el.style.opacity = v.toFixed(3); };
  var tf = function (el, s) { el.style.transform = s; };

  // the frame at time t (seconds, 0..12)
  function frame(e, t) {
    t = ((t % LEN) + LEN) % LEN;
    // scene visibility windows with 0.35s crossfades
    var v1 = 1 - seg(t, 3.75, 4.1), v2 = seg(t, 3.9, 4.25) * (1 - seg(t, 7.75, 8.1)), v3 = seg(t, 7.9, 8.25) * (1 - seg(t, 11.0, 11.3));
    var vEnd = seg(t, 11.1, 11.4) * (1 - seg(t, 11.8, 12));
    op(e.s1, v1); op(e.s2, v2); op(e.s3, v3); op(e.end, vEnd);
    e.s1.style.visibility = v1 > 0 ? 'visible' : 'hidden'; e.s2.style.visibility = v2 > 0 ? 'visible' : 'hidden';
    e.s3.style.visibility = v3 > 0 ? 'visible' : 'hidden'; e.end.style.visibility = vEnd > 0 ? 'visible' : 'hidden';

    // titles slide up per scene
    [[0, 0.1], [1, 4.1], [2, 8.15]].forEach(function (p) {
      var x = out(seg(t, p[1], p[1] + 0.6));
      tf(e.titles[p[0]], 'translateY(' + lerp(28, 0, x).toFixed(1) + 'px)'); op(e.titles[p[0]], x);
      op(e.ks[p[0]], out(seg(t, p[1] - 0.05, p[1] + 0.4)));
      var y = out(seg(t, p[1] + 0.25, p[1] + 0.85)); op(e.subs[p[0]], y); tf(e.subs[p[0]], 'translateY(' + lerp(14, 0, y).toFixed(1) + 'px)');
    });

    /* ── scene 1: colorways + print ── */
    // color index steps: cement → black → cobalt → olive → bone → black (picked)
    var steps = [0, 0.55, 1.0, 1.4, 1.8, 2.25];
    var order = [0, 1, 2, 3, 4, FINAL], ci = 0;
    for (var i = 0; i < steps.length; i++) if (t >= steps[i]) ci = i;
    var fade = seg(t, steps[ci], steps[ci] + 0.18);
    var cur = order[ci], prev = order[Math.max(0, ci - 1)];
    e.layers.forEach(function (l, j) { op(l, j === cur ? (ci === 0 ? 1 : fade) : (j === prev && ci > 0 ? 1 - fade : 0)); });
    var pr = seg(t, 2.75, 3.0);
    op(e.printed, pr);
    var st = seg(t, 2.6, 3.0);
    op(e.stamp, st > 0 && st < 1 ? Math.sin(st * Math.PI) : 0);
    tf(e.stamp, 'translate(-50%,-50%) scale(' + lerp(1.8, 0.9, out(st)).toFixed(3) + ') rotate(-6deg)');
    var hx = out(seg(t, 0, 0.7));
    tf(e.hood, 'translateY(' + lerp(30, 0, hx).toFixed(1) + 'px) scale(' + (lerp(0.94, 1, hx) + Math.sin(t * 1.4) * 0.004).toFixed(4) + ')');
    op(e.hood, hx);
    // swatches + ring + cursor
    op(e.swatches, out(seg(t, 0.2, 0.7)));
    e.sws.forEach(function (s, j) { s.classList.toggle('on', j === cur); });
    var rowH = 52, top0 = 34;
    var ringY = top0 + cur * rowH, prevY = top0 + prev * rowH;
    var ry = lerp(prevY, ringY, ease(fade));
    tf(e.ring, 'translateY(' + ry.toFixed(1) + 'px)');
    // cursor travels to the swatch, then to the chest for the print
    var cx, cy;
    var L = e.L;
    if (t < 2.4) { cx = L.swX; cy = L.swY + ry; }
    else { var m = ease(seg(t, 2.3, 2.7)); cx = lerp(L.swX, L.printX, m); cy = lerp(L.swY + ry, L.printY, m); }
    var press = (t > 2.25 && t < 2.35) || (t > 2.7 && t < 2.82) || steps.some(function (s) { return t > s - 0.06 && t < s + 0.04 && s > 0; });
    tf(e.cursor, 'translate(' + cx.toFixed(1) + 'px,' + cy.toFixed(1) + 'px) scale(' + (press ? 0.8 : 1) + ')');
    op(e.cursor, seg(t, 0.4, 0.7) * (1 - seg(t, 3.3, 3.6)));

    /* ── scene 2: spec card + bids ── */
    var sp = out(seg(t, 4.2, 4.8));
    tf(e.spec, 'translateX(' + lerp(-60, 0, sp).toFixed(1) + 'px)'); op(e.spec, sp);
    op(e.bidsK, out(seg(t, 4.7, 5.0)));
    var at = [4.9, 5.45, 6.0];
    e.bids.forEach(function (b, j) {
      var x = back(seg(t, at[j], at[j] + 0.45));
      tf(b, 'translateX(' + lerp(80, 0, clamp(x, 0, 1.2)).toFixed(1) + 'px)'); op(b, clamp(seg(t, at[j], at[j] + 0.3)));
    });
    var acc = seg(t, 6.9, 7.15);
    e.bids[0].classList.toggle('won', acc > 0.5);
    e.bids.forEach(function (b, j) { if (j > 0) op(b, clamp(seg(t, at[j], at[j] + 0.3)) * lerp(1, 0.38, acc)); });

    /* ── scene 3: production line ── */
    var lt = Math.max(0, t - 8.0);
    var speed = 150; // px per second
    var gap = 190;
    e.items.forEach(function (it, j) {
      var x = -220 + j * gap - lt * speed + e.L.lineX;
      while (x < -260) x += gap * e.items.length;
      tf(it, 'translateX(' + x.toFixed(1) + 'px)');
    });
    e.belt.style.backgroundPosition = (-(lt * speed) % 40).toFixed(1) + 'px 0';
    var pressY = Math.abs(Math.sin(lt * Math.PI * speed / gap));
    tf(e.press, 'translateY(' + (pressY * 16).toFixed(1) + 'px)');
    var units = Math.round(50 * ease(seg(t, 8.3, 10.6)));
    e.n.textContent = (units < 10 ? '0' : '') + units;
    var done = seg(t, 10.6, 10.8);
    op(e.chipA, 1 - done); op(e.chipB, done);
    e.chip.classList.toggle('done', done > 0.5);
    op(e.count, out(seg(t, 8.3, 8.7))); op(e.chip, out(seg(t, 8.4, 8.8)));

    /* ── end card ── */
    var ec = out(seg(t, 11.1, 11.6));
    tf(e.end, 'scale(' + lerp(1.04, 1, ec).toFixed(3) + ')');

    /* ── chrome ── */
    if (e.tc) {
      var s = Math.floor(t), f = Math.floor((t - s) * 24);
      e.tc.textContent = '00:00:' + (s < 10 ? '0' : '') + s + ':' + (f < 10 ? '0' : '') + f;
      var sc = t < 4 ? 0 : t < 8 ? 1 : 2;
      e.scene.textContent = ['DESIGN', 'POST', 'MADE'][sc] + (t >= 11.1 ? ' · END' : '');
      e.prog.forEach(function (p, j) {
        var x = clamp((t - j * 4) / 4);
        p.firstChild.style.transform = 'scaleX(' + x.toFixed(3) + ')';
        p.classList.toggle('on', j === sc);
      });
      op(e.rec, Math.floor(t * 2) % 2 ? 0.35 : 1);
    }
  }

  function fit(root, e) {
    var w = root.clientWidth || e.L.W;
    e.stage.style.transform = 'scale(' + (w / e.L.W) + ')';
    root.style.height = (w * e.L.H / e.L.W) + 'px';
  }

  function mount(root, opts) {
    opts = opts || {};
    if (!root || root.__reel) return root && root.__reel;
    var e = build(root, opts);
    var api = { t: 0, playing: false, el: root };
    var raf = 0, last = 0, visible = true;
    var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    function tick(now) {
      if (!api.playing) return;
      if (last) api.t = (api.t + Math.min(0.1, (now - last) / 1000)) % LEN;
      last = now; frame(e, api.t);
      raf = requestAnimationFrame(tick);
    }
    api.seek = function (t) { api.t = t; frame(e, t); };
    api.play = function () { if (api.playing || !visible) return; api.playing = true; last = 0; raf = requestAnimationFrame(tick); root.classList.remove('paused'); };
    api.pause = function () { api.playing = false; cancelAnimationFrame(raf); root.classList.add('paused'); };
    api.toggle = function () { api.playing ? (api.pause(), api.user = 'paused') : (api.user = null, api.play()); };
    api.fit = function () { fit(root, e); };
    fit(root, e);
    window.addEventListener('resize', function () { fit(root, e); });
    if ('ResizeObserver' in window) new ResizeObserver(function () { fit(root, e); }).observe(root);
    if ('IntersectionObserver' in window && opts.autoplay !== false) {
      new IntersectionObserver(function (en) {
        visible = en[0].isIntersecting;
        if (!visible) { if (api.playing) api.pause(); }
        else if (!reduce && api.user !== 'paused' && !document.hidden) api.play();
      }, { threshold: 0.15 }).observe(root);
    }
    document.addEventListener('visibilitychange', function () { if (document.hidden) api.pause(); else if (visible && !reduce && api.user !== 'paused' && opts.autoplay !== false) api.play(); });
    api.seek(reduce ? 10.9 : 0);
    if (opts.autoplay !== false && !reduce) api.play();
    else root.classList.add('paused');
    root.__reel = api;
    return api;
  }

  window.PLUSReel = { mount: mount, length: LEN, width: W, height: H };

  // homepage hero: <div id="hx-reel"> + <button id="hx-reel-btn">
  function autoMount() {
    var el = document.getElementById('hx-reel');
    if (!el) return;
    var r = mount(el), b = document.getElementById('hx-reel-btn');
    if (!b) return;
    var sync = function () {
      b.textContent = r.playing ? '\u275A\u275A' : '\u25B6';
      b.setAttribute('aria-label', r.playing ? 'Pause video' : 'Play video');
    };
    b.addEventListener('click', function () { r.toggle(); sync(); });
    setInterval(sync, 600); sync();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoMount); else autoMount();
})();
