/*
  PLUS garment mockups — original illustrated flat-lays drawn as SVG, so any
  colour and print can be shown live. Shared by the main site (index.html)
  and the Design Studio (studio.html).

    PLUSMockup.svg(id, {color, view, print, label})   → full <svg> markup
    PLUSMockup.inner(id, {...})                       → contents for an existing
                                                        <svg viewBox="0 0 200 220">
  id:    tshirt jersey hoodie jacket pants sweatpants shorts hat bag socks dress blazer skirt
  color: '#rrggbb'
  view:  'front' (default) | 'back' | 'sleeve' — back hides front-only details
  print: {text, sub, ink, size}  optional graphic in the print area
*/
(function () {
  'use strict';
  var uid = 0;

  function hexToRgb(h) {
    h = String(h || '#888888').replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    var n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function shade(hex, amt) {             // amt -1..1 (negative = darker)
    var c = hexToRgb(hex).map(function (v) {
      return Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt);
    });
    return '#' + c.map(function (v) { return ('0' + Math.max(0, Math.min(255, v)).toString(16)).slice(-2); }).join('');
  }
  function lum(hex) {
    var c = hexToRgb(hex);
    return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /* Each garment: body (silhouette, filled with the colour), trims (filled
     with a slightly different shade), lines (seams/stitches), folds (soft
     shadows), front (front-only details), print area {x,y,w,h}. */
  var G = {
    tshirt: {
      tex: 'knit', label: [95, 24.5, 10, 4.5],
      body: 'M78,22 Q100,36 122,22 L148,27 Q158,30 166,38 L184,58 L166,82 L151,73 Q148,130 151,194 Q100,202 49,194 Q52,130 49,73 L34,82 L16,58 L34,38 Q42,30 52,27 Z',
      inside: 'M80,22 Q100,27 120,22 Q100,33 80,22 Z',
      trims: ['M78,22 Q100,36 122,22 L118,26 Q100,41 82,26 Z'],
      lines: ['M150,30 Q146,52 150,72', 'M50,30 Q54,52 50,72', 'M180,55 L162,79', 'M20,55 L38,79', 'M52,190 Q100,194 148,190', 'M83,29 Q100,43 117,29'],
      folds: ['M70,96 Q78,146 64,192', 'M134,104 Q124,150 138,192', 'M150,76 Q136,82 128,96', 'M50,76 Q64,82 72,96', 'M100,150 Q96,172 102,196', 'M156,44 Q160,58 172,66', 'M44,44 Q40,58 28,66', 'M112,178 Q120,186 118,196'],
      print: { x: 72, y: 62, w: 56, h: 58 }
    },
    jersey: {
      tex: 'mesh', label: [95, 21.5, 10, 4],
      body: 'M76,20 L100,46 L124,20 L152,26 L182,56 L164,78 L150,70 L152,196 Q100,200 48,196 L50,70 L36,78 L18,56 L48,26 Z',
      inside: 'M81,20 L100,40 L119,20 Q100,24 81,20 Z',
      trims: ['M76,20 L100,46 L124,20 L119,20 L100,40 L81,20 Z', 'M144,72 L150,70 L152,196 L146,196 Z', 'M56,72 L50,70 L48,196 L54,196 Z', 'M182,56 L164,78 L160,74 L178,52 Z', 'M18,56 L36,78 L40,74 L22,52 Z'],
      lines: ['M150,28 L146,70', 'M50,28 L54,70', 'M52,190 Q100,194 148,190'],
      folds: ['M72,96 Q80,146 66,192', 'M130,100 Q122,150 136,192', 'M150,74 Q138,80 130,94', 'M50,74 Q62,80 70,94', 'M100,140 Q96,166 102,194'],
      print: { x: 70, y: 64, w: 60, h: 70 }
    },
    hoodie: {
      tex: 'fleece', label: [95, 27, 10, 4.5],
      back: 'M68,30 Q62,2 100,0 Q138,2 132,30 Z',
      body: 'M70,26 Q100,36 130,26 L156,34 Q172,40 178,66 L192,170 L170,176 L154,100 L154,186 L46,186 L46,100 L30,176 L8,170 L22,66 Q28,40 44,34 Z',
      inside: 'M82,28 Q84,11 100,10 Q116,11 118,28 Q100,40 82,28 Z',
      trims: ['M46,186 L154,186 L153,199 L47,199 Z', 'M8,170 L30,176 L28,188 L7,182 Z', 'M192,170 L170,176 L172,188 L193,182 Z', 'M70,26 Q74,6 100,4 Q126,6 130,26 Q126,10 100,8 Q74,10 70,26 Z'],
      ribs: [[47, 186, 153, 199, 4], [8, 172, 29, 186, 3], [171, 172, 192, 186, 3]],
      lines: ['M154,40 Q150,70 154,100', 'M46,40 Q50,70 46,100'],
      front: ['M66,130 L134,130 L144,176 L56,176 Z|pocket', 'M68,133 Q62,152 58,174', 'M132,133 Q138,152 142,174', 'M93,34 L90,82|cord', 'M107,34 L110,82|cord'],
      folds: ['M64,92 Q72,140 60,184', 'M138,96 Q128,140 140,184', 'M24,90 Q28,130 20,168', 'M176,90 Q172,130 180,168', 'M154,102 Q140,108 134,120', 'M46,102 Q60,108 66,120', 'M14,150 Q22,158 26,170', 'M186,150 Q178,158 174,170', 'M84,34 Q90,46 86,60', 'M116,34 Q110,46 114,60', 'M38,46 Q32,60 34,76', 'M162,46 Q168,60 166,76'],
      print: { x: 66, y: 88, w: 68, h: 38 }
    },
    jacket: {
      tex: 'nylon',
      body: 'M72,22 Q100,30 128,22 L156,32 Q172,38 178,64 L190,166 L170,172 L154,98 L154,184 L46,184 L46,98 L30,172 L10,166 L22,64 Q28,38 44,32 Z',
      inside: 'M76,18 Q100,26 124,18 Q100,22 76,18 Z',
      trims: ['M72,22 Q100,30 128,22 L126,11 Q100,18 74,11 Z', 'M46,184 L154,184 L153,198 L47,198 Z', 'M10,166 L30,172 L28,185 L9,180 Z', 'M190,166 L170,172 L172,185 L191,180 Z'],
      ribs: [[47, 184, 153, 198, 4], [10, 168, 29, 183, 3], [171, 168, 190, 183, 3], [75, 12, 125, 24, 4]],
      lines: ['M154,38 Q150,68 154,98', 'M46,38 Q50,68 46,98'],
      front: ['M100,24 L100,198|zip', 'M58,132 L70,166', 'M142,132 L130,166', 'M24,82 L40,80 L42,98 L26,100 Z|pocket'],
      folds: ['M66,92 Q74,140 62,182', 'M136,96 Q126,140 138,182', 'M26,92 Q30,130 22,164', 'M174,92 Q170,130 178,164', 'M154,100 Q140,110 132,128', 'M46,100 Q60,110 68,128', 'M16,140 Q24,150 26,164', 'M184,140 Q176,150 174,164', 'M60,170 Q76,176 92,172', 'M108,172 Q124,176 140,170', 'M36,50 Q32,64 34,80', 'M164,50 Q168,64 166,80'],
      print: { x: 62, y: 58, w: 30, h: 28 },
      backPrint: { x: 60, y: 50, w: 80, h: 80 }
    },
    pants: {
      tex: 'twill',
      body: 'M54,10 L146,10 L152,60 L162,206 L112,206 L100,92 L88,206 L38,206 L48,60 Z',
      trims: ['M54,10 L146,10 L147,22 L53,22 Z'],
      lines: ['M44,200 L84,200', 'M116,200 L158,200'],
      front: ['M104,22 L104,68 Q103,76 96,80', 'M58,22 Q66,48 52,56', 'M142,22 Q134,48 148,56', 'M66,8 L66,24|loop', 'M100,8 L100,24|loop', 'M134,8 L134,24|loop'],
      creases: ['M72,60 L64,204', 'M128,60 L136,204'],
      folds: ['M60,120 Q70,150 58,200', 'M140,120 Q130,150 142,200', 'M100,92 Q96,100 92,120', 'M48,176 Q64,184 84,180', 'M116,180 Q136,184 152,176', 'M56,190 Q70,196 86,194', 'M114,194 Q130,196 146,190', 'M100,92 Q104,100 108,120', 'M80,30 Q90,40 96,62'],
      print: { x: 56, y: 34, w: 30, h: 36 }
    },
    sweatpants: {
      tex: 'fleece',
      body: 'M52,12 L148,12 L154,60 L150,186 L116,186 L100,90 L84,186 L50,186 L46,60 Z',
      trims: ['M52,12 L148,12 L148,30 L52,30 Z', 'M50,186 L84,186 L82,204 L52,204 Z', 'M116,186 L150,186 L148,204 L118,204 Z'],
      ribs: [[53, 12, 147, 30, 3], [51, 186, 83, 204, 3], [117, 186, 149, 204, 3]],
      lines: ['M56,32 Q62,56 52,70', 'M144,32 Q138,56 148,70'],
      front: ['M96,28 Q94,44 92,58|cord', 'M104,28 Q106,44 108,58|cord'],
      folds: ['M64,100 Q72,140 60,184', 'M136,100 Q128,140 140,184', 'M54,150 Q68,162 82,156', 'M146,150 Q132,162 118,156', 'M54,170 Q68,180 82,174', 'M146,170 Q132,180 118,174', 'M100,90 Q96,100 92,118', 'M100,90 Q104,100 108,118', 'M70,34 Q74,46 72,58', 'M130,34 Q126,46 128,58'],
      print: { x: 56, y: 40, w: 30, h: 36 }
    },
    shorts: {
      tex: 'mesh',
      body: 'M50,30 L150,30 L158,80 L166,150 L112,156 L100,118 L88,156 L34,150 L42,80 Z',
      trims: ['M50,30 L150,30 L151,46 L49,46 Z', 'M42,80 L36,150 L44,151 L49,82 Z', 'M158,80 L164,150 L156,151 L151,82 Z'],
      ribs: [[51, 30, 149, 46, 3]],
      lines: ['M36,144 L88,150', 'M112,150 L164,144'],
      front: ['M96,44 Q94,60 92,72|cord', 'M104,44 Q106,60 108,72|cord'],
      folds: ['M64,70 Q72,110 62,148', 'M136,70 Q128,110 138,148', 'M100,118 Q94,126 90,142', 'M100,118 Q106,126 110,142', 'M70,48 Q76,58 74,70', 'M130,48 Q124,58 126,70'],
      print: { x: 56, y: 60, w: 30, h: 34 }
    },
    hat: {
      tex: 'twill',
      body: 'M38,120 Q38,40 100,36 Q162,40 162,120 Q100,112 38,120 Z',
      trims: ['M40,118 Q100,108 160,118 Q176,128 168,140 Q100,160 32,140 Q24,128 40,118 Z'],
      lines: ['M100,37 L100,114', 'M100,37 Q70,60 64,116', 'M100,37 Q130,60 136,116', 'M42,124 Q100,114 158,124', 'M38,131 Q100,122 162,131', 'M36,138 Q100,136 164,138'],
      buttons: [[100, 37, 4.5], [74, 66, 1.8], [126, 66, 1.8]],
      folds: ['M50,96 Q58,72 80,56', 'M150,96 Q142,72 120,56', 'M60,130 Q100,140 140,130'],
      print: { x: 72, y: 66, w: 56, h: 38 }
    },
    bag: {
      back: 'M76,72 Q78,22 100,22 Q122,22 124,72',
      tex: 'canvas',
      body: 'M44,70 Q100,73 156,70 L162,204 Q100,207 38,204 Z',
      trims: ['M44,70 L156,70 L156.5,82 L43.5,82 Z'],
      handles: ['M68,74 Q68,12 100,12 Q132,12 132,74'],
      lines: ['M44,79 L156,79', 'M40,198 L160,198', 'M64,72 L72,72 L72,92 L64,92 Z', 'M128,72 L136,72 L136,92 L128,92 Z', 'M64,72 L72,92 M72,72 L64,92', 'M128,72 L136,92 M136,72 L128,92'],
      folds: ['M60,100 Q66,150 56,200', 'M142,100 Q134,150 146,200', 'M100,180 Q96,192 100,204', 'M44,86 Q60,90 72,100', 'M156,86 Q140,90 128,100'],
      print: { x: 62, y: 100, w: 76, h: 76 }
    },
    socks: {
      tex: 'knit',
      body: 'M74,10 L126,10 L126,128 Q126,150 146,160 L176,174 Q194,184 186,200 Q176,214 154,206 L96,186 Q74,178 74,150 Z',
      trims: ['M74,10 L126,10 L126,34 L74,34 Z', 'M126,124 Q126,150 146,160 L140,172 Q112,162 110,128 Z|heel', 'M176,174 Q194,184 186,200 Q176,214 154,206 L162,188 Z|toe'],
      ribs: [[75, 10, 125, 34, 3]],
      stripes: ['M74,42 L126,42 L126,48 L74,48 Z', 'M74,54 L126,54 L126,60 L74,60 Z'],
      lines: [],
      folds: ['M86,60 Q90,110 84,150', 'M120,70 Q116,96 120,122', 'M100,168 Q116,180 138,184'],
      print: { x: 80, y: 72, w: 40, h: 44 }
    },
    dress: {
      tex: 'satin',
      body: 'M80,14 L88,14 Q100,26 112,14 L120,14 Q124,34 132,46 Q124,66 126,84 Q150,140 168,204 Q150,212 134,206 Q118,214 100,208 Q82,214 66,206 Q50,212 32,204 Q50,140 74,84 Q76,66 68,46 Q76,34 80,14 Z',
      inside: 'M88,14 Q100,26 112,14 Q100,20 88,14 Z',
      lines: ['M74,84 Q100,90 126,84', 'M88,50 L92,82', 'M112,50 L108,82'],
      folds: ['M90,90 Q80,150 60,204', 'M110,90 Q120,150 140,204', 'M100,92 Q102,150 100,210', 'M80,92 Q64,150 44,204', 'M120,92 Q136,150 156,204'],
      print: { x: 80, y: 46, w: 40, h: 34 }
    },
    blazer: {
      tex: 'twill',
      body: 'M72,18 L100,24 L128,18 L156,30 Q170,36 176,62 L188,176 L168,180 L154,98 L156,196 L44,196 L46,98 L32,180 L12,176 L24,62 Q30,36 44,30 Z',
      shirt: 'M82,20 L100,110 L118,20 Q100,30 82,20 Z',
      trims: ['M82,20 L100,110 L88,74 L68,58 L78,46 L74,22 Z', 'M118,20 L100,110 L112,74 L132,58 L122,46 L126,22 Z'],
      lines: ['M154,36 Q150,66 154,98', 'M46,36 Q50,66 46,98', 'M100,110 L100,186 Q100,196 92,196', 'M16,166 L30,170', 'M184,166 L170,170'],
      front: ['M56,150 L86,150 L86,157 L56,157 Z|pocket', 'M114,150 L144,150 L144,157 L114,157 Z|pocket', 'M120,88 L142,84 L142,89 L120,93 Z|pocket'],
      buttons: [[100, 128, 2.8], [100, 152, 2.8], [24, 160, 1.4], [176, 160, 1.4]],
      folds: ['M66,110 Q72,150 62,192', 'M136,110 Q128,150 140,192', 'M26,90 Q30,130 22,170', 'M174,90 Q170,130 178,170', 'M154,100 Q142,108 136,122', 'M46,100 Q58,108 64,122', 'M100,130 Q88,140 82,160', 'M36,48 Q32,62 34,78', 'M164,48 Q168,62 166,78'],
      print: { x: 118, y: 92, w: 26, h: 20 }
    },
    skirt: {
      tex: 'twill',
      body: 'M66,20 L134,20 L136,36 Q156,120 172,204 Q156,212 140,206 Q120,213 100,208 Q80,213 60,206 Q44,212 28,204 Q44,120 64,36 Z',
      trims: ['M66,20 L134,20 L135,34 L65,34 Z'],
      lines: ['M134,36 L138,70|zip'],
      folds: ['M82,36 Q72,120 58,206', 'M100,36 Q102,120 100,210', 'M118,36 Q128,120 142,206', 'M72,36 Q56,120 40,204', 'M128,36 Q144,120 160,204'],
      print: { x: 76, y: 50, w: 48, h: 40 }
    }
  };
  var ALIAS = { tee: 'tshirt', sock: 'socks', cap: 'hat' };

  /* Fabric surface textures (tiled patterns, drawn over the colour) */
  function texture(kind, n, dark) {
    var ink = dark ? '#fff' : '#000', a = dark ? 0.10 : 0.07;
    switch (kind) {
      case 'knit':   // fine jersey knit: vertical wales
        return '<pattern id="' + n + 't" width="1.7" height="2.4" patternUnits="userSpaceOnUse"><path d="M0,0 L.85,1.2 L1.7,0 M0,1.2 L.85,2.4 L1.7,1.2" fill="none" stroke="' + ink + '" stroke-opacity="' + a + '" stroke-width=".35"/></pattern>';
      case 'mesh':   // athletic mesh: open holes
        return '<pattern id="' + n + 't" width="3.4" height="3.4" patternUnits="userSpaceOnUse"><circle cx="1.7" cy="1.7" r=".75" fill="' + (dark ? '#000' : '#000') + '" fill-opacity="' + (dark ? .38 : .16) + '"/><circle cx="1.5" cy="1.5" r=".75" fill="none" stroke="' + '#fff' + '" stroke-opacity="' + (dark ? .10 : .25) + '" stroke-width=".3"/></pattern>';
      case 'twill':  // diagonal twill weave
        return '<pattern id="' + n + 't" width="2.2" height="2.2" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)"><line x1="0" y1="0" x2="0" y2="2.2" stroke="' + ink + '" stroke-opacity="' + (a + .03) + '" stroke-width=".7"/></pattern>';
      case 'canvas': // plain weave
        return '<pattern id="' + n + 't" width="2" height="2" patternUnits="userSpaceOnUse"><path d="M0,.5 H2 M.5,0 V2" stroke="' + ink + '" stroke-opacity="' + (a + .04) + '" stroke-width=".55"/></pattern>';
      case 'satin':  // smooth with fine sheen lines
        return '<pattern id="' + n + 't" width="200" height="1.4" patternUnits="userSpaceOnUse"><line x1="0" y1=".7" x2="200" y2=".7" stroke="#fff" stroke-opacity=".025" stroke-width=".4"/></pattern>';
      default:       // brushed fleece / heather: handled by noise only
        return '';
    }
  }

  function inner(id, o) {
    o = o || {};
    var g = G[ALIAS[id] || id] || G.tshirt;
    var color = o.color || '#E7E5E0';
    var view = o.view || 'front';
    var L = lum(color);
    var dark = L < 0.45;
    var outline = dark ? shade(color, -0.45) : shade(color, -0.30);
    var trim = shade(color, dark ? 0.06 : -0.06);
    var stitch = dark ? 'rgba(255,255,255,0.30)' : 'rgba(0,0,0,0.24)';
    var hiOp = dark ? 0.10 + L * 0.2 : 0.22;          // fold highlight strength
    var shOp = dark ? 0.55 : 0.20 + (1 - L) * 0.25;    // fold shadow strength
    var tex = g.tex || 'knit';
    var n = 'pm' + (++uid);
    var trimPaths = (g.trims || []).map(function (t) { return t.split('|')[0]; });
    var s = [];

    s.push('<defs>',
      '<clipPath id="' + n + 'c"><path d="' + g.body + '"/>' + trimPaths.map(function (t) { return '<path d="' + t + '"/>'; }).join('') + '</clipPath>',
      // broad side-to-side roll-off (the fabric curving away at the edges)
      '<linearGradient id="' + n + 'h" x1="0" x2="1" y1="0" y2="0">',
      '<stop offset="0" stop-color="#000" stop-opacity=".20"/><stop offset=".22" stop-color="#000" stop-opacity="0"/>',
      '<stop offset=".78" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".26"/></linearGradient>',
      // key light from the upper left
      '<radialGradient id="' + n + 'k" cx=".36" cy=".22" r=".75"><stop offset="0" stop-color="#fff" stop-opacity="' + (dark ? .13 : .22) + '"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="' + (dark ? .22 : .10) + '"/></radialGradient>',
      '<radialGradient id="' + n + 'i" cx=".5" cy=".15" r=".9"><stop offset="0" stop-color="#000" stop-opacity=".55"/><stop offset="1" stop-color="#000" stop-opacity=".05"/></radialGradient>',
      '<filter id="' + n + 'b" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3.4"/></filter>',
      '<filter id="' + n + 'b2" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.6"/></filter>',
      '<filter id="' + n + 'b3" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="5"/></filter>',
      '<filter id="' + n + 'b4" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation=".7"/></filter>',
      // heather / surface noise, dark and light flecks
      '<filter id="' + n + 'n" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="' + (tex === 'fleece' ? '1.4' : '1.5') + '" numOctaves="2" seed="' + (uid % 9) + '"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.6 1.05"/></filter>',
      '<filter id="' + n + 'w" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="' + (tex === 'fleece' ? '1.1' : '1.2') + '" numOctaves="2" seed="' + (uid % 7 + 11) + '"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 -1.6 1.0"/></filter>',
      // printed ink: follows the weave a little and wears at the edges
      '<filter id="' + n + 'p" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="1" seed="4" result="t"/><feDisplacementMap in="SourceGraphic" in2="t" scale="1.6" xChannelSelector="R" yChannelSelector="G" result="d"/><feTurbulence type="fractalNoise" baseFrequency="2.4" numOctaves="1" seed="8" result="t2"/><feColorMatrix in="t2" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -1.1 0 0 0 1.65" result="m"/><feComposite in="d" in2="m" operator="in"/></filter>',
      // two-layer shadow: tight contact shadow + soft ambient one
      '<filter id="' + n + 's" x="-25%" y="-25%" width="150%" height="150%"><feGaussianBlur in="SourceAlpha" stdDeviation="1.1" result="a"/><feOffset in="a" dy="1" result="a1"/><feComponentTransfer in="a1" result="a2"><feFuncA type="linear" slope=".28"/></feComponentTransfer>',
      '<feGaussianBlur in="SourceAlpha" stdDeviation="6" result="b"/><feOffset in="b" dx="2" dy="6" result="b1"/><feComponentTransfer in="b1" result="b2"><feFuncA type="linear" slope=".16"/></feComponentTransfer>',
      '<feMerge><feMergeNode in="b2"/><feMergeNode in="a2"/><feMergeNode in="SourceGraphic"/></feMerge></filter>',
      texture(tex, n, dark),
      '</defs>');

    // parts behind the body (hood back, rear handle)
    if (g.back) {
      if (/Z$/.test(g.back)) s.push('<path d="' + g.back + '" fill="' + shade(color, -0.22) + '" stroke="' + outline + '" stroke-width=".9" filter="url(#' + n + 's)"/>');
      else s.push('<path d="' + g.back + '" fill="none" stroke="' + shade(color, -0.3) + '" stroke-width="6.5" stroke-linecap="round" filter="url(#' + n + 's)"/>');
    }

    // silhouette + trims, casting one shadow
    s.push('<g filter="url(#' + n + 's)"><path d="' + g.body + '" fill="' + color + '"/>');
    (g.trims || []).forEach(function (t) {
      var p = t.split('|');
      var f = p[1] === 'heel' || p[1] === 'toe' ? shade(color, dark ? 0.22 : -0.2) : trim;
      s.push('<path d="' + p[0] + '" fill="' + f + '"/>');
    });
    s.push('</g>');
    if (g.shirt) s.push('<path d="' + g.shirt + '" fill="#F4F2EE"/><path d="' + g.shirt + '" fill="url(#' + n + 'h)"/>');
    if (g.inside) {
      s.push('<path d="' + g.inside + '" fill="' + shade(color, -0.18) + '"/><path d="' + g.inside + '" fill="url(#' + n + 'i)"/>');
      if (g.label) s.push('<rect x="' + g.label[0] + '" y="' + g.label[1] + '" width="' + g.label[2] + '" height="' + g.label[3] + '" fill="#F4F2EE" opacity=".9"/><rect x="' + (g.label[0] + 1.2) + '" y="' + (g.label[1] + g.label[3] * 0.35) + '" width="' + (g.label[2] - 2.4) + '" height=".8" fill="#111" opacity=".6"/>');
    }
    (g.stripes || []).forEach(function (t) { s.push('<path d="' + t + '" fill="' + (dark ? '#F4F2EE' : '#111') + '" fill-opacity=".88"/>'); });

    // print sits in the fabric, so it goes under all the shading
    var pa = view === 'back' && g.backPrint ? g.backPrint : g.print;
    if (o.print && o.print.text && pa) {
      var ink = o.print.ink || (dark ? '#F1EEE8' : '#141414');
      var fs = o.print.size || Math.min(pa.h * 0.52, pa.w / Math.max(2.2, o.print.text.length * 0.56));
      var cx = pa.x + pa.w / 2, cy = pa.y + pa.h / 2;
      s.push('<g opacity=".94" font-family="Space Grotesk, DM Sans, sans-serif" text-anchor="middle" fill="' + ink + '">',
        '<text filter="url(#' + n + 'p)" x="' + cx + '" y="' + (cy + fs * 0.34 - (o.print.sub ? fs * 0.18 : 0)) + '" font-size="' + fs.toFixed(1) + '" font-weight="600" letter-spacing="-.03em">' + esc(o.print.text) + '</text>',
        o.print.sub ? '<text x="' + cx + '" y="' + (cy + fs * 0.34 + fs * 0.62) + '" font-family="DM Mono, monospace" font-size="' + (fs * 0.24).toFixed(1) + '" letter-spacing=".18em" fill-opacity=".85">' + esc(o.print.sub) + '</text>' : '',
        '</g>');
    }
    if (o.after) s.push(o.after);   // caller artwork, also under the shading

    // volume: texture, light, folds, edge occlusion — clipped to the garment
    s.push('<g clip-path="url(#' + n + 'c)">');
    if (g.tex !== 'fleece') s.push('<rect width="200" height="220" fill="url(#' + n + 't)"/>');
    s.push('<rect width="200" height="220" fill="url(#' + n + 'h)"/>',
      '<rect width="200" height="220" fill="url(#' + n + 'k)"/>');
    // folds: a soft shadow valley with a lit ridge beside it
    (g.folds || []).forEach(function (f) {
      s.push('<path d="' + f + '" fill="none" stroke="#000" stroke-opacity="' + shOp.toFixed(2) + '" stroke-width="7" stroke-linecap="round" filter="url(#' + n + 'b)"/>',
        '<path d="' + f + '" fill="none" stroke="#000" stroke-opacity="' + (shOp * 0.5).toFixed(2) + '" stroke-width="1.6" stroke-linecap="round" filter="url(#' + n + 'b4)"/>',
        '<path d="' + f + '" transform="translate(4.5 -1)" fill="none" stroke="#fff" stroke-opacity="' + hiOp.toFixed(2) + '" stroke-width="3.5" stroke-linecap="round" filter="url(#' + n + 'b2)"/>');
    });
    (g.creases || []).forEach(function (f) {
      s.push('<path d="' + f + '" fill="none" stroke="#000" stroke-opacity=".18" stroke-width="1.4" filter="url(#' + n + 'b4)"/>',
        '<path d="' + f + '" transform="translate(1.2 0)" fill="none" stroke="#fff" stroke-opacity="' + (dark ? .14 : .35) + '" stroke-width=".8"/>');
    });
    // ambient occlusion along the edges and where trims meet the body
    s.push('<path d="' + g.body + '" fill="none" stroke="#000" stroke-opacity="' + (dark ? .45 : .22) + '" stroke-width="9" filter="url(#' + n + 'b3)"/>');
    trimPaths.forEach(function (t) { s.push('<path d="' + t + '" fill="none" stroke="#000" stroke-opacity=".16" stroke-width="2.4" filter="url(#' + n + 'b2)"/>'); });
    // heather flecks
    var nk = tex === 'fleece' ? 0.75 : 0.55;
    s.push('<rect width="200" height="220" filter="url(#' + n + 'n)" opacity="' + ((dark ? 0.35 : 0.16) * nk).toFixed(2) + '"/>',
      '<rect width="200" height="220" filter="url(#' + n + 'w)" opacity="' + ((dark ? 0.10 : 0.28) * nk).toFixed(2) + '"/>');
    if (tex === 'satin' || tex === 'nylon') s.push(sheen(g, n));
    s.push('</g>');

    // crisp outline, lightly
    s.push('<path d="' + g.body + '" fill="none" stroke="' + outline + '" stroke-opacity=".55" stroke-width=".8" stroke-linejoin="round"/>');
    trimPaths.forEach(function (t) { s.push('<path d="' + t + '" fill="none" stroke="' + outline + '" stroke-opacity=".5" stroke-width=".7"/>'); });

    // ribbing
    (g.ribs || []).forEach(function (r) {
      for (var x = r[0] + r[4] / 2; x < r[2]; x += r[4]) {
        s.push('<line x1="' + x.toFixed(1) + '" y1="' + (r[1] + 0.8) + '" x2="' + x.toFixed(1) + '" y2="' + (r[3] - 0.8) + '" stroke="#000" stroke-opacity="' + (dark ? .35 : .14) + '" stroke-width=".9"/>',
          '<line x1="' + (x + 0.9).toFixed(1) + '" y1="' + (r[1] + 0.8) + '" x2="' + (x + 0.9).toFixed(1) + '" y2="' + (r[3] - 0.8) + '" stroke="#fff" stroke-opacity="' + (dark ? .08 : .25) + '" stroke-width=".6"/>');
      }
    });

    // seams: a puckered ridge plus the stitch line
    function seam(d) {
      return '<path d="' + d + '" fill="none" stroke="#000" stroke-opacity="' + (dark ? .4 : .14) + '" stroke-width="1.8" filter="url(#' + n + 'b4)"/>' +
        '<path d="' + d + '" fill="none" stroke="' + stitch + '" stroke-width=".6" stroke-dasharray="1.8 1.3"/>';
    }
    (g.lines || []).forEach(function (l) {
      var p = l.split('|');
      if (p[1] === 'zip') s.push('<path d="' + p[0] + '" stroke="' + (o.zip || '#A8A6A0') + '" stroke-width="1.8"/><path d="' + p[0] + '" stroke="#000" stroke-opacity=".35" stroke-width="1.8" stroke-dasharray=".6 1"/>');
      else s.push(seam(p[0]));
    });

    // front-only details
    if (view === 'front') (g.front || []).forEach(function (l) {
      var p = l.split('|');
      if (p[1] === 'pocket') s.push('<path d="' + p[0] + '" fill="' + trim + '" stroke="' + outline + '" stroke-opacity=".6" stroke-width=".7" filter="url(#' + n + 's)"/><path d="' + p[0] + '" fill="url(#' + n + 'k)"/>' + (g.tex !== 'fleece' ? '<path d="' + p[0] + '" fill="url(#' + n + 't)"/>' : '') + seam(p[0]));
      else if (p[1] === 'cord') s.push('<path d="' + p[0] + '" fill="none" stroke="#000" stroke-opacity=".3" stroke-width="3" stroke-linecap="round" transform="translate(1 1.2)" filter="url(#' + n + 'b4)"/><path d="' + p[0] + '" fill="none" stroke="' + (dark ? '#E7E5E0' : '#F7F5F1') + '" stroke-width="2.2" stroke-linecap="round"/><path d="' + p[0] + '" fill="none" stroke="#000" stroke-opacity=".18" stroke-width=".6" stroke-dasharray="1 1.2" transform="translate(.5 0)"/>' + tip(p[0]));
      else if (p[1] === 'zip') {
        var zc = o.zip || '#A8A6A0';
        s.push('<path d="' + p[0] + '" stroke="#000" stroke-opacity=".35" stroke-width="5" filter="url(#' + n + 'b4)"/><path d="' + p[0] + '" stroke="' + shade(color, -0.25) + '" stroke-width="4"/><path d="' + p[0] + '" stroke="' + zc + '" stroke-width="2.2" stroke-dasharray="1 .8"/><path d="' + p[0] + '" stroke="#000" stroke-opacity=".3" stroke-width=".4"/>',
          '<rect x="97" y="26" width="6" height="8" rx="1.2" fill="' + zc + '" stroke="#000" stroke-opacity=".45" stroke-width=".5"/><rect x="98.4" y="33" width="3.2" height="9" rx="1.4" fill="' + shade(zc, -0.15) + '" stroke="#000" stroke-opacity=".45" stroke-width=".5"/>');
      }
      else if (p[1] === 'loop') s.push('<path d="' + p[0] + '" stroke="#000" stroke-opacity=".3" stroke-width="4" filter="url(#' + n + 'b4)"/><path d="' + p[0] + '" stroke="' + trim + '" stroke-width="3"/><path d="' + p[0] + '" stroke="#fff" stroke-opacity=".15" stroke-width="1" transform="translate(-.6 0)"/>');
      else s.push(seam(p[0]));
    });
    (g.handles || []).forEach(function (h) {
      s.push('<path d="' + h + '" fill="none" stroke="#000" stroke-opacity=".3" stroke-width="9" stroke-linecap="round" filter="url(#' + n + 'b2)" transform="translate(1 2)"/><path d="' + h + '" fill="none" stroke="' + outline + '" stroke-width="8.4" stroke-linecap="round"/><path d="' + h + '" fill="none" stroke="' + trim + '" stroke-width="7" stroke-linecap="round"/><path d="' + h + '" fill="none" stroke="#fff" stroke-opacity="' + (dark ? .08 : .3) + '" stroke-width="2" transform="translate(-1.5 -1)"/><path d="' + h + '" fill="none" stroke="' + stitch + '" stroke-width=".55" stroke-dasharray="1.8 1.3"/>');
    });
    (g.buttons || []).forEach(function (b) {
      var bc = shade(color, dark ? 0.2 : -0.4);
      s.push('<circle cx="' + (b[0] + .5) + '" cy="' + (b[1] + .8) + '" r="' + b[2] + '" fill="#000" opacity=".3" filter="url(#' + n + 'b4)"/>',
        '<circle cx="' + b[0] + '" cy="' + b[1] + '" r="' + b[2] + '" fill="' + bc + '" stroke="#000" stroke-opacity=".35" stroke-width=".5"/>',
        '<circle cx="' + (b[0] - b[2] * .3) + '" cy="' + (b[1] - b[2] * .3) + '" r="' + (b[2] * .45) + '" fill="#fff" opacity=".22"/>');
      if (b[2] > 2) s.push('<circle cx="' + (b[0] - .7) + '" cy="' + b[1] + '" r=".35" fill="#000" opacity=".5"/><circle cx="' + (b[0] + .7) + '" cy="' + b[1] + '" r=".35" fill="#000" opacity=".5"/>');
    });
    return s.join('');
  }

  // metal aglet at the end of a drawcord
  function tip(d) {
    var m = d.match(/(-?[\d.]+),(-?[\d.]+)\s*$/);
    if (!m) return '';
    return '<rect x="' + (+m[1] - 1.4) + '" y="' + (+m[2] - 1) + '" width="2.8" height="5" rx="1" fill="#9A9892" stroke="#000" stroke-opacity=".4" stroke-width=".4"/>';
  }
  // long specular streaks for satin / nylon
  function sheen(g, n) {
    return (g.folds || []).map(function (f) {
      return '<path d="' + f + '" transform="translate(7 0)" fill="none" stroke="#fff" stroke-opacity=".16" stroke-width="2" filter="url(#' + n + 'b2)"/>';
    }).join('');
  }

  function svg(id, o) {
    o = o || {};
    return '<svg viewBox="0 0 200 220" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="' + esc(o.label || id + ' mockup') + '" style="width:100%;height:100%;display:block;overflow:visible">' + inner(id, o) + '</svg>';
  }

  /* Curated colourways used for the catalogue and homepage */
  var LOOKS = {
    tshirt:     { color: '#141414', print: { text: 'PLUS', sub: 'PEOPLE LIKE US' } },
    jersey:     { color: '#2F4A7A', print: { text: '23', sub: 'HOLLYWOOD' } },
    hoodie:     { color: '#B9B5AC', print: { text: 'LIKE US', sub: 'EST. 2026' } },
    jacket:     { color: '#3E4A35', print: { text: 'P', size: 18 } },
    pants:      { color: '#2B2A28' },
    sweatpants: { color: '#9A9791', print: { text: 'P', size: 16 } },
    shorts:     { color: '#111111', print: { text: 'P', size: 18 } },
    hat:        { color: '#E9E3D6', print: { text: 'PLUS', size: 18 } },
    bag:        { color: '#D8CCB4', print: { text: 'MADE', sub: 'BY PEOPLE LIKE US' } },
    socks:      { color: '#F4F2EE' },
    dress:      { color: '#7A2230' },
    blazer:     { color: '#B08A5B' },
    skirt:      { color: '#1E1E1E' }
  };

  window.PLUSMockup = { svg: svg, inner: inner, looks: LOOKS, shade: shade, ids: Object.keys(G) };
})();
