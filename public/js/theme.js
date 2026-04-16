/**
 * theme.js — persists and applies dark/light theme preference.
 * Uses localStorage('tc-theme'). Applies before paint to avoid flash.
 */
(function () {
  const STORAGE_KEY = 'tc-theme';
  const root = document.documentElement;

  // Apply saved theme immediately (avoids FOUC)
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'light') root.setAttribute('data-theme', 'light');
  else root.setAttribute('data-theme', 'dark');

  function toggle() {
    const current = root.getAttribute('data-theme');
    const next = current === 'light' ? 'dark' : 'light';
    root.setAttribute('data-theme', next);
    localStorage.setItem(STORAGE_KEY, next);
  }

  // Wire up the toggle button after DOM loads
  document.addEventListener('DOMContentLoaded', () => {
    const btn = document.getElementById('theme-toggle');
    if (btn) btn.addEventListener('click', toggle);
  });
})();
