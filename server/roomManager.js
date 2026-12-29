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

const DEFAULT_VIDEO = {
  type: 'direct',
  videoId: '',
  url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
  title: 'Big Buck Bunny (サンプル動画 — YouTube URLを貼って変更できます)',
  addedBy: 'Watchper',
  addedAt: Date.now(),
};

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
    name: roomName.trim() || `Room ${roomId.toUpperCase()}`,
    createdAt: Date.now(),
    hostId: null,
    activeMode: 'watch', // 'watch' | 'screen' | 'board' | 'study' | 'play'
    hostOnlyVideoControl: false,
    users: new Map(), // socketId -> user object
    messages: [
      {
        id: `sys-${Date.now()}`,
        system: true,
        text: 'Watchperルームが作成されました。URLをシェアして友達を招待しよう！',
        timestamp: Date.now(),
      },
    ],
    video: {
      current: { ...DEFAULT_VIDEO },
      playing: false,
      currentTime: 0,
      playbackRate: 1,
      updatedAt: Date.now(),
      queue: [],
    },
    screenSharerId: null,
    whiteboard: {
      strokes: [], // array of stroke objects (up to 600 kept)
    },
    study: {
      timer: {
        mode: 'focus', // 'focus' | 'short' | 'long' | 'custom'
        durationSec: 25 * 60,
        remainingSec: 25 * 60,
        running: false,
        startedAt: null, // server timestamp when running started
        completedSessions: 0,
      },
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

export function deleteRoomIfEmpty(roomId) {
  const room = rooms.get(roomId);
  if (room && room.users.size === 0) {
    rooms.delete(roomId);
    return true;
  }
  return false;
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
      playing: room.video.playing,
      currentTime: getComputedVideoTime(room.video),
      playbackRate: room.video.playbackRate,
      updatedAt: Date.now(),
      queue: room.video.queue,
    },
    screenSharerId: room.screenSharerId,
    whiteboard: {
      strokes: room.whiteboard.strokes.slice(-500),
    },
    study: {
      timer: {
        ...room.study.timer,
        remainingSec: getComputedRemainingSec(room.study.timer),
        serverNow: Date.now(),
      },
      notes: room.study.notes,
      todos: room.study.todos,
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
