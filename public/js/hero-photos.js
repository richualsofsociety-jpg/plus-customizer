/* Homepage hero: crossfading slides of real P.L.U.S. work. Pauses off-screen, on hidden tabs and for reduced motion. */
(function () {
  'use strict';
  function init() {
    var root = document.getElementById('hx-ph'); if (!root) return;
    var slides = [].slice.call(root.querySelectorAll('.hx-ph-slide'));
    var cap = document.getElementById('hx-ph-cap'), btn = document.getElementById('hx-ph-btn');
    var i = 0, timer = 0, user = false, seen = true;
    var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    function go(n) {
      slides[i].classList.remove('on'); i = (n + slides.length) % slides.length; slides[i].classList.add('on');
      slides[i].querySelectorAll('img').forEach(function (im) { im.loading = 'eager'; });
      if (cap) cap.textContent = slides[i].getAttribute('data-cap');
    }
    function playing() { return !!timer; }
    function play() { if (timer || user || reduce || !seen || document.hidden) return; timer = setInterval(function () { go(i + 1); }, 4200); sync(); }
    function stop() { clearInterval(timer); timer = 0; sync(); }
    function sync() { if (!btn) return; btn.textContent = playing() ? '\u275A\u275A' : '\u25B6'; btn.setAttribute('aria-label', playing() ? 'Pause slideshow' : 'Play slideshow'); }
    if (btn) btn.addEventListener('click', function () { if (playing()) { user = true; stop(); } else { user = false; go(i + 1); play(); } });
    if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { seen = e[0].isIntersecting; seen ? play() : stop(); }, { threshold: .2 }).observe(root);
    document.addEventListener('visibilitychange', function () { document.hidden ? stop() : play(); });
    // preload the next slide after the page settles
    setTimeout(function () { slides.forEach(function (s) { s.querySelectorAll('img').forEach(function (im) { im.loading = 'eager'; }); }); }, 2500);
    play(); sync();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
