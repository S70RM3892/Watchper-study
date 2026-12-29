// Small localStorage helpers. Storage can be unavailable (private mode, full quota): never throw.
const ROOMS_KEY = 'watchper_room_backups';
const MAX_ROOMS = 5;

export function readJson(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

export function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Keep going without persistence
  }
}

export function loadRoomBackup(roomId) {
  return readJson(ROOMS_KEY, {})[roomId] || null;
}

// Rooms only live in server memory, so each member keeps a copy of the notes and todos
export function saveRoomBackup(roomId, patch) {
  const all = readJson(ROOMS_KEY, {});
  all[roomId] = { ...all[roomId], ...patch, savedAt: Date.now() };
  const latest = Object.entries(all)
    .sort(([, a], [, b]) => b.savedAt - a.savedAt)
    .slice(0, MAX_ROOMS);
  writeJson(ROOMS_KEY, Object.fromEntries(latest));
}
