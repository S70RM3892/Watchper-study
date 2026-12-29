const THEME_KEY = 'watchper_theme';
const NIGHT_FROM = 21;
const NIGHT_UNTIL = 5;

const deviceDark = window.matchMedia('(prefers-color-scheme: dark)');

export function getThemeChoice() {
  const saved = localStorage.getItem(THEME_KEY);
  return saved === 'light' || saved === 'dark' ? saved : 'auto';
}

// Auto follows the device, and also goes dark at night so late sessions are easier on the eyes
function resolveTheme() {
  const choice = getThemeChoice();
  if (choice !== 'auto') return choice;
  const hour = new Date().getHours();
  return deviceDark.matches || hour >= NIGHT_FROM || hour < NIGHT_UNTIL ? 'dark' : 'light';
}

function applyTheme() {
  document.documentElement.dataset.theme = resolveTheme();
}

export function setThemeChoice(choice) {
  localStorage.setItem(THEME_KEY, choice);
  applyTheme();
}

applyTheme();
deviceDark.addEventListener('change', applyTheme);
setInterval(applyTheme, 60000);
