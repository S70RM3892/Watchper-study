import React from 'react';
import {
  Mic,
  MicOff,
  Headphones,
  HeadphoneOff,
  MonitorUp,
  MonitorOff,
  PhoneCall,
  PhoneOff,
  LogOut,
  Link2,
} from 'lucide-react';

export default function VoiceBar({
  voiceJoined,
  muted,
  deafened,
  isScreenSharing,
  callCount,
  memberCount,
  links,
  delayMs,
  onJoinVoice,
  onLeaveVoice,
  onToggleMute,
  onToggleDeafen,
  onToggleScreenShare,
  onCopyInvite,
  onLeaveRoom,
}) {
  return (
    <footer className="voicebar" aria-label="通話コントロール">
      <div className="voicebar-left">
        <div className={`voice-status-pill ${voiceJoined ? 'connected' : ''}`}>
          <span className="dot" />
          <span className="voice-status-text">
            {voiceJoined ? `通話中 · ${callCount}人` : `ボイス未参加 · ${memberCount}人`}
            {links.includes('connecting')
              ? ' · 接続中…'
              : links.includes('relay')
                ? ' · サーバー経由'
                : delayMs !== null && ` · 遅延 約${delayMs}ms`}
          </span>
        </div>
      </div>

      <div className="voicebar-center">
        {!voiceJoined ? (
          <button
            id="btn-join-voice"
            type="button"
            className="btn btn-live"
            onClick={onJoinVoice}
          >
            <PhoneCall size={16} />
            通話に参加
          </button>
        ) : (
          <button
            id="btn-leave-voice"
            type="button"
            className="vc-btn active-danger"
            title="通話から抜ける"
            aria-label="通話から抜ける"
            onClick={onLeaveVoice}
          >
            <PhoneOff size={18} />
          </button>
        )}

        <button
          id="btn-toggle-mute"
          type="button"
          className={`vc-btn ${voiceJoined ? (muted ? 'active-danger' : 'active-live') : ''}`}
          title={muted ? 'マイクをON' : 'マイクをミュート'}
          aria-label={muted ? 'マイクをON' : 'マイクをミュート'}
          onClick={onToggleMute}
        >
          {muted ? <MicOff size={18} /> : <Mic size={18} />}
        </button>

        <button
          id="btn-toggle-deafen"
          type="button"
          className={`vc-btn ${deafened ? 'active-danger' : ''}`}
          title={deafened ? 'スピーカーON' : 'スピーカーミュート'}
          aria-label={deafened ? 'スピーカーON' : 'スピーカーミュート'}
          onClick={onToggleDeafen}
        >
          {deafened ? <HeadphoneOff size={18} /> : <Headphones size={18} />}
        </button>

        <button
          id="btn-toggle-screen"
          type="button"
          className={`vc-btn ${isScreenSharing ? 'active-accent' : ''}`}
          title={isScreenSharing ? '画面共有を停止' : '画面を共有'}
          aria-label={isScreenSharing ? '画面共有を停止' : '画面を共有'}
          onClick={onToggleScreenShare}
        >
          {isScreenSharing ? <MonitorOff size={18} /> : <MonitorUp size={18} />}
        </button>
      </div>

      <div className="voicebar-right">
        <button
          type="button"
          className="btn btn-secondary btn-sm hide-sm"
          onClick={onCopyInvite}
        >
          <Link2 size={14} />
          招待リンク
        </button>
        <button
          id="btn-leave-room"
          type="button"
          className="btn btn-danger btn-sm"
          onClick={onLeaveRoom}
          title="ルームから退室"
        >
          <LogOut size={14} />
          <span className="hide-sm">退室</span>
        </button>
      </div>
    </footer>
  );
}
