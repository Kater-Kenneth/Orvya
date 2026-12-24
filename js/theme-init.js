// Classic (non-module) script loaded in <head> BEFORE CSS paints, to avoid a theme flash.
// Theme preference is cosmetic only; it is never used for any security decision.
(function () {
  var t = null;
  try { t = localStorage.getItem('orvya-theme'); } catch (e) {}
  if (t !== 'light' && t !== 'dark') t = window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', t);
})();
