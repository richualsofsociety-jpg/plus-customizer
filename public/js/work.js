/* "What we make" lookbook: filters + photo viewer */
(function () {
  'use strict';
  function init() {
    var sec = document.getElementById('what-we-make');
    if (!sec) return;
    var cards = Array.prototype.slice.call(sec.querySelectorAll('figure.wk-card'));
    var lb = document.getElementById('wk-lb');
    var lbImg = lb.querySelector('img'), lbCap = lb.querySelector('figcaption');
    var idx = 0, lastFocus = null;

    sec.querySelectorAll('.wk-f').forEach(function (b) {
      b.addEventListener('click', function () {
        var f = b.getAttribute('data-f');
        sec.querySelectorAll('.wk-f').forEach(function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
        cards.forEach(function (c) { c.classList.toggle('hide', f !== 'all' && c.getAttribute('data-cat').split(' ').indexOf(f) < 0); });
      });
    });

    function visible() { return cards.filter(function (c) { return !c.classList.contains('hide'); }); }
    function show(i) {
      var v = visible(); if (!v.length) return;
      idx = (i + v.length) % v.length;
      var c = v[idx], img = c.querySelector('img'), cap = c.querySelector('figcaption');
      lbImg.src = img.currentSrc || img.src; lbImg.alt = img.alt;
      lbCap.innerHTML = '<b>' + cap.querySelector('b').textContent + '</b>' + cap.querySelector('span').textContent;
    }
    function open(c) {
      lastFocus = document.activeElement;
      show(visible().indexOf(c));
      lb.hidden = false; document.body.style.overflow = 'hidden';
      lb.querySelector('.wk-lb-x').focus();
    }
    function close() { lb.hidden = true; document.body.style.overflow = ''; if (lastFocus) lastFocus.focus(); }

    cards.forEach(function (c) {
      c.tabIndex = 0; c.setAttribute('role', 'button');
      c.setAttribute('aria-label', 'View photo: ' + c.querySelector('b').textContent);
      c.addEventListener('click', function () { open(c); });
      c.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(c); } });
    });
    lb.querySelector('.wk-lb-x').addEventListener('click', close);
    lb.querySelector('.prev').addEventListener('click', function () { show(idx - 1); });
    lb.querySelector('.next').addEventListener('click', function () { show(idx + 1); });
    lb.addEventListener('click', function (e) { if (e.target === lb) close(); });
    document.addEventListener('keydown', function (e) {
      if (lb.hidden) return;
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowLeft') show(idx - 1);
      else if (e.key === 'ArrowRight') show(idx + 1);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

/* Homepage "Join" buttons: open sign-up with the role already picked (or go to the right page if signed in). */
window.plusJoinAs = function (role) {
  if (typeof currentUser !== 'undefined' && currentUser) { showPage(role === 'producer' ? 'apply' : 'profile'); return; }
  try {
    if (typeof openModal === 'function') openModal();
    isSignup = true;                       // global from the main page script
    if (typeof setModalMode === 'function') setModalMode();
    if (typeof modalPickRole === 'function') modalPickRole(role);
  } catch (e) { if (typeof openModal === 'function') openModal(); }
};
