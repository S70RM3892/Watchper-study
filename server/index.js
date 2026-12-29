import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { Server } from 'socket.io';
import {
  addSystemMessage,
  checkTTTWinner,
  cancelRoomExpiry,
  completeTimer,
  expireRoomWhenEmpty,
  getComputedRemainingSec,
  getComputedVideoTime,
  getOrCreateRoom,
  getRoom,
  getRoomCount,
  isFocusLocked,
  normalizeRoomId,
  sanitizeBoardImage,
  sanitizePoints,
  sanitizeTodos,
  sanitizeVideoItem,
  serializeRoom,
  setBoardImage,
} from './roomManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distPath = path.resolve(__dirname, '../dist');

const app = express();
app.use(express.json());

// Basic health & stats endpoint
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    name: 'Watchper',
    activeRooms: getRoomCount(),
    timestamp: Date.now(),
  });
});

// Check if a room exists (used by Lobby preview)
app.get('/api/rooms/:roomId', (req, res) => {
  const room = getRoom(req.params.roomId);
  if (!room) {
    return res.json({ exists: false });
  }
  res.json({
    exists: true,
    id: room.id,
    name: room.name,
    userCount: room.users.size,
    activeMode: room.activeMode,
  });
});

// Serve built frontend in production
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/socket.io') || req.path.startsWith('/api')) {
      return next();
    }
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
  maxHttpBufferSize: 1e6,
});

// Who gets whose voice through the server: speaker id -> listener ids
const voiceListeners = new Map();
const MAX_VOICE_FRAME_BYTES = 1000;

function setVoiceListener(speakerId, listenerId, wanted) {
  const listeners = voiceListeners.get(speakerId) || new Set();
  if (listeners.has(listenerId) === wanted) return;
  if (wanted) listeners.add(listenerId);
  else listeners.delete(listenerId);
  if (listeners.size > 0) voiceListeners.set(speakerId, listeners);
  else voiceListeners.delete(speakerId);
  io.to(speakerId).emit('voice:relay-wanted', { wanted: listeners.size > 0 });
}

// Keep track of reaction timers so we can cancel if room closes or restarts
const reactionTimers = new Map();

// The server owns the study timer, so it finishes on time whichever tab the members are looking at
const studyTimers = new Map();

function serializeTimer(room) {
  return {
    ...room.study.timer,
    remainingSec: getComputedRemainingSec(room.study.timer),
    serverNow: Date.now(),
  };
}

function scheduleStudyTimer(room) {
  clearTimeout(studyTimers.get(room.id));
  studyTimers.delete(room.id);
  const t = room.study.timer;
  if (!t.running) return;
  const msLeft = Math.max(0, t.remainingSec * 1000 - (Date.now() - t.startedAt));
  studyTimers.set(
    room.id,
    setTimeout(() => {
      const finished = completeTimer(t);
      scheduleStudyTimer(room);
      io.to(room.id).emit('study:timer-complete', {
        mode: finished,
        nextMode: t.mode,
        nextRunning: t.running,
      });
      io.to(room.id).emit('study:timer-update', serializeTimer(room));
    }, msLeft)
  );
}

function clearRoomTimers(roomId) {
  for (const timers of [reactionTimers, studyTimers]) {
    clearTimeout(timers.get(roomId));
    timers.delete(roomId);
  }
}

function broadcastUsers(room) {
  io.to(room.id).emit('users:update', {
    users: Array.from(room.users.values()),
    hostId: room.hostId,
    screenSharerId: room.screenSharerId,
  });
}

const ROOM_MODES = ['watch', 'screen', 'board', 'study', 'play'];

function canControlVideo(room, socketId) {
  return !room.hostOnlyVideoControl || room.hostId === socketId;
}

io.on('connection', (socket) => {
  let currentRoomId = null;

  // One malformed payload must never take the whole server (and every room) down
  const on = (event, handler) => {
    socket.on(event, (payload, ack) => {
      const callback = [ack, payload].find((arg) => typeof arg === 'function');
      try {
        handler(payload && typeof payload === 'object' ? payload : {}, callback);
      } catch (err) {
        console.error(`Failed to handle "${event}":`, err);
      }
    });
  };
  const notice = (message) => socket.emit('room:notice', { message });

  // Stop passing this member's voice on, and stop passing others' voices to them
  const dropVoiceRelays = () => {
    voiceListeners.delete(socket.id);
    for (const [speakerId, listeners] of voiceListeners) {
      if (listeners.has(socket.id)) setVoiceListener(speakerId, socket.id, false);
    }
  };

  const leaveCurrentRoom = () => {
    if (!currentRoomId) return;
    dropVoiceRelays();
    const room = getRoom(currentRoomId);
    const oldRoomId = currentRoomId;
    currentRoomId = null;
    socket.leave(oldRoomId);

    if (!room) return;
    const user = room.users.get(socket.id);
    if (!user) return;

    room.users.delete(socket.id);
    room.sessionKeys.delete(socket.id);

    // Clear screen share if sharer left
    if (room.screenSharerId === socket.id) {
      room.screenSharerId = null;
      io.to(oldRoomId).emit('screen:stopped', { socketId: socket.id });
    }

    // Free Tic-Tac-Toe slot if player left
    if (room.play.ttt.players.X === socket.id) room.play.ttt.players.X = null;
    if (room.play.ttt.players.O === socket.id) room.play.ttt.players.O = null;
    io.to(oldRoomId).emit('play:ttt-update', room.play.ttt);

    // Reassign host if needed
    if (room.hostId === socket.id) {
      const nextHost = room.users.keys().next().value || null;
      room.hostId = nextHost;
      if (nextHost) {
        const nextUser = room.users.get(nextHost);
        const sysMsg = addSystemMessage(room, `${nextUser.name} さんが新しいホストになりました`);
        io.to(oldRoomId).emit('chat:message', sysMsg);
      }
    }

    const leaveMsg = addSystemMessage(room, `${user.name} さんが退室しました`);
    io.to(oldRoomId).emit('chat:message', leaveMsg);
    io.to(oldRoomId).emit('webrtc:peer-left', { socketId: socket.id });
    broadcastUsers(room);

    // Keep the room for a while so that a reload or a break does not wipe notes and todos
    expireRoomWhenEmpty(room, () => clearRoomTimers(oldRoomId));
  };

  const joinRoom = (
    { roomId, roomName, name, color, sessionKey, mode } = {},
    { rejoin = false } = {}
  ) => {
    const cleanId = normalizeRoomId(roomId);
    if (!cleanId) return null;

    if (currentRoomId && currentRoomId !== cleanId) {
      leaveCurrentRoom();
    }

    const isNew = !getRoom(cleanId);
    const room = getOrCreateRoom(cleanId, roomName);
    cancelRoomExpiry(room);
    // After a server restart, bring people back to the tab they were on
    if (rejoin && isNew && ROOM_MODES.includes(mode)) room.activeMode = mode;
    const displayName = String(name || 'ゲスト').trim().slice(0, 24) || 'ゲスト';
    const userColor = typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#ff8c42';

    room.users.set(socket.id, {
      id: socket.id,
      name: displayName,
      color: userColor,
      joinedAt: Date.now(),
      muted: true,
      deafened: false,
      speaking: false,
      voiceJoined: false,
      screenSharing: false,
      goal: '',
      subject: '',
      todaySec: null,
    });
    currentRoomId = cleanId;
    socket.join(cleanId);

    // After a dropped connection the old socket can linger until its ping timeout: replace it.
    // The key is private to the client, so nobody can use this to kick somebody else.
    if (typeof sessionKey === 'string' && sessionKey.length >= 16 && sessionKey.length <= 64) {
      for (const [oldId, key] of room.sessionKeys) {
        if (key !== sessionKey || oldId === socket.id) continue;
        if (room.hostId === oldId) room.hostId = socket.id;
        io.sockets.sockets.get(oldId)?.disconnect(true);
      }
      room.sessionKeys.set(socket.id, sessionKey);
    }
    if (!room.hostId || !room.users.has(room.hostId)) {
      room.hostId = socket.id;
    }

    const joinMsg = addSystemMessage(
      room,
      rejoin ? `${displayName} さんが再接続しました` : `${displayName} さんが参加しました`
    );
    socket.to(cleanId).emit('chat:message', joinMsg);
    broadcastUsers(room);
    return room;
  };

  on('room:join', (info, callback) => {
    const room = joinRoom(info);
    callback?.(
      room
        ? { ok: true, selfId: socket.id, room: serializeRoom(room) }
        : { ok: false, error: 'ルームIDが正しくありません' }
    );
  });

  // Full snapshot, requested by clients right after they reconnect
  on('room:sync', (_payload, callback) => {
    const room = getRoom(currentRoomId);
    callback?.(room ? { ok: true, selfId: socket.id, room: serializeRoom(room) } : { ok: false });
  });

  // Lets clients estimate this server's clock and allow for the network delay
  on('time:now', (_payload, callback) => callback?.(Date.now()));

  on('room:leave', () => {
    leaveCurrentRoom();
  });

  on('room:set-mode', ({ mode, broadcast = true } = {}) => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    if (!ROOM_MODES.includes(mode)) return;
    if (mode === 'play' && isFocusLocked(room)) {
      notice('集中ロック中。あそびは休憩まで開けません');
      // The client may already have switched on its own screen
      socket.emit('room:mode-changed', { mode: room.activeMode, by: '' });
      return;
    }
    room.activeMode = mode;
    if (broadcast) {
      io.to(room.id).emit('room:mode-changed', { mode, by: room.users.get(socket.id)?.name || '誰か' });
    }
  });

  on('room:set-name', ({ name } = {}) => {
    const room = getRoom(currentRoomId);
    if (!room || room.hostId !== socket.id) return;
    const trimmed = String(name || '').trim().slice(0, 40);
    if (!trimmed) return;
    room.name = trimmed;
    io.to(room.id).emit('room:name-changed', { name: trimmed });
  });

  // --- User Voice/Status ---
  on('user:status', (patch = {}) => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    const user = room.users.get(socket.id);
    if (!user) return;
    if (typeof patch.muted === 'boolean') user.muted = patch.muted;
    if (typeof patch.deafened === 'boolean') user.deafened = patch.deafened;
    if (typeof patch.speaking === 'boolean') user.speaking = patch.speaking;
    if (typeof patch.voiceJoined === 'boolean') user.voiceJoined = patch.voiceJoined;
    if (patch.voiceJoined === false) dropVoiceRelays();
    if (typeof patch.screenSharing === 'boolean') user.screenSharing = patch.screenSharing;
    if (typeof patch.goal === 'string') user.goal = patch.goal.trim().slice(0, 60);
    if (typeof patch.subject === 'string') user.subject = patch.subject.slice(0, 10);
    // null: the member stopped sharing their study time
    if (patch.todaySec === null) user.todaySec = null;
    else if (patch.todaySec >= 0 && patch.todaySec <= 86400) user.todaySec = Math.round(patch.todaySec);
    broadcastUsers(room);
  });

  // --- WebRTC Signaling ---
  on('webrtc:signal', ({ to, signal, channel = 'audio' } = {}) => {
    if (!signal || !getRoom(currentRoomId)?.users.has(to)) return;
    io.to(to).emit('webrtc:signal', {
      from: socket.id,
      signal,
      channel,
    });
  });

  // --- Voice for members who cannot connect to each other directly ---
  on('voice:relay', ({ from, on: wanted } = {}) => {
    const users = getRoom(currentRoomId)?.users;
    if (wanted && !(users?.get(socket.id)?.voiceJoined && users.get(from)?.voiceJoined)) return;
    if (from !== socket.id) setVoiceListener(from, socket.id, Boolean(wanted));
  });

  on('voice:frame', (data) => {
    const listeners = voiceListeners.get(socket.id);
    if (!listeners || !Buffer.isBuffer(data) || data.length > MAX_VOICE_FRAME_BYTES) return;
    io.to([...listeners]).emit('voice:frame', { from: socket.id, data });
  });

  on('screen:start', () => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    const user = room.users.get(socket.id);
    if (!user) return;
    room.screenSharerId = socket.id;
    user.screenSharing = true;
    room.activeMode = 'screen';
    const sysMsg = addSystemMessage(room, `${user.name} さんが画面共有を開始しました`);
    io.to(room.id).emit('chat:message', sysMsg);
    io.to(room.id).emit('screen:started', { socketId: socket.id, name: user.name });
    io.to(room.id).emit('room:mode-changed', { mode: 'screen', by: user.name });
    broadcastUsers(room);
  });

  on('screen:stop', () => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    const user = room.users.get(socket.id);
    if (user) user.screenSharing = false;
    if (room.screenSharerId === socket.id) {
      room.screenSharerId = null;
      io.to(room.id).emit('screen:stopped', { socketId: socket.id });
    }
    broadcastUsers(room);
  });

  // --- Chat & Floating Reactions ---
  on('chat:send', ({ text, clientId } = {}) => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    const user = room.users.get(socket.id);
    if (!user) return;
    const cleanText = String(text || '').trim().slice(0, 800);
    if (!cleanText) return;

    const msg = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId: socket.id,
      name: user.name,
      color: user.color,
      text: cleanText,
      timestamp: Date.now(),
    };
    // Lets the sender match it with the copy already on their screen
    if (typeof clientId === 'string') msg.clientId = clientId.slice(0, 40);
    room.messages.push(msg);
    if (room.messages.length > 200) {
      room.messages = room.messages.slice(-150);
    }
    io.to(room.id).emit('chat:message', msg);
  });

  on('reaction:send', ({ emoji } = {}) => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    const user = room.users.get(socket.id);
    if (!user) return;
    const cleanEmoji = String(emoji || '').slice(0, 8);
    if (!cleanEmoji) return;
    if (isFocusLocked(room)) {
      notice('集中ロック中。リアクションは休憩まで送れません');
      return;
    }
    io.to(room.id).emit('reaction:burst', {
      id: `rx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      emoji: cleanEmoji,
      name: user.name,
      x: 15 + Math.random() * 70, // percentage across stage
    });
  });

  // --- Watch Party ---
  on('video:set', ({ item, autoPlay = true } = {}) => {
    const room = getRoom(currentRoomId);
    const video = sanitizeVideoItem(item);
    if (!room || !video || !canControlVideo(room, socket.id)) return;
    const user = room.users.get(socket.id);
    room.video.playId += 1;
    room.video.current = {
      ...video,
      addedBy: user?.name || 'ゲスト',
      addedAt: Date.now(),
    };
    room.video.playing = Boolean(autoPlay);
    room.video.currentTime = 0;
    room.video.updatedAt = Date.now();

    io.to(room.id).emit('video:state', {
      ...room.video,
      updatedAt: Date.now(),
      by: user?.name || '',
      action: 'change',
    });
    const sysMsg = addSystemMessage(room, `${user?.name || '誰か'} さんが動画をセット: ${room.video.current.title}`);
    io.to(room.id).emit('chat:message', sysMsg);
  });

  on('video:control', ({ action, currentTime, playbackRate, at } = {}) => {
    const room = getRoom(currentRoomId);
    if (!room || !canControlVideo(room, socket.id)) return;
    const user = room.users.get(socket.id);

    if (typeof currentTime === 'number' && Number.isFinite(currentTime) && currentTime >= 0) {
      room.video.currentTime = currentTime;
    } else {
      room.video.currentTime = getComputedVideoTime(room.video);
    }

    if (action === 'play') {
      room.video.playing = true;
    } else if (action === 'pause') {
      room.video.playing = false;
    } else if (action === 'rate' && typeof playbackRate === 'number' && playbackRate >= 0.25 && playbackRate <= 2) {
      room.video.playbackRate = playbackRate;
    }
    room.video.updatedAt = Date.now();
    // The sender's player ran on while this message was travelling
    if (room.video.playing && Number.isFinite(currentTime) && Number.isFinite(at)) {
      const lagMs = Math.min(2000, Math.max(0, Date.now() - at));
      room.video.currentTime += (lagMs / 1000) * room.video.playbackRate;
    }

    io.to(room.id).emit('video:state', {
      ...room.video,
      by: user?.name || '',
      byId: socket.id,
      action,
    });
  });

  on('video:queue-add', ({ item } = {}) => {
    const room = getRoom(currentRoomId);
    const video = sanitizeVideoItem(item);
    if (!room || !video) return;
    if (room.video.queue.length >= 100) {
      notice('キューは100件までです');
      return;
    }
    const user = room.users.get(socket.id);
    const entry = {
      id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ...video,
      addedBy: user?.name || 'ゲスト',
      addedAt: Date.now(),
    };
    room.video.queue.push(entry);
    io.to(room.id).emit('video:queue-update', room.video.queue);
  });

  on('video:queue-remove', ({ id } = {}) => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    room.video.queue = room.video.queue.filter((q) => q.id !== id);
    io.to(room.id).emit('video:queue-update', room.video.queue);
  });

  on('video:queue-play-next', ({ playId } = {}) => {
    const room = getRoom(currentRoomId);
    if (!room || !canControlVideo(room, socket.id)) return;
    // Every client reports the end of the same video: only the first report may advance the queue
    if (playId !== room.video.playId) return;
    if (room.video.queue.length === 0) return;
    const next = room.video.queue.shift();
    room.video.playId += 1;
    room.video.current = next;
    room.video.playing = true;
    room.video.currentTime = 0;
    room.video.updatedAt = Date.now();
    io.to(room.id).emit('video:queue-update', room.video.queue);
    io.to(room.id).emit('video:state', {
      ...room.video,
      action: 'change',
      by: room.users.get(socket.id)?.name || '',
    });
  });

  on('video:host-only', ({ enabled } = {}) => {
    const room = getRoom(currentRoomId);
    if (!room || room.hostId !== socket.id) return;
    room.hostOnlyVideoControl = Boolean(enabled);
    io.to(room.id).emit('video:host-only-changed', { enabled: room.hostOnlyVideoControl });
  });

  on('video:request-sync', () => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    socket.emit('video:state', {
      ...room.video,
      currentTime: getComputedVideoTime(room.video),
      updatedAt: Date.now(),
      action: 'sync',
    });
  });

  // --- Collaborative Whiteboard ---
  const sanitizeStroke = (stroke) => ({
    id: String(stroke.id || `s-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`).slice(0, 40),
    userId: socket.id,
    tool: ['pen', 'highlighter', 'eraser'].includes(stroke.tool) ? stroke.tool : 'pen',
    color: /^#[0-9a-fA-F]{6}$/.test(stroke.color) ? stroke.color : '#ffffff',
    size: Math.min(48, Math.max(1, Number(stroke.size) || 4)),
    points: sanitizePoints(stroke.points),
  });

  // New points of a stroke that is still being drawn. Not stored: the finished stroke follows.
  on('board:draft', (stroke) => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    const draft = sanitizeStroke(stroke);
    if (draft.points.length > 0) socket.to(room.id).emit('board:draft', draft);
  });

  on('board:image', ({ image } = {}) => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    const clean = image ? sanitizeBoardImage(image) : null;
    if (image && !clean) {
      notice('この画像は貼れませんでした');
      return;
    }
    setBoardImage(room, clean);
    io.to(room.id).emit('board:image', { image: clean });
  });

  on('board:stroke', (stroke = {}) => {
    const room = getRoom(currentRoomId);
    if (!room || !stroke) return;
    const cleanStroke = sanitizeStroke(stroke);
    if (cleanStroke.points.length === 0) return;
    room.whiteboard.strokes.push(cleanStroke);
    if (room.whiteboard.strokes.length > 600) {
      room.whiteboard.strokes = room.whiteboard.strokes.slice(-500);
    }
    socket.to(room.id).emit('board:stroke', cleanStroke);
  });

  on('board:undo', () => {
    const room = getRoom(currentRoomId);
    if (!room || room.whiteboard.strokes.length === 0) return;
    // Remove last stroke by this user, or last stroke overall if none
    let idx = -1;
    for (let i = room.whiteboard.strokes.length - 1; i >= 0; i--) {
      if (room.whiteboard.strokes[i].userId === socket.id) {
        idx = i;
        break;
      }
    }
    if (idx === -1) idx = room.whiteboard.strokes.length - 1;
    room.whiteboard.strokes.splice(idx, 1);
    io.to(room.id).emit('board:replace', room.whiteboard.strokes);
  });

  on('board:clear', () => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    room.whiteboard.strokes = [];
    io.to(room.id).emit('board:clear');
  });

  on('board:cursor', ({ x, y } = {}) => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    const user = room.users.get(socket.id);
    if (!user) return;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    socket.to(room.id).emit('board:cursor', {
      userId: socket.id,
      name: user.name,
      color: user.color,
      x,
      y,
    });
  });

  // --- Study Hub (Pomodoro Timer, Shared Notes, ToDo) ---
  on('study:timer-action', ({ action, mode, durationSec, label } = {}) => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    const t = room.study.timer;

    if (action === 'start') {
      if (t.running) return;
      const rem = getComputedRemainingSec(t);
      t.remainingSec = rem > 0 ? rem : t.durationSec;
      t.running = true;
      t.startedAt = Date.now();
      if (isFocusLocked(room) && room.activeMode === 'play') {
        room.activeMode = 'study';
        io.to(room.id).emit('room:mode-changed', { mode: 'study', by: '集中ロック' });
      }
    } else if (action === 'pause') {
      t.remainingSec = getComputedRemainingSec(t);
      t.running = false;
      t.startedAt = null;
    } else if (action === 'reset') {
      t.running = false;
      t.startedAt = null;
      t.remainingSec = t.durationSec;
    } else if (action === 'preset') {
      const presetMap = { focus: 25 * 60, short: 5 * 60, long: 15 * 60 };
      if (mode !== 'custom' && !Object.hasOwn(presetMap, mode)) return;
      const sec =
        mode === 'custom'
          ? Math.round(Math.min(180 * 60, Math.max(60, Number(durationSec) || 25 * 60)))
          : presetMap[mode];
      t.mode = mode;
      t.label = mode === 'custom' ? String(label || '').slice(0, 20) : '';
      t.durationSec = sec;
      t.remainingSec = sec;
      t.running = false;
      t.startedAt = null;
    } else {
      return;
    }

    scheduleStudyTimer(room);
    io.to(room.id).emit('study:timer-update', serializeTimer(room));
  });

  on('study:focus-lock', ({ enabled } = {}) => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    if (isFocusLocked(room)) {
      notice('集中中は解除できません。タイマーを止めてから変更してください');
      return;
    }
    room.study.focusLock = Boolean(enabled);
    io.to(room.id).emit('study:focus-lock-changed', { enabled: room.study.focusLock });
  });

  // Bring back notes/todos a member still has on their device after the server lost the room.
  // Anything already edited in this room wins over the restored copy.
  on('study:restore', ({ notes, todos } = {}) => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    if (!room.study.notesTouched && typeof notes === 'string') {
      room.study.notes = notes.slice(0, 20000);
      room.study.notesTouched = true;
      io.to(room.id).emit('study:notes-update', { notes: room.study.notes, by: '' });
    }
    if (!room.study.todosTouched && Array.isArray(todos)) {
      room.study.todos = sanitizeTodos(todos);
      room.study.todosTouched = true;
      io.to(room.id).emit('study:todos-update', room.study.todos);
    }
  });

  on('study:notes-update', ({ notes } = {}) => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    room.study.notes = String(notes ?? '').slice(0, 20000);
    room.study.notesTouched = true;
    socket.to(room.id).emit('study:notes-update', {
      notes: room.study.notes,
      by: room.users.get(socket.id)?.name || '',
    });
  });

  on('study:todo-add', ({ text } = {}) => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    const clean = String(text || '').trim().slice(0, 200);
    if (!clean) return;
    if (room.study.todos.length >= 200) {
      notice('ToDoは200件までです。終わったものを消してください');
      return;
    }
    const user = room.users.get(socket.id);
    room.study.todosTouched = true;
    room.study.todos.unshift({
      id: `todo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text: clean,
      done: false,
      createdBy: user?.name || 'ゲスト',
      color: user?.color || '#ff8c42',
      createdAt: Date.now(),
    });
    io.to(room.id).emit('study:todos-update', room.study.todos);
  });

  on('study:todo-toggle', ({ id } = {}) => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    const item = room.study.todos.find((t) => t.id === id);
    if (item) {
      item.done = !item.done;
      room.study.todosTouched = true;
      io.to(room.id).emit('study:todos-update', room.study.todos);
    }
  });

  on('study:todo-delete', ({ id } = {}) => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    room.study.todos = room.study.todos.filter((t) => t.id !== id);
    room.study.todosTouched = true;
    io.to(room.id).emit('study:todos-update', room.study.todos);
  });

  // --- Play Hub (Poll, Roulette, Tic-Tac-Toe, Reaction Duel) ---
  on('play:poll-create', ({ question, options } = {}) => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    const q = String(question || '').trim().slice(0, 140);
    const opts = Array.isArray(options)
      ? options
          .map((o) => String(o || '').trim().slice(0, 60))
          .filter(Boolean)
          .slice(0, 8)
      : [];
    if (!q || opts.length < 2) return;
    const user = room.users.get(socket.id);
    room.play.poll = {
      id: `poll-${Date.now()}`,
      question: q,
      options: opts.map((text, idx) => ({ id: `opt-${idx}`, text, votes: [] })),
      createdBy: user?.name || 'ゲスト',
      closed: false,
      createdAt: Date.now(),
    };
    io.to(room.id).emit('play:poll-update', room.play.poll);
  });

  on('play:poll-vote', ({ optionId } = {}) => {
    const room = getRoom(currentRoomId);
    if (!room || !room.play.poll || room.play.poll.closed) return;
    for (const opt of room.play.poll.options) {
      opt.votes = opt.votes.filter((id) => id !== socket.id);
      if (opt.id === optionId) {
        opt.votes.push(socket.id);
      }
    }
    io.to(room.id).emit('play:poll-update', room.play.poll);
  });

  on('play:poll-toggle-close', () => {
    const room = getRoom(currentRoomId);
    if (!room || !room.play.poll) return;
    room.play.poll.closed = !room.play.poll.closed;
    io.to(room.id).emit('play:poll-update', room.play.poll);
  });

  on('play:poll-clear', () => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    room.play.poll = null;
    io.to(room.id).emit('play:poll-update', null);
  });

  on('play:roulette-set-items', ({ items } = {}) => {
    const room = getRoom(currentRoomId);
    if (!room || !Array.isArray(items)) return;
    const cleaned = items
      .map((i) => String(i || '').trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 16);
    if (cleaned.length === 0) return;
    room.play.roulette.items = cleaned;
    io.to(room.id).emit('play:roulette-update', room.play.roulette);
  });

  on('play:roulette-spin', () => {
    const room = getRoom(currentRoomId);
    if (!room || room.play.roulette.items.length === 0 || room.play.roulette.spinning) return;
    const items = room.play.roulette.items;
    const winnerIndex = Math.floor(Math.random() * items.length);
    const sliceAngle = 360 / items.length;
    // Target angle so winner slice lands under top pointer (-90deg / 0deg reference)
    const offsetInsideSlice = (0.2 + Math.random() * 0.6) * sliceAngle;
    const extraSpins = 360 * (5 + Math.floor(Math.random() * 3));
    const currentBase = Math.ceil(room.play.roulette.targetAngle / 360) * 360;
    const landingAngle = 360 - (winnerIndex * sliceAngle + offsetInsideSlice);
    const targetAngle = currentBase + extraSpins + landingAngle;

    room.play.roulette.spinning = true;
    room.play.roulette.spinId += 1;
    room.play.roulette.targetAngle = targetAngle;
    room.play.roulette.lastResult = items[winnerIndex];

    const spinId = room.play.roulette.spinId;
    io.to(room.id).emit('play:roulette-update', room.play.roulette);

    setTimeout(() => {
      const r = getRoom(room.id);
      if (r && r.play.roulette.spinId === spinId) {
        r.play.roulette.spinning = false;
        io.to(r.id).emit('play:roulette-update', r.play.roulette);
      }
    }, 4200);
  });

  // Tic-Tac-Toe
  on('play:ttt-join', ({ side } = {}) => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    if (side !== 'X' && side !== 'O') return;
    const ttt = room.play.ttt;
    if (ttt.players[side] === socket.id) {
      ttt.players[side] = null;
    } else if (!ttt.players[side]) {
      // Remove from other side if switching
      if (ttt.players.X === socket.id) ttt.players.X = null;
      if (ttt.players.O === socket.id) ttt.players.O = null;
      ttt.players[side] = socket.id;
    }
    io.to(room.id).emit('play:ttt-update', ttt);
  });

  on('play:ttt-move', ({ index } = {}) => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    const ttt = room.play.ttt;
    if (ttt.winner || index < 0 || index > 8 || ttt.board[index] !== null) return;
    const expectedPlayer = ttt.players[ttt.turn];
    // Allow anyone if seat is open, otherwise only seated player
    if (expectedPlayer && expectedPlayer !== socket.id) return;
    ttt.board[index] = ttt.turn;
    const { winner, winningLine } = checkTTTWinner(ttt.board);
    ttt.winner = winner;
    ttt.winningLine = winningLine;
    if (!winner) {
      ttt.turn = ttt.turn === 'X' ? 'O' : 'X';
    }
    io.to(room.id).emit('play:ttt-update', ttt);
  });

  on('play:ttt-reset', () => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    room.play.ttt.board = Array(9).fill(null);
    room.play.ttt.turn = 'X';
    room.play.ttt.winner = null;
    room.play.ttt.winningLine = null;
    io.to(room.id).emit('play:ttt-update', room.play.ttt);
  });

  // Reaction Duel
  on('play:reaction-start', () => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    if (reactionTimers.has(room.id)) {
      clearTimeout(reactionTimers.get(room.id));
    }
    const rx = room.play.reaction;
    rx.phase = 'waiting';
    rx.goAt = null;
    rx.results = [];
    rx.roundId += 1;
    const roundId = rx.roundId;
    io.to(room.id).emit('play:reaction-update', rx);

    const delay = 1600 + Math.floor(Math.random() * 2800);
    const timer = setTimeout(() => {
      const r = getRoom(room.id);
      if (!r || r.play.reaction.roundId !== roundId) return;
      r.play.reaction.phase = 'go';
      r.play.reaction.goAt = Date.now();
      io.to(r.id).emit('play:reaction-update', r.play.reaction);
    }, delay);
    reactionTimers.set(room.id, timer);
  });

  on('play:reaction-click', () => {
    const room = getRoom(currentRoomId);
    if (!room) return;
    const rx = room.play.reaction;
    const user = room.users.get(socket.id);
    if (!user) return;
    if (rx.results.some((r) => r.socketId === socket.id)) return;

    if (rx.phase === 'waiting') {
      rx.results.push({
        socketId: socket.id,
        name: user.name,
        color: user.color,
        ms: -1, // Early false start!
      });
      io.to(room.id).emit('play:reaction-update', rx);
    } else if (rx.phase === 'go' && rx.goAt) {
      const ms = Math.max(1, Date.now() - rx.goAt);
      rx.results.push({
        socketId: socket.id,
        name: user.name,
        color: user.color,
        ms,
      });
      rx.results.sort((a, b) => {
        if (a.ms === -1 && b.ms !== -1) return 1;
        if (b.ms === -1 && a.ms !== -1) return -1;
        return a.ms - b.ms;
      });
      io.to(room.id).emit('play:reaction-update', rx);
    }
  });

  socket.on('disconnect', () => {
    leaveCurrentRoom();
  });

  // Rejoin before any event the client buffered while offline is processed
  const { rejoin } = socket.handshake.auth || {};
  if (rejoin && typeof rejoin === 'object') {
    try {
      joinRoom(rejoin, { rejoin: true });
    } catch (err) {
      console.error('Failed to rejoin:', err);
    }
  }
});

const PORT = Number(process.env.PORT) || 3000;
server.listen(PORT, () => {
  console.log(`Watchper server listening on http://localhost:${PORT}`);
});
