import React, { useEffect, useRef, useState } from 'react';
import {
  PlayCircle,
  Monitor,
  PenTool,
  Timer,
  Gamepad2,
  Copy,
  PanelRightClose,
  PanelRightOpen,
  Settings,
} from 'lucide-react';
import WatchParty from './WatchParty.jsx';
import ScreenShare from './ScreenShare.jsx';
import Whiteboard from './Whiteboard.jsx';
import StudyHub from './StudyHub.jsx';
import PlayHub from './PlayHub.jsx';
import Sidebar from './Sidebar.jsx';
import SettingsDialog from './SettingsDialog.jsx';
import VoiceBar from './VoiceBar.jsx';
import ThemeToggle from './ThemeToggle.jsx';
import { useWebRTC } from '../hooks/useWebRTC.js';
import { useCountdown } from '../hooks/useCountdown.js';
import { useStudyLog } from '../hooks/useStudyLog.js';
import { useNow } from '../hooks/useNow.js';
import { useSettings } from '../hooks/useSettings.js';
import { useShortcuts } from '../hooks/useShortcuts.js';
import CallAlert from './CallAlert.jsx';
import { useStored } from '../hooks/useStored.js';
import { useWakeLock } from '../hooks/useWakeLock.js';
import { bedtimeStatus } from '../utils/bedtime.js';
import { dayKey } from '../utils/dates.js';
import { dueExamAlert } from '../utils/exam.js';
import {
  copyToClipboard,
  formatDuration,
  getInitials,
  playChime,
  timerCompleteMessage,
} from '../utils/helpers.js';

const MODES = [
  { id: 'watch', label: '動画', icon: PlayCircle },
  { id: 'screen', label: '画面共有', icon: Monitor },
  { id: 'board', label: 'ボード', icon: PenTool },
  { id: 'study', label: '勉強', icon: Timer },
  { id: 'play', label: 'あそび', icon: Gamepad2 },
];

const NO_GOAL = { day: '', text: '' };
const NO_VOLUMES = {};

export default function RoomShell({
  socket,
  room,
  selfId,
  reactions,
  onSelectMode,
  onSendMessage,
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

  const [settings, changeSettings] = useSettings();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatFocusTick, setChatFocusTick] = useState(0);
  const now = useNow();

  // --- Goal and study time shown to the other members ---
  const [savedGoal, changeGoal] = useStored('watchper_goal', NO_GOAL);
  const today = dayKey(now);
  const goal = savedGoal.day === today ? savedGoal.text : '';
  useEffect(() => {
    const send = setTimeout(() => socket.emit('user:status', { goal }), 400);
    return () => clearTimeout(send);
  }, [goal, selfId, socket]);

  const sharedSec = settings.shareStudy ? Math.floor(studyLog.todaySec / 60) * 60 : null;
  const sharedSubject = settings.shareStudy ? studyLog.subject : '';
  useEffect(() => {
    socket.emit('user:status', { todaySec: sharedSec, subject: sharedSubject });
  }, [selfId, sharedSec, sharedSubject, socket]);

  // --- Timer: warnings before a past exam ends, notification, screen on ---
  const lastLeftRef = useRef(timeLeft);
  useEffect(() => {
    const before = lastLeftRef.current;
    lastLeftRef.current = timeLeft;
    if (!settings.examAlerts || !timer.running || timer.mode !== 'custom') return;
    const alertAt = dueExamAlert(timer.durationSec, before, timeLeft);
    if (alertAt === null) return;
    playChime();
    onToast(`残り${alertAt / 60}分`);
  }, [onToast, settings.examAlerts, timeLeft, timer]);

  useEffect(() => {
    if (!settings.notify) return undefined;
    const onComplete = (result) => {
      if (!document.hidden) return;
      try {
        new Notification('Watchper', { body: timerCompleteMessage(result), tag: 'watchper-timer' });
      } catch {
        // Android only allows notifications from a service worker
      }
    };
    socket.on('study:timer-complete', onComplete);
    return () => socket.off('study:timer-complete', onComplete);
  }, [settings.notify, socket]);

  useWakeLock(settings.keepAwake && timer.running);

  // --- Bedtime ---
  const bedPhase = settings.bedtimeOn ? bedtimeStatus(settings.bedtime, now).phase : 'day';
  const [bedDismissed, setBedDismissed] = useState(false);
  useEffect(() => {
    setBedDismissed(false);
    if (bedPhase === 'soon') onToast('就寝時刻の1時間前を切りました。新しい問題より、今日の間違い直しを');
  }, [bedPhase, onToast]);

  // --- Call ---
  const [volumes, changeVolumes] = useStored('watchper_volumes', NO_VOLUMES); // by member name
  const { setPeerVolume } = webrtc;
  useEffect(() => {
    room.users.forEach((u) => setPeerVolume(u.id, volumes[u.name] ?? 1));
  }, [room.users, setPeerVolume, volumes]);
  const delays = Object.values(webrtc.peerStats)
    .map((s) => s.delayMs)
    .filter((ms) => ms !== null);

  useShortcuts({
    onMute: webrtc.toggleMute,
    onDeafen: webrtc.toggleDeafen,
    onTalk: webrtc.holdToTalk,
    onSidebar: () => setSidebarOpen((v) => !v),
    onHelp: () => setSettingsOpen(true),
    onChat: () => {
      setSidebarOpen(true);
      setChatFocusTick((n) => n + 1);
    },
  });

  const isHost = room.hostId === selfId;
  // The last part makes LINE open Safari or Chrome: calls often fail inside LINE's own browser
  const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(room.id)}&openExternalBrowser=1`;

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
    const locked = modeId === 'play' && room.study.focusLock && timer.running && !onBreak;
    onSelectMode(modeId, { locked });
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
            id="btn-settings"
            type="button"
            className="btn-icon"
            title="設定"
            aria-label="設定"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings size={19} />
          </button>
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
        <CallAlert webrtc={webrtc} others={room.users.filter((u) => u.id !== selfId)} />
        {bedPhase === 'night' && !bedDismissed && (
          <div className="bed-banner" role="status">
            <span>就寝時刻（{settings.bedtime}）を過ぎました。今日はここまで。寝るのも受験勉強です</span>
            <button type="button" className="btn btn-sm" onClick={() => setBedDismissed(true)}>
              閉じる
            </button>
          </div>
        )}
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
            strokes={room.whiteboard.strokes}
            image={room.whiteboard.image}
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
            settings={settings}
            goal={goal}
            onGoalChange={(text) => changeGoal(() => ({ day: today, text }))}
            onChangeSettings={changeSettings}
            onOpenSettings={() => setSettingsOpen(true)}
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
        onSendMessage={onSendMessage}
        onSendReaction={(emoji) => socket.emit('reaction:send', { emoji })}
        onCopyInvite={handleCopyInvite}
        inCall={webrtc.voiceJoined}
        peerStats={webrtc.peerStats}
        links={webrtc.links}
        volumes={volumes}
        onVolumeChange={(name, volume) => changeVolumes((prev) => ({ ...prev, [name]: volume }))}
        chatFocusTick={chatFocusTick}
      />

      {settingsOpen && (
        <SettingsDialog
          settings={settings}
          onChange={changeSettings}
          onClose={() => setSettingsOpen(false)}
          onToast={onToast}
        />
      )}

      {/* Bottom Voice Control Bar */}
      <VoiceBar
        voiceJoined={webrtc.voiceJoined}
        muted={webrtc.muted}
        deafened={webrtc.deafened}
        isScreenSharing={webrtc.isScreenSharing}
        callCount={room.users.filter((u) => u.voiceJoined).length}
        memberCount={room.users.length}
        links={Object.values(webrtc.links)}
        delayMs={delays.length > 0 ? Math.max(...delays) : null}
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
