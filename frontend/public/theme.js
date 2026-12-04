// Apply the saved (or default) theme before the page paints, so there's no flash.
// A separate file (not inline) so the Content-Security-Policy can allow only scripts from this site.
// Nursing is light-first: light is the default; the user can switch to dark with the toggle.
try {
  var saved = localStorage.getItem('nursing_theme')
  if (saved === 'dark') document.documentElement.classList.add('dark')
} catch (e) { /* default light */ }
