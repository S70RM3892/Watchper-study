const pad = (n) => String(n).padStart(2, '0');

export function dayKey(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function addDays(key, days) {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + days));
}

// Whole calendar days from one day key to another
export function daysBetween(from, to) {
  const utc = (key) => Date.UTC(...key.split('-').map((n, i) => (i === 1 ? n - 1 : Number(n))));
  return Math.round((utc(to) - utc(from)) / 86400000);
}
