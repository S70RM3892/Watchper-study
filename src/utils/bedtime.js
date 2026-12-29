const DAY_MIN = 24 * 60;
const NIGHT_MIN = 5 * 60; // how long after bedtime it still counts as staying up
const SOON_MIN = 60;

const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

// { phase: 'night' | 'soon' | 'day', minutesLeft } for a bedtime given as "HH:MM"
export function bedtimeStatus(bedtime, now = new Date()) {
  const past = (now.getHours() * 60 + now.getMinutes() - toMinutes(bedtime) + DAY_MIN) % DAY_MIN;
  if (past < NIGHT_MIN) return { phase: 'night', minutesLeft: 0 };
  const minutesLeft = DAY_MIN - past;
  return { phase: minutesLeft <= SOON_MIN ? 'soon' : 'day', minutesLeft };
}

// Reason not to start a timer of this length now, or null
export function bedtimeWarning(bedtime, seconds, now = new Date()) {
  const { phase, minutesLeft } = bedtimeStatus(bedtime, now);
  if (phase === 'night') return `就寝時刻（${bedtime}）を過ぎています。今日は寝て、続きは明日にしませんか？`;
  if (seconds / 60 <= minutesLeft) return null;
  const end = new Date(now.getTime() + seconds * 1000);
  const time = `${end.getHours()}:${String(end.getMinutes()).padStart(2, '0')}`;
  return `終わるのは${time}で、就寝時刻（${bedtime}）を過ぎます。`;
}
