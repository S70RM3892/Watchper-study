// In-memory room state manager for Watchper
// Cleanly encapsulated so a database or Redis store can be swapped in later.

const rooms = new Map();

const DEFAULT_ROULETTE_ITEMS = [
  '映画を見る',
  'YouTube作業用BGM',
  '25分ポモドーロ勉強',
  'お絵かきしりとり',
  '雑談・近況報告',
  '次の動画を決める',
];

// How long an empty room (notes, todos, board, chat) survives after the last member leaves
const EMPTY_ROOM_TTL_MS = Number(process.env.EMPTY_ROOM_TTL_MS) || 6 * 60 * 60 * 1000;
const MAX_EMPTY_ROOMS = 200;
const emptyRooms = new Map(); // roomId -> { timer, onExpire }, oldest first

export function normalizeRoomId(raw = '') {
  return String(raw)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '')
    .slice(0, 32);
}

export function createDefaultRoom(roomId, roomName = '') {
  return {
    id: roomId,
    name: String(roomName || '').trim().slice(0, 40) || `Room ${roomId.toUpperCase()}`,
    createdAt: Date.now(),
    hostId: null,
    activeMode: 'watch', // 'watch' | 'screen' | 'board' | 'study' | 'play'
    hostOnlyVideoControl: false,
    users: new Map(), // socketId -> user object
    sessionKeys: new Map(), // socketId -> private client key (never sent to anyone)
    messages: [
      {
        id: `sys-${Date.now()}`,
        system: true,
        text: 'Watchperルームが作成されました。URLをシェアして友達を招待しよう！',
        timestamp: Date.now(),
      },
    ],
    video: {
      current: null,
      playId: 0, // changes whenever another video is put on
      playing: false,
      currentTime: 0,
      playbackRate: 1,
      updatedAt: Date.now(),
      queue: [],
    },
    screenSharerId: null,
    whiteboard: {
      strokes: [], // array of stroke objects (up to 600 kept)
      image: null, // { src: data URL, ratio: width / height } shown under the strokes
    },
    study: {
      timer: {
        mode: 'focus', // 'focus' | 'short' | 'long' | 'custom'
        label: '', // name of the past exam in custom mode
        durationSec: 25 * 60,
        remainingSec: 25 * 60,
        running: false,
        startedAt: null, // server timestamp when running started
        completedSessions: 0,
      },
      focusLock: true, // no games or reactions while a focus session is running
      notesTouched: false,
      todosTouched: false,
      notes: '# 今日のメモ\n\n- 動画やアイデアを自由に書き込もう\n- リアルタイムで全員に同期されます',
      todos: [
        {
          id: 'todo-welcome-1',
          text: '招待URLをコピーしてみんなを呼ぶ',
          done: false,
          createdBy: 'Watchper',
          color: '#ff8c42',
          createdAt: Date.now(),
        },
      ],
    },
    play: {
      poll: null, // { id, question, options: [{ id, text, votes: [socketId] }], createdBy, closed }
      roulette: {
        items: [...DEFAULT_ROULETTE_ITEMS],
        spinning: false,
        lastResult: null,
        targetAngle: 0,
        spinId: 0,
      },
      ttt: {
        board: Array(9).fill(null), // null | 'X' | 'O'
        turn: 'X',
        players: { X: null, O: null }, // socketId or null
        winner: null, // 'X' | 'O' | 'draw' | null
        winningLine: null,
      },
      reaction: {
        phase: 'idle', // 'idle' | 'waiting' | 'go' | 'finished'
        goAt: null,
        results: [], // [{ socketId, name, color, ms }]
        roundId: 0,
      },
    },
  };
}

export function getOrCreateRoom(roomId, roomName = '') {
  const id = normalizeRoomId(roomId);
  if (!id) return null;
  if (!rooms.has(id)) {
    rooms.set(id, createDefaultRoom(id, roomName));
  }
  return rooms.get(id);
}

export function getRoom(roomId) {
  return rooms.get(normalizeRoomId(roomId)) || null;
}

export function cancelRoomExpiry(room) {
  clearTimeout(emptyRooms.get(room.id)?.timer);
  emptyRooms.delete(room.id);
}

function expireRoom(roomId) {
  const entry = emptyRooms.get(roomId);
  if (!entry) return;
  clearTimeout(entry.timer);
  emptyRooms.delete(roomId);
  roomsWithImage.delete(rooms.get(roomId));
  rooms.delete(roomId);
  entry.onExpire?.();
}

export function expireRoomWhenEmpty(room, onExpire) {
  if (room.users.size > 0) return;
  cancelRoomExpiry(room);
  emptyRooms.set(room.id, {
    timer: setTimeout(() => expireRoom(room.id), EMPTY_ROOM_TTL_MS),
    onExpire,
  });
  if (emptyRooms.size > MAX_EMPTY_ROOMS) {
    expireRoom(emptyRooms.keys().next().value);
  }
}

export function getRoomCount() {
  return rooms.size;
}

export function getComputedRemainingSec(timer) {
  if (!timer.running || !timer.startedAt) {
    return Math.max(0, Math.round(timer.remainingSec));
  }
  const elapsed = (Date.now() - timer.startedAt) / 1000;
  return Math.max(0, Math.round(timer.remainingSec - elapsed));
}

const isStudyMode = (mode) => mode === 'focus' || mode === 'custom';

export function isFocusLocked(room) {
  const { timer, focusLock } = room.study;
  return focusLock && timer.running && isStudyMode(timer.mode);
}

// Finish the current phase and line up the next one. Breaks start by themselves; focus waits
// for someone to press start, so that an empty desk is never counted as study time.
export function completeTimer(timer) {
  const finished = timer.mode;
  if (isStudyMode(finished)) timer.completedSessions += 1;

  if (finished === 'focus') {
    const long = timer.completedSessions % 4 === 0;
    timer.mode = long ? 'long' : 'short';
    timer.durationSec = (long ? 15 : 5) * 60;
  } else if (finished !== 'custom') {
    timer.mode = 'focus';
    timer.durationSec = 25 * 60;
  }
  if (finished !== 'custom') timer.label = '';
  timer.remainingSec = timer.durationSec;
  timer.running = finished === 'focus';
  timer.startedAt = timer.running ? Date.now() : null;
  return finished;
}

export function sanitizeVideoItem(item) {
  if (!item || typeof item !== 'object') return null;
  const title = String(item.title || '動画').slice(0, 120);
  if (item.type === 'direct') {
    const url = String(item.url || '');
    if (!/^https?:\/\//i.test(url) || url.length > 2000) return null;
    return { type: 'direct', videoId: '', url, title };
  }
  const videoId = String(item.videoId || '');
  if (!/^[\w-]{11}$/.test(videoId)) return null;
  return { type: 'youtube', videoId, url: `https://www.youtube.com/watch?v=${videoId}`, title };
}

export function sanitizePoints(points) {
  if (!Array.isArray(points)) return [];
  return points
    .slice(0, 600)
    .filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y))
    .map(({ x, y }) => ({ x, y }));
}

// Photos are by far the largest thing a room holds, so only the latest ones are kept in memory
const MAX_IMAGES = 80;
const roomsWithImage = new Set(); // oldest first

export function sanitizeBoardImage(image) {
  const src = image?.src;
  const ratio = Number(image?.ratio);
  if (typeof src !== 'string' || src.length > 700000) return null;
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(src)) return null;
  if (!(ratio >= 0.1 && ratio <= 10)) return null;
  return { src, ratio };
}

export function setBoardImage(room, image) {
  room.whiteboard.image = image;
  roomsWithImage.delete(room);
  if (!image) return;
  roomsWithImage.add(room);
  if (roomsWithImage.size > MAX_IMAGES) {
    const [oldest] = roomsWithImage;
    oldest.whiteboard.image = null;
    roomsWithImage.delete(oldest);
  }
}

export function sanitizeTodos(todos) {
  return todos
    .slice(0, 200)
    .map((t, i) => ({
      id: `todo-${Date.now()}-r${i}`,
      text: String(t?.text || '').trim().slice(0, 200),
      done: Boolean(t?.done),
      createdBy: String(t?.createdBy || 'ゲスト').slice(0, 24),
      color: /^#[0-9a-fA-F]{6}$/.test(t?.color) ? t.color : '#ff8c42',
      createdAt: Number(t?.createdAt) || Date.now(),
    }))
    .filter((t) => t.text);
}

export function getComputedVideoTime(video) {
  if (!video.playing) {
    return video.currentTime;
  }
  const elapsed = (Date.now() - video.updatedAt) / 1000;
  return Math.max(0, video.currentTime + elapsed * (video.playbackRate || 1));
}

export function serializeRoom(room) {
  return {
    id: room.id,
    name: room.name,
    createdAt: room.createdAt,
    hostId: room.hostId,
    activeMode: room.activeMode,
    hostOnlyVideoControl: room.hostOnlyVideoControl,
    users: Array.from(room.users.values()),
    messages: room.messages.slice(-120),
    video: {
      current: room.video.current,
      playId: room.video.playId,
      playing: room.video.playing,
      currentTime: getComputedVideoTime(room.video),
      playbackRate: room.video.playbackRate,
      updatedAt: Date.now(),
      queue: room.video.queue,
    },
    screenSharerId: room.screenSharerId,
    whiteboard: {
      strokes: room.whiteboard.strokes.slice(-500),
      image: room.whiteboard.image,
    },
    study: {
      timer: {
        ...room.study.timer,
        remainingSec: getComputedRemainingSec(room.study.timer),
        serverNow: Date.now(),
      },
      focusLock: room.study.focusLock,
      notes: room.study.notes,
      todos: room.study.todos,
      restorable: !room.study.notesTouched || !room.study.todosTouched,
    },
    play: {
      poll: room.play.poll,
      roulette: room.play.roulette,
      ttt: room.play.ttt,
      reaction: room.play.reaction,
    },
    serverNow: Date.now(),
  };
}

export function addSystemMessage(room, text) {
  const msg = {
    id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    system: true,
    text,
    timestamp: Date.now(),
  };
  room.messages.push(msg);
  if (room.messages.length > 200) {
    room.messages = room.messages.slice(-150);
  }
  return msg;
}

export function checkTTTWinner(board) {
  const lines = [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8],
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8],
    [0, 4, 8],
    [2, 4, 6],
  ];
  for (const [a, b, c] of lines) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return { winner: board[a], winningLine: [a, b, c] };
    }
  }
  if (board.every((cell) => cell !== null)) {
    return { winner: 'draw', winningLine: null };
  }
  return { winner: null, winningLine: null };
}
