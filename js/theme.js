/*
  Theme: runs in <head> on every page, before the styles load, so the page never
  flashes the wrong colors.
  - A choice made with the header's sun/moon button (saved as "theme") always wins.
  - Otherwise the page follows the device's light or dark setting, and keeps
    following it if that setting changes while the page is open.
  - Without either, the site is dark.
  The button itself is handled in script.js.
*/
(function () {
  var html = document.documentElement;
  var light = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;

  function saved() {
    try { return localStorage.getItem('theme'); } catch (e) { return null; }
  }

  function apply() {
    var choice = saved();
    var dark = choice ? choice !== 'light' : !(light && light.matches);
    html.classList.toggle('dark', dark);
  }

  apply();
  if (light) {
    var onChange = function () { if (!saved()) apply(); };
    if (light.addEventListener) light.addEventListener('change', onChange);
    else if (light.addListener) light.addListener(onChange);
  }
})();
