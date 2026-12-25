#!/usr/bin/env python3
"""Rebuild public/index.html from site/original.html (the site as the
owner pasted it) by applying the repairs below. Re-run after replacing
site-original.html with a newer export:  python3 tools/build_site.py"""
import pathlib, re, sys

root = pathlib.Path(__file__).resolve().parent.parent
src = (root / 'site/original.html').read_text()
s = src

def rep(old, new, count=1):
    global s
    n = s.count(old)
    if n != count:
        sys.exit(f'expected {count} match(es), found {n}: {old[:80]!r}')
    s = s.replace(old, new)

# 1. Pinned local copies instead of unpinned CDN builds (the CDN "@2" tag can
#    change under you; jsdelivr outages took the whole site down with it).
rep('<script src="https://cdn.jsdelivr.net/npm/@emailjs/browser@3/dist/email.min.js"></script>',
    '<script src="/vendor/emailjs.min.js"></script>')
rep('<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js"></script>',
    '<script src="/vendor/supabase.js"></script>')
# Meta Pixel: respect the browser's Global Privacy Control opt-out (and a site opt-out flag)
rep("<script>\n!function(f,b,e,v,n,t,s){if(f.fbq)return;",
    "<script>\nif(!(navigator.globalPrivacyControl||localStorage.getItem('plus_no_tracking')))\n!function(f,b,e,v,n,t,s){if(f.fbq)return;")
rep("fbq('init', '620249220836024');\nfbq('track', 'PageView');",
    "if(window.fbq){fbq('init', '620249220836024');\nfbq('track', 'PageView');}")
rep('</head>', '<link rel="stylesheet" href="/css/site-fixes.css">\n<link rel="stylesheet" href="/css/requests.css">\n<link rel="stylesheet" href="/css/tokens.css">\n<link rel="stylesheet" href="/css/trust.css">\n<link rel="stylesheet" href="/css/hero-reel.css">\n<link rel="stylesheet" href="/css/work.css">\n<link rel="stylesheet" href="/css/po.css">\n<link rel="stylesheet" href="/css/assets.css">\n</head>')

# 2. Hidden duplicates of the profile-page sign-in/sign-up inputs. They came
#    first in the page, so getElementById() returned these empty fields and the
#    profile sign-in always said "please enter your email".
s, n = re.subn(r'\n\s*<!-- Hidden fields for handleSignUp compatibility -->(\n\s*<input id="(su|si)-[a-z]+"\s+type="hidden">)+', '', s)
assert n == 1, 'hidden auth inputs not found'

# 3. Design Studio: the "customizer" sub-screen called ~25 functions that do not
#    exist (ncInit, ncSetMode, saveDesignNC, ...) and its closing tag was eaten,
#    which also broke the success screen. Replace it with the working
#    customizer (studio.html) embedded in an iframe.
a = s.index('  <!-- Customizer sub-screen -->')
b = s.index('id="studio-success" style="display:none;">')
s = s[:a] + '''  <!-- Customizer sub-screen: the working customizer lives in /studio.html -->
  <div id="studio-customizer" style="display:none;padding-top:64px;">
    <div class="studio-embed-bar">
      <button onclick="showStudioScreen('grid')">&#8592; Products</button>
      <span class="studio-embed-title">DESIGN STUDIO <span id="studio-embed-product"></span></span>
      <button class="gold" onclick="postJobFromStudio()">POST TO PRODUCERS FOR BIDS &#8594;</button>
    </div>
    <iframe id="studio-frame" title="Design Studio" src="about:blank"></iframe>
  </div>

  <div ''' + s[b:]

# 4. Two job forms shared the ids pj-garment / pj-qty / pj-method / pj-timeline.
#    The dashboard copy came first, so the real "Start your project" modal sent
#    the dashboard's values. Give the dashboard copy its own ids.
a = s.index('<div id="post-job-form"')
b = s.index('id="creator-jobs-list"')
s = s[:a] + s[a:b].replace('id="pj-', 'id="pjd-') + s[b:]
a = s.index('function submitJob(){')
b = s.index('function renderCreatorJobsList(){')
s = s[:a] + s[a:b].replace("getElementById('pj-", "getElementById('pjd-") + s[b:]

# 5. The ADMIN pill was shown to every visitor. Hide it until the signed-in
#    user's role (read from the database) is admin — see site-fixes.js.
rep('<button onclick="showPage(\'admin\')" style="padding:5px 12px;',
    '<button id="nav-admin-btn" onclick="showPage(\'admin\')" style="display:none;padding:5px 12px;')

# 6. Nothing in the top bar, mobile menu or homepage led to the Design Studio.
rep('''    <button class="nav-link" onclick="showPage('jobs')">Find Work</button>''',
    '''    <button class="nav-link" onclick="showPage('studio')">Design Studio</button>
    <button class="nav-link" onclick="showPage('jobs')">Find Work</button>''')
rep('''  <button class="nav-link" onclick="showPage('jobs');closeMobileMenu()" style="padding:.875rem 0;border-bottom:1px solid var(--border);width:100%;text-align:left;font-size:14px;">Find Work</button>''',
    '''  <button class="nav-link" onclick="showPage('studio');closeMobileMenu()" style="padding:.875rem 0;border-bottom:1px solid var(--border);width:100%;text-align:left;font-size:14px;">Design Studio</button>
  <button class="nav-link" onclick="showPage('jobs');closeMobileMenu()" style="padding:.875rem 0;border-bottom:1px solid var(--border);width:100%;text-align:left;font-size:14px;">Find Work</button>''')
rep('''      <button onclick="showPage('producers')" style="padding:16px 36px;''',
    '''      <button onclick="showPage('studio')" style="padding:16px 36px;background:none;border:1px solid var(--gold-bd);border-radius:2px;color:var(--gold);font-family:var(--fm);font-size:12px;letter-spacing:.14em;cursor:pointer;">DESIGN YOUR PIECE</button>
      <button onclick="showPage('producers')" style="padding:16px 36px;''')

# 7. White by default: the site used to follow the visitor's device (often
#    dark). Light mode is now clean white and is what everyone sees first;
#    the moon/sun toggle still switches to the black theme. A new storage key
#    so earlier visitors who had dark saved also start on white.
rep('''  /* Warm ivory — luxury paper, not stark white */
  --bg:#F7F4EE;--bg2:#FDFCF9;--bg3:#F0ECE4;--bg4:#E8E2D8;
  --card:#FDFCF9;--card2:#F7F4EE;''',
    '''  /* Clean white */
  --bg:#FFFFFF;--bg2:#FFFFFF;--bg3:#F7F6F3;--bg4:#EEECE7;
  --card:#FFFFFF;--card2:#FAF9F6;''')
rep("html.light .nav{background:rgba(247,244,238,0.96);",
    "html.light .nav{background:rgba(255,255,255,0.96);")
rep('''    const saved=localStorage.getItem('plus_theme');
    const prefersDark=window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isDark=saved?saved==='dark':prefersDark;''',
    '''    const isDark=localStorage.getItem('plus_theme_v2')==='dark';''')
rep("  localStorage.setItem('plus_theme',isLight?'light':'dark');",
    "  localStorage.setItem('plus_theme_v2',isLight?'light':'dark');")
rep('<html lang="en">', '<html lang="en" class="light">')

# 8. Homepage repositioned as the marketplace for fashion design AND
#    production. The new hero and sections live in site/home.html.
a = s.index('  <!-- Hero -->')
b = s.index('  <!-- CTA -->')
s = s[:a] + (root / 'site/home.html').read_text() + s[b:]
rep('Join creators and producers already using P.L.U.S.', 'Join the new age of creators. Connect with the people who make it, all from home.')
rep('<meta name="description" content="PeopleLikeUsStudios&#8482; &#8212; Custom clothing production. Hollywood, CA.">',
    '<meta name="description" content="PeopleLikeUsStudios&#8482; &#8212; a community of creators and verified producers. Bring a sketch, a photo or an AI design and get it made for real. Hollywood, CA.">')
rep('<title>P.L.U.S. &#8212; PeopleLikeUsStudios&#8482;</title>',
    '<title>P.L.U.S. &#8212; Fashion design &amp; production marketplace</title>')

# 9. Cyber/manufacturing theme uses Space Grotesk for headlines.
rep('family=DM+Mono:wght@400;500&display=swap', 'family=DM+Mono:wght@400;500&family=Space+Grotesk:wght@400;500;600&display=swap')

# 10. Repairs and hardening that run after the page's own script.
# A stray creator-tab button that reuses the producer tab's id
rep('              <button class="ptab"    id="ptab-portfolio" onclick="showCreatorTab(\'portfolio\')">Portfolio</button>\n', '')
# Brand logo (img/): nav, tab icon, link previews
rep('''<div class="nav-logo" onclick="showPage('home')" style="cursor:pointer;">P.L.U.S.<sup style="font-size:8px;">&#8482;</sup></div>''',
    '''<div class="nav-logo nav-logo-img" onclick="showPage('home')" style="cursor:pointer;" role="link" aria-label="P.L.U.S. People Like Us Studios, home"><img class="nl-mark" src="/img/logo-mark.png" alt="" width="34" height="25"><img class="nl-word" src="/img/logo-plus.png" alt="P.L.U.S." width="92" height="10"></div>''')
rep('''<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' fill='%23000'/><text x='16' y='23' font-family='Arial Black' font-size='20' fill='%23C9A84C' text-anchor='middle'>P</text></svg>">''',
    '''<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="/img/favicon-32.png">
<link rel="apple-touch-icon" href="/img/apple-touch-icon.png">
<meta name="theme-color" content="#F4F2EE">
<meta property="og:type" content="website">
<meta property="og:title" content="P.L.U.S. | People Like Us Studios">
<meta property="og:description" content="Got an idea, even an AI design? Find the people who make it. Verified producers, pattern makers and creatives in one community. Hollywood, CA.">
<meta property="og:image" content="/img/og-image.jpg">
<meta name="twitter:card" content="summary_large_image">''')

# "What we make" lookbook + Dream/Decide/Design banner (site/work-section.html)
_work = (pathlib.Path(__file__).resolve().parent.parent / 'site' / 'work-section.html').read_text()
rep('''  <!-- Two sides: design + production -->''', _work + '''  <!-- Two sides: design + production -->''')

# Hero: a slideshow of real P.L.U.S. work (hero-photos.js); the drawn reel stays on /reel.html only
rep('''    <div class="hx-stats">''', '''    <figure class="hx-reel-wrap hx-ph" id="hx-ph" aria-label="Real pieces made by P.L.U.S.">
      <div class="hx-ph-stage">
        <div class="hx-ph-slide on" data-cap="01 · APPAREL + HARDWARE"><img src="/img/work/g/tee-wasteland.jpg" alt="White graphic tee with a red circle print and metal clip hardware."><img src="/img/work/g/collar-hardware.jpg" alt="Square metal clips along a ribbed collar."><img src="/img/work/g/hem-clip.jpg" alt="Metal clip on a frayed denim hem."></div>
        <div class="hx-ph-slide" data-cap="02 · STAGE + METALWORK"><img src="/img/work/g/stage-coat.jpg" loading="lazy" alt="Floor-length black stage coat with a cape collar."><img src="/img/work/g/clip-hardware.jpg" loading="lazy" alt="Brushed metal clip."><img src="/img/work/g/rings-hardware.jpg" loading="lazy" alt="Silver spike and ball hoop rings."></div>
        <div class="hx-ph-slide" data-cap="03 · RUGS + FLAGS"><img src="/img/work/g/rug-heart-point.jpg" loading="lazy" alt="Red tufted heart rug with a zigzag split."><img src="/img/work/g/rug-heart-snaps.jpg" loading="lazy" alt="Metal snaps holding the rug halves together."><img class="hx-ph-flag" src="/img/work/g/flag-studded-back.jpg" loading="lazy" alt="Black flag studded with silver studs."></div>
      </div>
      <button type="button" class="hx-reel-btn" id="hx-ph-btn" aria-label="Pause slideshow">❚❚</button>
      <figcaption class="hx-reel-cap"><span id="hx-ph-cap">01 · APPAREL + HARDWARE</span><span>MADE IN HOLLYWOOD · REAL PIECES</span></figcaption>
    </figure>
    <div class="hx-stats">''')

# Confirmation screens (trust.js) instead of a small toast after posting a job / sending a bid
rep("showToast('Job posted! Producers can now bid. ✦');",
    "if(window.plusJobPosted){plusJobPosted(job, insertBody);}else{showToast('Job posted! Producers can now bid. ✦');}")
rep("showToast('Bid submitted! The customer will be notified. ✦');",
    "if(window.plusBidSent){plusBidSent(bid);}else{showToast('Bid submitted! The customer will be notified. ✦');}")
rep('</body>', '<script src="/js/mockups.js"></script>\n<script src="/js/site-fixes.js"></script>\n<script src="/js/payments.js"></script>\n<script src="/js/requests.js"></script>\n<script src="/js/tokens.js"></script>\n<script src="/js/trust.js"></script>\n<script src="/js/hero-photos.js"></script>\n<script src="/js/work.js"></script>\n<script src="/js/po.js"></script>\n<script src="/js/assets.js"></script>\n</body>')

# Asset Store: the Marketplace page sells P.L.U.S. design assets (assets.js)
for _old, _new in [
    ('''<button class="nav-link" onclick="showPage('marketplace')">Marketplace</button>''', '''<button class="nav-link" onclick="showPage('marketplace')">Asset Store</button>'''),
    ('''showPage('marketplace');closeMobileMenu()" style="padding:.875rem 0;border-bottom:1px solid var(--border);width:100%;text-align:left;font-size:14px;">Marketplace</button>''',
     '''showPage('marketplace');closeMobileMenu()" style="padding:.875rem 0;border-bottom:1px solid var(--border);width:100%;text-align:left;font-size:14px;">Asset Store</button>'''),
]:
    rep(_old, _new)


(root / 'public/index.html').write_text(s)
print('wrote public/index.html', len(s), 'bytes')

