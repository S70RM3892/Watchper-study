import React, { useEffect, useState } from 'react';
import {
  PlayCircle,
  Monitor,
  PenTool,
  Timer,
  Gamepad2,
  Copy,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react';
import WatchParty from './WatchParty.jsx';
import ScreenShare from './ScreenShare.jsx';
import Whiteboard from './Whiteboard.jsx';
import StudyHub from './StudyHub.jsx';
import PlayHub from './PlayHub.jsx';
import Sidebar from './Sidebar.jsx';
import VoiceBar from './VoiceBar.jsx';
import ThemeToggle from './ThemeToggle.jsx';
import { useWebRTC } from '../hooks/useWebRTC.js';
import { useCountdown } from '../hooks/useCountdown.js';
import { useStudyLog } from '../hooks/useStudyLog.js';
import { copyToClipboard, formatDuration, getInitials } from '../utils/helpers.js';

const MODES = [
  { id: 'watch', label: '動画', icon: PlayCircle },
  { id: 'screen', label: '画面共有', icon: Monitor },
  { id: 'board', label: 'ボード', icon: PenTool },
  { id: 'study', label: '勉強', icon: Timer },
  { id: 'play', label: 'あそび', icon: Gamepad2 },
];

export default function RoomShell({
  socket,
  room,
  selfId,
  reactions,
  onLocalStroke,
  onLocalNotes,
  onLeaveRoom,
  onToast,
}) {
  // On phones the sidebar covers the whole stage, so start with it closed
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth > 1000);

  // Kept here, not in StudyHub, so they go on whichever tab is open
  const timer = room.study.timer;
  const timeLeft = useCountdown(timer);
  const studyLog = useStudyLog(timer);
  const onBreak = timer.mode === 'short' || timer.mode === 'long';

  useEffect(() => {
    if (!timer.running) return undefined;
    const original = document.title;
    document.title = `${formatDuration(timeLeft)} ${onBreak ? '休憩' : '集中'} — ${room.name}`;
    return () => {
      document.title = original;
    };
  }, [onBreak, room.name, timeLeft, timer.running]);

  const webrtc = useWebRTC({
    socket,
    selfId,
    users: room.users,
    screenSharerId: room.screenSharerId,
    onToast,
  });

  const isHost = room.hostId === selfId;
  const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(room.id)}`;

  const handleCopyInvite = () => {
    copyToClipboard(inviteUrl)
      .then(() => onToast('招待URLをコピーしました！友達に送ろう'))
      .catch(() => onToast(`招待ID: ${room.id}`));
  };

  const handleToggleScreenShare = () => {
    if (webrtc.isScreenSharing) {
      webrtc.stopScreenShare();
    } else {
      webrtc.startScreenShare();
    }
  };

  const handleModeSelect = (modeId) => {
    socket.emit('room:set-mode', { mode: modeId, broadcast: true });
  };

  return (
    <div
      className={`room-shell ${sidebarOpen ? '' : 'sidebar-hidden'}`}
      data-mode={room.activeMode}
    >
      {/* Side rail on wide screens, bottom tab bar on phones */}
      <nav className="mode-rail" aria-label="ルーム機能切替">
        <span className="brand-icon">
          <PlayCircle size={20} strokeWidth={2.4} />
        </span>
        {MODES.map((m) => {
          const Icon = m.icon;
          const active = room.activeMode === m.id;
          const hasLiveScreen = m.id === 'screen' && Boolean(room.screenSharerId);
          return (
            <button
              key={m.id}
              id={`mode-tab-${m.id}`}
              type="button"
              data-mode={m.id}
              className={`mode-tab ${active ? 'active' : ''}`}
              aria-current={active ? 'page' : undefined}
              onClick={() => handleModeSelect(m.id)}
            >
              <span className="mode-tile">
                <Icon size={20} />
                {hasLiveScreen && <span className="live-dot" />}
              </span>
              <span className="label">{m.label}</span>
            </button>
          );
        })}
      </nav>

      <header className="topbar">
        <div className="topbar-left">
          <div className="room-title-block">
            <h1 className="room-title">{room.name}</h1>
            <button
              type="button"
              className="room-code-chip"
              title="招待URLをコピー"
              onClick={handleCopyInvite}
            >
              <span>ID: {room.id}</span>
              <Copy size={11} />
            </button>
          </div>
        </div>

        <div className="topbar-right">
          {timer.running && (
            <span className={`timer-chip ${onBreak ? 'break' : ''}`} role="timer">
              <Timer size={13} />
              {formatDuration(timeLeft)}
            </span>
          )}
          <div className="avatar-stack hide-sm" aria-hidden="true">
            {room.users.slice(0, 5).map((u) => (
              <span key={u.id} className="avatar" style={{ background: u.color || 'var(--accent)' }}>
                {getInitials(u.name)}
              </span>
            ))}
          </div>
          <ThemeToggle />
          <button
            type="button"
            className="btn-icon"
            title={sidebarOpen ? 'サイドバーを閉じる' : 'サイドバーを開く'}
            aria-label={sidebarOpen ? 'サイドバーを閉じる' : 'サイドバーを開く'}
            onClick={() => setSidebarOpen((v) => !v)}
          >
            {sidebarOpen ? <PanelRightClose size={19} /> : <PanelRightOpen size={19} />}
          </button>
        </div>
      </header>

      {/* Main Stage */}
      <main className="stage-area">
        {room.activeMode === 'watch' && (
          <WatchParty
            socket={socket}
            videoState={room.video}
            isHost={isHost}
            hostOnlyVideoControl={room.hostOnlyVideoControl}
            selfId={selfId}
            onToast={onToast}
          />
        )}

        {room.activeMode === 'screen' && (
          <ScreenShare
            isScreenSharing={webrtc.isScreenSharing}
            localScreenStream={webrtc.localScreenStream}
            remoteScreenStream={webrtc.remoteScreenStream}
            screenSharerId={room.screenSharerId}
            users={room.users}
            selfId={selfId}
            onStartScreenShare={webrtc.startScreenShare}
            onStopScreenShare={webrtc.stopScreenShare}
          />
        )}

        {room.activeMode === 'board' && (
          <Whiteboard
            socket={socket}
            strokes={room.whiteboard?.strokes || []}
            onLocalStroke={onLocalStroke}
            onToast={onToast}
          />
        )}

        {room.activeMode === 'study' && (
          <StudyHub
            socket={socket}
            study={room.study}
            timeLeft={timeLeft}
            studyLog={studyLog}
            onLocalNotes={onLocalNotes}
          />
        )}

        {room.activeMode === 'play' && (
          <PlayHub
            socket={socket}
            play={room.play}
            users={room.users}
            selfId={selfId}
          />
        )}
      </main>

      {/* Floating Emoji Reactions */}
      <div className="reaction-overlay" aria-hidden="true">
        {reactions.map((rx) => (
          <div key={rx.id} className="floating-reaction" style={{ left: `${rx.x}%` }}>
            <span className="emoji">{rx.emoji}</span>
            <span className="who">{rx.name}</span>
          </div>
        ))}
      </div>

      {/* Right Sidebar */}
      <Sidebar
        messages={room.messages}
        users={room.users}
        hostId={room.hostId}
        selfId={selfId}
        onSendMessage={(text) => socket.emit('chat:send', { text })}
        onSendReaction={(emoji) => socket.emit('reaction:send', { emoji })}
        onCopyInvite={handleCopyInvite}
      />

      {/* Bottom Voice Control Bar */}
      <VoiceBar
        voiceJoined={webrtc.voiceJoined}
        muted={webrtc.muted}
        deafened={webrtc.deafened}
        isScreenSharing={webrtc.isScreenSharing}
        memberCount={room.users.length}
        onJoinVoice={webrtc.joinVoice}
        onLeaveVoice={webrtc.leaveVoice}
        onToggleMute={webrtc.toggleMute}
        onToggleDeafen={webrtc.toggleDeafen}
        onToggleScreenShare={handleToggleScreenShare}
        onCopyInvite={handleCopyInvite}
        onLeaveRoom={() => {
          webrtc.leaveVoice();
          if (webrtc.isScreenSharing) webrtc.stopScreenShare();
          onLeaveRoom();
        }}
      />
    </div>
  );
}
