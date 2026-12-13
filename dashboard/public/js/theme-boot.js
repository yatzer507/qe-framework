/**
 * Se carga antes del CSS (script clásico, sin módulo) para aplicar tema y densidad sin parpadeo.
 * Preferencias en localStorage: qe-dashboard.theme = light | dark | system, qe-dashboard.density = comfortable | compact.
 */
(function () {
  var root = document.documentElement;
  var media = window.matchMedia('(prefers-color-scheme: dark)');
  function read(key, fallback) {
    try {
      return localStorage.getItem(key) || fallback;
    } catch {
      return fallback;
    }
  }
  function apply() {
    var choice = read('qe-dashboard.theme', 'system');
    var dark = choice === 'dark' || (choice === 'system' && media.matches);
    root.setAttribute('data-theme', dark ? 'dark' : 'light');
    root.setAttribute('data-theme-choice', choice);
    root.setAttribute('data-density', read('qe-dashboard.density', 'comfortable'));
  }
  apply();
  media.addEventListener('change', apply);
  window.__qeApplyTheme = apply;
})();
