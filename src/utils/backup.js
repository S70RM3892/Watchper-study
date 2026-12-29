import { readJson, writeJson } from './storage.js';

export const LOG_KEY = 'watchper_study_log';
export const MISTAKES_KEY = 'watchper_mistakes';
export const SETTINGS_KEY = 'watchper_settings';
export const RESTORED_EVENT = 'watchper:restored';

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function mergeLogs(current, incoming) {
  const merged = { ...current };
  for (const [day, subjects] of Object.entries(incoming)) {
    if (!DAY.test(day) || !isObject(subjects)) continue;
    merged[day] = { ...merged[day] };
    for (const [subject, sec] of Object.entries(subjects)) {
      // The same day can be in both: keep the longer record rather than adding them up
      if (Number.isFinite(sec) && sec > 0 && sec <= 86400) {
        merged[day][subject] = Math.max(merged[day][subject] || 0, sec);
      }
    }
  }
  return merged;
}

const isMistake = (m) =>
  isObject(m) &&
  [m.id, m.subject, m.text].every((v) => typeof v === 'string') &&
  DAY.test(m.due) &&
  Number.isInteger(m.stage) &&
  m.stage >= 0;

export function mergeMistakes(current, incoming) {
  const byId = new Map(current.map((m) => [m.id, m]));
  for (const m of incoming.filter(isMistake)) {
    const mine = byId.get(m.id);
    if (!mine || (m.updatedAt || 0) > (mine.updatedAt || 0)) byId.set(m.id, m);
  }
  return [...byId.values()];
}

export function exportBackup() {
  return JSON.stringify(
    {
      app: 'watchper',
      savedAt: new Date().toISOString(),
      log: readJson(LOG_KEY, {}),
      mistakes: readJson(MISTAKES_KEY, []),
    },
    null,
    2
  );
}

// Adds a saved file to what is on this device; throws when it is not one of ours
export function importBackup(text) {
  const data = JSON.parse(text);
  if (data?.app !== 'watchper' || !isObject(data.log) || !Array.isArray(data.mistakes)) {
    throw new Error('Not a Watchper backup');
  }
  writeJson(LOG_KEY, mergeLogs(readJson(LOG_KEY, {}), data.log));
  writeJson(MISTAKES_KEY, mergeMistakes(readJson(MISTAKES_KEY, []), data.mistakes));
  window.dispatchEvent(new Event(RESTORED_EVENT));
}
