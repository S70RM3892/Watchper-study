import { useCallback, useEffect, useState } from 'react';
import { readJson, writeJson } from '../utils/storage.js';
import { LOG_KEY, RESTORED_EVENT } from '../utils/backup.js';
import { dayKey } from '../utils/dates.js';

// The log is stored as { 'YYYY-MM-DD': { subject: seconds } }
const SUBJECT_KEY = 'watchper_study_subject';
const KEEP_DAYS = 90;
// Background tabs may tick only once a minute; a longer gap means the device was asleep
const MAX_TICK_SEC = 90;

export const SUBJECTS = ['数学', '物理', '化学', '英語', '国語', '地歴公民', '情報', 'その他'];

const sum = (day = {}) => Object.values(day).reduce((total, sec) => total + sec, 0);

// Personal study time per subject, kept on this device. Counts only while a focus timer runs.
export function useStudyLog(timer) {
  const [log, setLog] = useState(() => readJson(LOG_KEY, {}));
  const [subject, setSubjectState] = useState(() => {
    const saved = readJson(SUBJECT_KEY, SUBJECTS[0]);
    return SUBJECTS.includes(saved) ? saved : SUBJECTS[0];
  });

  const setSubject = useCallback((next) => {
    setSubjectState(next);
    writeJson(SUBJECT_KEY, next);
  }, []);

  useEffect(() => {
    const reread = () => setLog(readJson(LOG_KEY, {}));
    window.addEventListener(RESTORED_EVENT, reread);
    return () => window.removeEventListener(RESTORED_EVENT, reread);
  }, []);

  const active = timer.running && (timer.mode === 'focus' || timer.mode === 'custom');

  useEffect(() => {
    if (!active) return undefined;
    let last = Date.now();
    // Never credit more than what was left on the timer, e.g. while the server is unreachable
    let budget = timer.remainingSec;
    const tick = () => {
      const now = Date.now();
      const sec = Math.min((now - last) / 1000, MAX_TICK_SEC, budget);
      last = now;
      if (sec <= 0) return;
      budget -= sec;
      // Re-read first: another tab may have written in the meantime
      const stored = readJson(LOG_KEY, {});
      const key = dayKey();
      const day = { ...stored[key], [subject]: (stored[key]?.[subject] || 0) + sec };
      const next = Object.fromEntries(
        Object.entries({ ...stored, [key]: day }).sort().slice(-KEEP_DAYS)
      );
      writeJson(LOG_KEY, next);
      setLog(next);
    };
    const interval = setInterval(tick, 5000);
    window.addEventListener('pagehide', tick);
    return () => {
      clearInterval(interval);
      window.removeEventListener('pagehide', tick);
      tick();
    };
  }, [active, subject, timer]);

  const today = log[dayKey()] || {};
  const week = [6, 5, 4, 3, 2, 1, 0].map((daysAgo) => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - daysAgo);
    return { date, sec: sum(log[dayKey(date)]) };
  });
  const weekSec = week.reduce((total, day) => total + day.sec, 0);

  return { subject, setSubject, today, todaySec: sum(today), week, weekSec };
}
