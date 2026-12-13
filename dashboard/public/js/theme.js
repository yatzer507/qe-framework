/** Selector de tema (claro, oscuro o según el sistema) y densidad (cómoda o compacta) de la barra superior. */

const THEME_KEY = 'qe-dashboard.theme';
const DENSITY_KEY = 'qe-dashboard.density';
const listeners = new Set();

/** Avisa a los gráficos que repintan con los colores del tema nuevo. */
export function onThemeChange(fn) {
  listeners.add(fn);
}

function save(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* modo privado: la preferencia dura solo esta visita */
  }
  window.__qeApplyTheme?.();
  sync();
  for (const fn of listeners) fn();
}

function sync() {
  const root = document.documentElement;
  const choice = root.dataset.themeChoice || 'system';
  for (const btn of document.querySelectorAll('[data-theme-choice]')) {
    btn.setAttribute('aria-checked', String(btn.dataset.themeChoice === choice));
  }
  const compact = root.dataset.density === 'compact';
  const density = document.getElementById('density-btn');
  if (density) {
    density.setAttribute('aria-pressed', String(compact));
    density.title = compact ? 'Vista cómoda' : 'Vista compacta';
  }
}

export function initTheme() {
  document.getElementById('theme-seg')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-theme-choice]');
    if (btn) save(THEME_KEY, btn.dataset.themeChoice);
  });
  document.getElementById('density-btn')?.addEventListener('click', () => {
    save(DENSITY_KEY, document.documentElement.dataset.density === 'compact' ? 'comfortable' : 'compact');
  });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    sync();
    for (const fn of listeners) fn();
  });
  sync();
}
