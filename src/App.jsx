import React, { useCallback, useEffect, useState } from 'react';
import Lobby from './components/Lobby.jsx';
import RoomShell from './components/RoomShell.jsx';
import { getSession, getSocket, sessionKey, setSession } from './utils/socket.js';
import { loadRoomBackup, saveRoomBackup } from './utils/storage.js';
import { isClockSynced, serverNow, syncClock } from './utils/clock.js';
import { playChime, randomToken, timerCompleteMessage } from './utils/helpers.js';

// Note when this state was true on our own clock, allowing for the time it spent on the network
function stampVideo(video) {
  const age = isClockSynced() ? Math.min(5000, Math.max(0, serverNow() - video.updatedAt)) : 0;
  return { ...video, receivedAt: Date.now() - age };
}

export default function App() {
  const [socket] = useState(() => getSocket());
  const [room, setRoom] = useState(null);
  const [selfId, setSelfId] = useState(null);
  const [reactions, setReactions] = useState([]);
  const [toasts, setToasts] = useState([]);
  const [connected, setConnected] = useState(true);
  const [initialRoomId] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') || '').trim().toLowerCase();
  });

  const addToast = useCallback((message) => {
    const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  }, []);

  const enterRoom = useCallback(
    (res) => {
      setSelfId(res.selfId);
      setRoom({ ...res.room, video: stampVideo(res.room.video) });
      // The server forgot this room (restart, long absence): give it back what we still have
      const backup = res.room.study.restorable && loadRoomBackup(res.room.id);
      if (backup) socket.emit('study:restore', { notes: backup.notes, todos: backup.todos });
    },
    [socket]
  );

  const resetToLobby = useCallback(() => {
    setSession(null);
    setRoom(null);
    setSelfId(null);
    setReactions([]);
  }, []);

  // The handshake already rejoined the room and buffered edits were sent: fetch the result
  useEffect(() => {
    const onConnect = () => {
      setConnected(true);
      syncClock(socket);
      if (!getSession()) return;
      socket.emit('room:sync', {}, (res) => {
        if (res?.ok) {
          enterRoom(res);
        } else {
          resetToLobby();
          addToast('ルームに再接続できませんでした。入り直してください');
        }
      });
    };
    const onDisconnect = () => setConnected(false);
    if (socket.connected) onConnect();
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
    };
  }, [addToast, enterRoom, resetToLobby, socket]);

  useEffect(() => {
    const onNotice = ({ message }) => addToast(message);

    const onUsersUpdate = ({ users, hostId, screenSharerId }) => {
      setRoom((prev) => (prev ? { ...prev, users, hostId, screenSharerId } : prev));
    };

    const onModeChanged = ({ mode }) => {
      if (getSession()) setSession({ ...getSession(), mode });
      setRoom((prev) => (prev ? { ...prev, activeMode: mode } : prev));
    };

    const onNameChanged = ({ name }) => {
      setRoom((prev) => (prev ? { ...prev, name } : prev));
    };

    const onChatMessage = (msg) => {
      setRoom((prev) => {
        if (!prev) return prev;
        // Our own message is already on screen: put the server's copy in its place
        const sent = msg.clientId ? prev.messages.findIndex((m) => m.id === msg.clientId) : -1;
        const messages =
          sent >= 0
            ? prev.messages.map((m, i) => (i === sent ? msg : m))
            : [...prev.messages.slice(-149), msg];
        return { ...prev, messages };
      });
    };

    const onReactionBurst = (rx) => {
      setReactions((prev) => [...prev.slice(-24), rx]);
      setTimeout(() => {
        setReactions((prev) => prev.filter((item) => item.id !== rx.id));
      }, 2700);
    };

    const onVideoState = (videoState) => {
      setRoom((prev) => (prev ? { ...prev, video: stampVideo(videoState) } : prev));
    };

    const onVideoQueue = (queue) => {
      setRoom((prev) => (prev ? { ...prev, video: { ...prev.video, queue } } : prev));
    };

    const onHostOnlyChanged = ({ enabled }) => {
      setRoom((prev) => (prev ? { ...prev, hostOnlyVideoControl: enabled } : prev));
    };

    const onScreenStarted = ({ socketId }) => {
      setRoom((prev) => (prev ? { ...prev, screenSharerId: socketId } : prev));
    };

    const onScreenStopped = () => {
      setRoom((prev) => (prev ? { ...prev, screenSharerId: null } : prev));
    };

    const onBoardStroke = (stroke) => {
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              whiteboard: {
                ...prev.whiteboard,
                strokes: [...prev.whiteboard.strokes, stroke].slice(-500),
              },
            }
          : prev
      );
    };

    const patchBoard = (patch) =>
      setRoom((prev) =>
        prev ? { ...prev, whiteboard: { ...prev.whiteboard, ...patch } } : prev
      );
    const onBoardReplace = (strokes) => patchBoard({ strokes });
    const onBoardClear = () => patchBoard({ strokes: [] });
    const onBoardImage = ({ image }) => patchBoard({ image });

    const onTimerUpdate = (timer) => {
      setRoom((prev) => (prev ? { ...prev, study: { ...prev.study, timer } } : prev));
    };

    const onTimerComplete = (result) => {
      playChime();
      addToast(`⏰ ${timerCompleteMessage(result)}`);
    };

    const onFocusLockChanged = ({ enabled }) => {
      setRoom((prev) => (prev ? { ...prev, study: { ...prev.study, focusLock: enabled } } : prev));
    };

    const onNotesUpdate = ({ notes }) => {
      const session = getSession();
      if (session) saveRoomBackup(session.roomId, { notes });
      setRoom((prev) => (prev ? { ...prev, study: { ...prev.study, notes } } : prev));
    };

    const onTodosUpdate = (todos) => {
      const session = getSession();
      if (session) saveRoomBackup(session.roomId, { todos });
      setRoom((prev) => (prev ? { ...prev, study: { ...prev.study, todos } } : prev));
    };

    const onPollUpdate = (poll) => {
      setRoom((prev) => (prev ? { ...prev, play: { ...prev.play, poll } } : prev));
    };

    const onRouletteUpdate = (roulette) => {
      setRoom((prev) => (prev ? { ...prev, play: { ...prev.play, roulette } } : prev));
    };

    const onTttUpdate = (ttt) => {
      setRoom((prev) => (prev ? { ...prev, play: { ...prev.play, ttt } } : prev));
    };

    const onReactionUpdate = (reaction) => {
      setRoom((prev) => (prev ? { ...prev, play: { ...prev.play, reaction } } : prev));
    };

    socket.on('room:notice', onNotice);
    socket.on('study:timer-complete', onTimerComplete);
    socket.on('study:focus-lock-changed', onFocusLockChanged);
    socket.on('users:update', onUsersUpdate);
    socket.on('room:mode-changed', onModeChanged);
    socket.on('room:name-changed', onNameChanged);
    socket.on('chat:message', onChatMessage);
    socket.on('reaction:burst', onReactionBurst);
    socket.on('video:state', onVideoState);
    socket.on('video:queue-update', onVideoQueue);
    socket.on('video:host-only-changed', onHostOnlyChanged);
    socket.on('screen:started', onScreenStarted);
    socket.on('screen:stopped', onScreenStopped);
    socket.on('board:stroke', onBoardStroke);
    socket.on('board:replace', onBoardReplace);
    socket.on('board:clear', onBoardClear);
    socket.on('board:image', onBoardImage);
    socket.on('study:timer-update', onTimerUpdate);
    socket.on('study:notes-update', onNotesUpdate);
    socket.on('study:todos-update', onTodosUpdate);
    socket.on('play:poll-update', onPollUpdate);
    socket.on('play:roulette-update', onRouletteUpdate);
    socket.on('play:ttt-update', onTttUpdate);
    socket.on('play:reaction-update', onReactionUpdate);

    return () => {
      socket.off('room:notice', onNotice);
      socket.off('study:timer-complete', onTimerComplete);
      socket.off('study:focus-lock-changed', onFocusLockChanged);
      socket.off('users:update', onUsersUpdate);
      socket.off('room:mode-changed', onModeChanged);
      socket.off('room:name-changed', onNameChanged);
      socket.off('chat:message', onChatMessage);
      socket.off('reaction:burst', onReactionBurst);
      socket.off('video:state', onVideoState);
      socket.off('video:queue-update', onVideoQueue);
      socket.off('video:host-only-changed', onHostOnlyChanged);
      socket.off('screen:started', onScreenStarted);
      socket.off('screen:stopped', onScreenStopped);
      socket.off('board:stroke', onBoardStroke);
      socket.off('board:replace', onBoardReplace);
      socket.off('board:clear', onBoardClear);
      socket.off('board:image', onBoardImage);
      socket.off('study:timer-update', onTimerUpdate);
      socket.off('study:notes-update', onNotesUpdate);
      socket.off('study:todos-update', onTodosUpdate);
      socket.off('play:poll-update', onPollUpdate);
      socket.off('play:roulette-update', onRouletteUpdate);
      socket.off('play:ttt-update', onTttUpdate);
      socket.off('play:reaction-update', onReactionUpdate);
    };
  }, [addToast, socket]);

  const handleJoin = ({ roomId, roomName, name, color }) =>
    new Promise((resolve, reject) => {
      const info = { roomId, roomName, name, color };
      socket.timeout(10000).emit('room:join', { ...info, sessionKey }, (err, res) => {
        if (err || !res?.ok) {
          reject(new Error(res?.error || 'サーバーに接続できません。少し待ってもう一度試してください'));
          return;
        }
        setSession({
          ...info,
          roomId: res.room.id,
          roomName: res.room.name,
          mode: res.room.activeMode,
        });
        enterRoom(res);
        const url = new URL(window.location.href);
        url.searchParams.set('room', res.room.id);
        window.history.replaceState({}, '', url.toString());
        addToast(`ルーム「${res.room.name}」に入室しました`);
        resolve(res);
      });
    });

  const handleLeaveRoom = () => {
    socket.emit('room:leave');
    resetToLobby();
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
  };

  // The server echoes notes to the other members only
  const handleLocalNotes = useCallback((notes) => {
    const session = getSession();
    if (session) saveRoomBackup(session.roomId, { notes });
    setRoom((prev) => (prev ? { ...prev, study: { ...prev.study, notes } } : prev));
  }, []);

  const handleLocalStroke = useCallback((stroke) => {
    setRoom((prev) =>
      prev
        ? {
            ...prev,
            whiteboard: {
                ...prev.whiteboard,
                strokes: [...prev.whiteboard.strokes, stroke].slice(-500),
              },
          }
        : prev
    );
  }, []);

  // Switch and send at once instead of waiting for the server's answer
  const handleSelectMode = useCallback(
    (mode, { locked } = {}) => {
      if (!locked) setRoom((prev) => (prev ? { ...prev, activeMode: mode } : prev));
      socket.emit('room:set-mode', { mode, broadcast: true });
    },
    [socket]
  );

  const handleSendMessage = useCallback(
    (text) => {
      const clientId = randomToken(16);
      setRoom((prev) => {
        const me = prev?.users.find((u) => u.id === selfId);
        if (!me) return prev;
        const { name, color } = me;
        const msg = { id: clientId, userId: selfId, name, color, text, timestamp: Date.now(), pending: true };
        return { ...prev, messages: [...prev.messages.slice(-149), msg] };
      });
      socket.emit('chat:send', { text, clientId });
    },
    [selfId, socket]
  );

  return (
    <>
      {toasts.length > 0 && (
        <div className="toast-container" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className="toast">
              {t.message}
            </div>
          ))}
        </div>
      )}

      {room && !connected && (
        <div className="connection-banner" role="status">
          接続が切れました。自動で再接続しています…
        </div>
      )}

      {!room ? (
        <Lobby initialRoomId={initialRoomId} onJoin={handleJoin} />
      ) : (
        <RoomShell
          socket={socket}
          room={room}
          selfId={selfId}
          reactions={reactions}
          onSelectMode={handleSelectMode}
          onSendMessage={handleSendMessage}
          onLocalStroke={handleLocalStroke}
          onLocalNotes={handleLocalNotes}
          onLeaveRoom={handleLeaveRoom}
          onToast={addToast}
        />
      )}
    </>
  );
}
