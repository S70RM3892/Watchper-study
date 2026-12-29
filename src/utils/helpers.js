export const AVATAR_COLORS = [
  '#ff8c42', // Warm Amber
  '#38bdf8', // Sky Teal
  '#34d399', // Mint Emerald
  '#fbbf24', // Golden
  '#fb7185', // Coral Rose
  '#a3e635', // Lime
  '#2dd4bf', // Aqua
  '#f472b6', // Soft Pink
];

const ROOM_WORDS = ['cafe', 'lounge', 'cinema', 'study', 'club', 'room', 'chill', 'hang'];

export function generateRoomCode() {
  const word = ROOM_WORDS[Math.floor(Math.random() * ROOM_WORDS.length)];
  const num = Math.floor(100 + Math.random() * 900);
  return `${word}-${num}`;
}

export function getInitials(name = '?') {
  const clean = String(name).trim();
  if (!clean) return '?';
  return clean.slice(0, 2).toUpperCase();
}

export function formatTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return d.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
}

export function formatDuration(totalSec) {
  const sec = Math.max(0, Math.round(totalSec));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function parseVideoUrl(input = '') {
  const raw = String(input).trim();
  if (!raw) return null;

  // Raw 11-char YouTube ID
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) {
    return {
      type: 'youtube',
      videoId: raw,
      url: `https://www.youtube.com/watch?v=${raw}`,
      title: `YouTube (${raw})`,
    };
  }

  // Standard YouTube URLs
  try {
    const url = new URL(raw);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();

    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const v = url.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) {
        return {
          type: 'youtube',
          videoId: v,
          url: `https://www.youtube.com/watch?v=${v}`,
          title: `YouTube (${v})`,
        };
      }
      const pathMatch = url.pathname.match(/^\/(embed|shorts|live)\/([a-zA-Z0-9_-]{11})/);
      if (pathMatch) {
        return {
          type: 'youtube',
          videoId: pathMatch[2],
          url: `https://www.youtube.com/watch?v=${pathMatch[2]}`,
          title: `YouTube (${pathMatch[2]})`,
        };
      }
    }

    if (host === 'youtu.be') {
      const id = url.pathname.replace('/', '').slice(0, 11);
      if (/^[a-zA-Z0-9_-]{11}$/.test(id)) {
        return {
          type: 'youtube',
          videoId: id,
          url: `https://www.youtube.com/watch?v=${id}`,
          title: `YouTube (${id})`,
        };
      }
    }

    // Direct video file URL (mp4/webm/ogg/mov)
    if (/\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(url.pathname + url.search) || url.protocol.startsWith('http')) {
      const namePart = url.pathname.split('/').pop() || '動画ファイル';
      return {
        type: 'direct',
        videoId: '',
        url: raw,
        title: decodeURIComponent(namePart).slice(0, 80),
      };
    }
  } catch {
    return null;
  }

  return null;
}

export function playChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + i * 0.12 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.12 + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.12);
      osc.stop(ctx.currentTime + i * 0.12 + 0.6);
    });
  } catch {
    // Ignore audio context autoplay errors
  }
}

export function copyToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text);
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
  return Promise.resolve();
}
