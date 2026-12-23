/**
 * Runs in <head> before the page is painted, so a dark page never flashes white.
 * It also follows the device while the setting is "system".
 */
export const themeScript = `(() => {
  const device = matchMedia('(prefers-color-scheme: dark)');
  window.applyTheme = () => {
    let theme = 'system';
    try { theme = localStorage.getItem('intellinote:theme') || 'system'; } catch {}
    const dark = theme === 'dark' || (theme === 'system' && device.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  };
  window.applyTheme();
  device.addEventListener('change', window.applyTheme);
  addEventListener('storage', window.applyTheme);
})()`;
