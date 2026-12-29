import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { io } from 'socket.io-client';
import { completeTimer, createDefaultRoom, sanitizeVideoItem } from '../server/roomManager.js';

const PORT = 3987;
let server;
const sockets = [];

before(async () => {
  server = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  await once(server.stdout, 'data');
});

after(() => {
  sockets.forEach((s) => s.close());
  server.kill();
});

function connect(auth = {}) {
  const socket = io(`http://localhost:${PORT}`, { forceNew: true, transports: ['websocket'], auth });
  sockets.push(socket);
  return socket;
}
const ask = (socket, event, payload) => socket.timeout(2000).emitWithAck(event, payload);
const next = (socket, event) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${event}`)), 2000);
    socket.once(event, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
async function join(roomId, extra = {}) {
  const socket = connect();
  const res = await ask(socket, 'room:join', { roomId, name: 'テスト', ...extra });
  assert.equal(res.ok, true);
  return socket;
}
const snapshot = async (socket) => (await ask(socket, 'room:sync', {})).room;

test('malformed payloads do not crash the server', async () => {
  const s = await join('bad');
  for (const event of ['room:join', 'video:set', 'board:stroke', 'study:timer-action', 'user:status']) {
    for (const payload of [null, 1, 'x', [], { item: 1, name: { toString: 1 } }]) s.emit(event, payload);
  }
  assert.equal((await snapshot(s)).id, 'bad');
});

test('notes survive the last member leaving', async () => {
  const a = await join('keep');
  a.emit('study:notes-update', { notes: '微分方程式' });
  await snapshot(a);
  a.close();
  const b = await join('keep');
  assert.equal((await snapshot(b)).study.notes, '微分方程式');
});

test('a reconnect rejoins before buffered events and replaces the stale connection', async () => {
  const sessionKey = 'k'.repeat(32);
  const old = await join('re', { sessionKey });
  const s = connect({ rejoin: { roomId: 're', name: 'テスト', sessionKey } });
  s.emit('study:notes-update', { notes: 'offline edit' });
  const room = await snapshot(s);
  assert.equal(room.study.notes, 'offline edit');
  assert.deepEqual(room.users.map((u) => u.id), [s.id]);
  assert.equal(room.hostId, s.id);
  assert.equal(JSON.stringify(room).includes(sessionKey), false);
  old.close();
});

test('restore fills an untouched room but never overwrites edits', async () => {
  const a = await join('restore');
  a.emit('study:restore', { notes: 'backup', todos: [{ text: '過去問', done: true }, { text: '' }] });
  let { study } = await snapshot(a);
  assert.equal(study.notes, 'backup');
  assert.deepEqual(study.todos.map((t) => [t.text, t.done]), [['過去問', true]]);
  assert.equal(study.restorable, false);
  a.emit('study:restore', { notes: 'older', todos: [] });
  ({ study } = await snapshot(a));
  assert.equal(study.notes, 'backup');
  assert.equal(study.todos.length, 1);
});

test('the queue advances once however many members report the end', async () => {
  const a = await join('queue');
  const b = await join('queue');
  const yt = (videoId) => ({ item: { type: 'youtube', videoId } });
  a.emit('video:set', yt('aaaaaaaaaa0'));
  for (let i = 1; i <= 3; i++) a.emit('video:queue-add', yt(`aaaaaaaaaa${i}`));
  const { playId } = (await snapshot(a)).video;
  a.emit('video:queue-play-next', { playId });
  b.emit('video:queue-play-next', { playId });
  await snapshot(b);
  const { video } = await snapshot(a);
  assert.equal(video.queue.length, 2);
  assert.equal(video.current.videoId, 'aaaaaaaaaa1');
});

test('focus lock blocks games while focusing and cannot be lifted midway', async () => {
  const s = await join('lock');
  s.emit('room:set-mode', { mode: 'play' });
  s.emit('study:timer-action', { action: 'start' });
  assert.equal((await snapshot(s)).activeMode, 'study');
  const notice = next(s, 'room:notice');
  s.emit('room:set-mode', { mode: 'play' });
  await notice;
  s.emit('study:focus-lock', { enabled: false });
  const room = await snapshot(s);
  assert.equal(room.activeMode, 'study');
  assert.equal(room.study.focusLock, true);
  s.emit('study:timer-action', { action: 'pause' });
  s.emit('study:focus-lock', { enabled: false });
  s.emit('study:timer-action', { action: 'start' });
  s.emit('room:set-mode', { mode: 'play' });
  assert.equal((await snapshot(s)).activeMode, 'play');
});

test('WebRTC signals only reach members of the same room', async () => {
  const a = await join('sig-a');
  const b = await join('sig-b');
  const c = await join('sig-a');
  let leaked = false;
  b.on('webrtc:signal', () => (leaked = true));
  const received = next(c, 'webrtc:signal');
  a.emit('webrtc:signal', { to: b.id, signal: { type: 'sdp' } });
  a.emit('webrtc:signal', { to: c.id, signal: { type: 'sdp' } });
  assert.equal((await received).from, a.id);
  await snapshot(b);
  assert.equal(leaked, false);
});

test('pomodoro phases: breaks start by themselves, every fourth one is long', () => {
  const { timer } = createDefaultRoom('t').study;
  const breaks = [];
  for (let i = 0; i < 4; i++) {
    completeTimer(timer);
    breaks.push([timer.mode, timer.running]);
    completeTimer(timer);
    assert.deepEqual([timer.mode, timer.running, timer.remainingSec], ['focus', false, 1500]);
  }
  assert.deepEqual(breaks, [['short', true], ['short', true], ['short', true], ['long', true]]);
  assert.equal(timer.completedSessions, 4);
});

test('video items are validated', () => {
  assert.equal(sanitizeVideoItem({ type: 'direct', url: 'javascript:alert(1)' }), null);
  assert.equal(sanitizeVideoItem({ type: 'youtube', videoId: '../x' }), null);
  assert.equal(sanitizeVideoItem({ type: 'direct', url: 'https://a.test/v.mp4' }).type, 'direct');
});

test('board: unfinished strokes are relayed, photos are checked and stored', async () => {
  const a = await join('draw');
  const b = await join('draw');
  const draft = next(b, 'board:draft');
  a.emit('board:draft', { id: 'd1', tool: 'pen', color: '#ffffff', size: 4, points: [{ x: 0, y: 0 }] });
  assert.equal((await draft).userId, a.id);
  assert.equal((await snapshot(a)).whiteboard.strokes.length, 0);

  const refused = next(a, 'room:notice');
  a.emit('board:image', { image: { src: 'https://example.com/x.jpg', ratio: 1 } });
  await refused;
  const image = { src: 'data:image/jpeg;base64,/9j/4AAQ', ratio: 1.5 };
  const placed = next(b, 'board:image');
  a.emit('board:image', { image });
  assert.deepEqual((await placed).image, image);
  a.emit('board:clear');
  assert.deepEqual((await snapshot(b)).whiteboard, { strokes: [], image });
  a.emit('board:image', { image: null });
  assert.equal((await snapshot(a)).whiteboard.image, null);
});

test('video position allows for the time a control message travelled', async () => {
  const a = await join('lag');
  const b = await join('lag');
  const started = next(b, 'video:state');
  a.emit('video:set', { item: { type: 'youtube', videoId: 'jfKfPfyJRdk' } });
  await started;
  const now = await ask(a, 'time:now', {});
  const state = next(b, 'video:state');
  a.emit('video:control', { action: 'play', currentTime: 10, at: now - 500 });
  const { currentTime } = await state;
  assert.ok(currentTime >= 10.5 && currentTime < 10.7, String(currentTime));
});

test('goal and study time are shared only while the member wants it', async () => {
  const a = await join('goal');
  a.emit('user:status', { goal: ' 過去問2年分 ', subject: '数学', todaySec: 3600 });
  let [me] = (await snapshot(a)).users;
  assert.deepEqual([me.goal, me.subject, me.todaySec], ['過去問2年分', '数学', 3600]);
  a.emit('user:status', { todaySec: null });
  [me] = (await snapshot(a)).users;
  assert.equal(me.todaySec, null);
});

test('chat echoes the client id, and past exams keep their name', async () => {
  const a = await join('misc');
  const echoed = next(a, 'chat:message');
  a.emit('chat:send', { text: 'hi', clientId: 'abc' });
  assert.equal((await echoed).clientId, 'abc');
  a.emit('study:timer-action', { action: 'preset', mode: 'custom', durationSec: 9000, label: '京大 数学' });
  assert.equal((await snapshot(a)).study.timer.label, '京大 数学');
  a.emit('study:timer-action', { action: 'preset', mode: 'focus' });
  assert.equal((await snapshot(a)).study.timer.label, '');
});

test('voice passes through the server only to callers who asked for it', async () => {
  const [a, b, c] = [await join('relay'), await join('relay'), await join('relay')];
  const heard = { b: 0, c: 0 };
  b.on('voice:frame', ({ from, data }) => {
    if (from === a.id && data.length === 640) heard.b += 1;
  });
  c.on('voice:frame', () => (heard.c += 1));
  a.emit('user:status', { voiceJoined: true });
  await snapshot(a);
  const frame = new Uint8Array(640);

  // Listening without joining the call is refused
  c.emit('voice:relay', { from: a.id, on: true });
  await snapshot(c);

  b.emit('user:status', { voiceJoined: true });
  const wanted = next(a, 'voice:relay-wanted');
  b.emit('voice:relay', { from: a.id, on: true });
  assert.deepEqual(await wanted, { wanted: true });
  a.emit('voice:frame', frame);
  a.emit('voice:frame', new Uint8Array(5000));
  await snapshot(a);
  await snapshot(b);

  const stopped = next(a, 'voice:relay-wanted');
  b.emit('user:status', { voiceJoined: false });
  assert.deepEqual(await stopped, { wanted: false });
  a.emit('voice:frame', frame);
  await snapshot(a);
  await snapshot(b);
  await snapshot(c);
  assert.deepEqual(heard, { b: 1, c: 0 });
});
