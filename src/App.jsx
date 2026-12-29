import React, { useCallback, useEffect, useState } from 'react';
import Lobby from './components/Lobby.jsx';
import RoomShell from './components/RoomShell.jsx';
import { getSocket } from './utils/socket.js';

export default function App() {
  const [socket] = useState(() => getSocket());
  const [room, setRoom] = useState(null);
  const [selfId, setSelfId] = useState(null);
  const [reactions, setReactions] = useState([]);
  const [toasts, setToasts] = useState([]);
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

  useEffect(() => {
    const onUsersUpdate = ({ users, hostId, screenSharerId }) => {
      setRoom((prev) => (prev ? { ...prev, users, hostId, screenSharerId } : prev));
    };

    const onModeChanged = ({ mode }) => {
      setRoom((prev) => (prev ? { ...prev, activeMode: mode } : prev));
    };

    const onNameChanged = ({ name }) => {
      setRoom((prev) => (prev ? { ...prev, name } : prev));
    };

    const onChatMessage = (msg) => {
      setRoom((prev) =>
        prev ? { ...prev, messages: [...prev.messages.slice(-149), msg] } : prev
      );
    };

    const onReactionBurst = (rx) => {
      setReactions((prev) => [...prev.slice(-24), rx]);
      setTimeout(() => {
        setReactions((prev) => prev.filter((item) => item.id !== rx.id));
      }, 2700);
    };

    const onVideoState = (videoState) => {
      setRoom((prev) => (prev ? { ...prev, video: videoState } : prev));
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
              whiteboard: { strokes: [...(prev.whiteboard?.strokes || []), stroke].slice(-500) },
            }
          : prev
      );
    };

    const onBoardReplace = (strokes) => {
      setRoom((prev) => (prev ? { ...prev, whiteboard: { strokes } } : prev));
    };

    const onBoardClear = () => {
      setRoom((prev) => (prev ? { ...prev, whiteboard: { strokes: [] } } : prev));
    };

    const onTimerUpdate = (timer) => {
      setRoom((prev) => (prev ? { ...prev, study: { ...prev.study, timer } } : prev));
    };

    const onNotesUpdate = ({ notes }) => {
      setRoom((prev) => (prev ? { ...prev, study: { ...prev.study, notes } } : prev));
    };

    const onTodosUpdate = (todos) => {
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
    socket.on('study:timer-update', onTimerUpdate);
    socket.on('study:notes-update', onNotesUpdate);
    socket.on('study:todos-update', onTodosUpdate);
    socket.on('play:poll-update', onPollUpdate);
    socket.on('play:roulette-update', onRouletteUpdate);
    socket.on('play:ttt-update', onTttUpdate);
    socket.on('play:reaction-update', onReactionUpdate);

    return () => {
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
      socket.off('study:timer-update', onTimerUpdate);
      socket.off('study:notes-update', onNotesUpdate);
      socket.off('study:todos-update', onTodosUpdate);
      socket.off('play:poll-update', onPollUpdate);
      socket.off('play:roulette-update', onRouletteUpdate);
      socket.off('play:ttt-update', onTttUpdate);
      socket.off('play:reaction-update', onReactionUpdate);
    };
  }, [socket]);

  // Keep Whiteboard local stroke immediately visible in room state
  const handleJoin = ({ roomId, roomName, name, color }) =>
    new Promise((resolve, reject) => {
      socket.emit('room:join', { roomId, roomName, name, color }, (res) => {
        if (!res?.ok) {
          reject(new Error(res?.error || '参加に失敗しました'));
          return;
        }
        setSelfId(res.selfId);
        setRoom(res.room);
        const url = new URL(window.location.href);
        url.searchParams.set('room', res.room.id);
        window.history.replaceState({}, '', url.toString());
        addToast(`ルーム「${res.room.name}」に入室しました`);
        resolve(res);
      });
    });

  const handleLeaveRoom = () => {
    socket.emit('room:leave');
    setRoom(null);
    setSelfId(null);
    setReactions([]);
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
  };

  const handleLocalStroke = useCallback((stroke) => {
    setRoom((prev) =>
      prev
        ? {
            ...prev,
            whiteboard: { strokes: [...(prev.whiteboard?.strokes || []), stroke].slice(-500) },
          }
        : prev
    );
  }, []);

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

      {!room ? (
        <Lobby initialRoomId={initialRoomId} onJoin={handleJoin} />
      ) : (
        <RoomShell
          socket={socket}
          room={room}
          selfId={selfId}
          reactions={reactions}
          onLocalStroke={handleLocalStroke}
          onLeaveRoom={handleLeaveRoom}
          onToast={addToast}
        />
      )}
    </>
  );
}
