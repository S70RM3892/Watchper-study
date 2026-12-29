import React, { useEffect, useRef, useState } from 'react';
import {
  MessageSquare,
  Users,
  Send,
  Crown,
  Mic,
  MicOff,
  HeadphoneOff,
  Monitor,
  Copy,
  Target,
  Volume2,
} from 'lucide-react';
import { formatStudyTime, formatTime, getInitials } from '../utils/helpers.js';

const QUICK_EMOJIS = ['🔥', '😂', '👏', '❤️', '😮', '🎉', '👀', '👍'];

// Phones that only allow the hardware buttons (iOS) ignore changes to an element's volume
const canSetVolume = (() => {
  const probe = new Audio();
  probe.volume = 0.5;
  return probe.volume === 0.5;
})();

function delayText(stats, link) {
  if (link === 'relay') return 'サーバー経由';
  if (!stats || stats.delayMs === null) return '接続中…';
  return `遅延 約${stats.delayMs}ms${stats.lossPct >= 3 ? `・途切れ${stats.lossPct}%` : ''}`;
}

export default function Sidebar({
  messages,
  users,
  hostId,
  selfId,
  onSendMessage,
  onSendReaction,
  onCopyInvite,
  inCall,
  peerStats,
  links,
  volumes,
  onVolumeChange,
  chatFocusTick,
}) {
  const [tab, setTab] = useState('chat');
  const [text, setText] = useState('');
  const endRef = useRef(null);
  const inputRef = useRef(null);

  // The "/" shortcut
  useEffect(() => {
    if (!chatFocusTick) return;
    setTab('chat');
    setTimeout(() => inputRef.current?.focus());
  }, [chatFocusTick]);

  useEffect(() => {
    if (tab === 'chat') {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, tab]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean) return;
    onSendMessage(clean);
    setText('');
  };

  return (
    <aside className="sidebar" aria-label="チャットとメンバー">
      <div className="sidebar-tabs" role="tablist">
        <button
          id="sidebar-tab-chat"
          type="button"
          className={`sidebar-tab ${tab === 'chat' ? 'active' : ''}`}
          onClick={() => setTab('chat')}
        >
          <MessageSquare size={15} />
          チャット
        </button>
        <button
          id="sidebar-tab-members"
          type="button"
          className={`sidebar-tab ${tab === 'members' ? 'active' : ''}`}
          onClick={() => setTab('members')}
        >
          <Users size={15} />
          メンバー ({users.length})
        </button>
      </div>

      {tab === 'chat' ? (
        <>
          <div className="chat-messages">
            {messages.map((m) =>
              m.system ? (
                <div key={m.id} className="chat-system">
                  {m.text}
                </div>
              ) : (
                <div key={m.id} className={`chat-msg ${m.userId === selfId ? 'mine' : ''} ${m.pending ? 'pending' : ''}`}>
                  <div
                    className="avatar"
                    style={{
                      width: 30,
                      height: 30,
                      fontSize: 11,
                      background: m.color || 'var(--accent)',
                    }}
                  >
                    {getInitials(m.name)}
                  </div>
                  <div className="chat-msg-body">
                    <div className="chat-msg-head">
                      <span className="chat-msg-name user-name" style={{ '--user': m.color }}>
                        {m.name}
                      </span>
                      <span className="chat-msg-time">{formatTime(m.timestamp)}</span>
                    </div>
                    <div className="chat-msg-text">{m.text}</div>
                  </div>
                </div>
              )
            )}
            <div ref={endRef} />
          </div>

          <div className="reaction-bar" aria-label="リアクション送信">
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="reaction-btn"
                title={`${emoji} を送る`}
                onClick={() => onSendReaction(emoji)}
              >
                {emoji}
              </button>
            ))}
          </div>

          <form className="chat-form" onSubmit={handleSubmit}>
            <input
              id="input-chat"
              ref={inputRef}
              className="input"
              type="text"
              placeholder="メッセージを送信…"
              maxLength={800}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <button
              id="btn-chat-send"
              type="submit"
              className="btn btn-primary btn-icon"
              aria-label="送信"
              disabled={!text.trim()}
            >
              <Send size={16} />
            </button>
          </form>
        </>
      ) : (
        <div className="members-list">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ width: '100%', marginBottom: 4 }}
            onClick={onCopyInvite}
          >
            <Copy size={14} />
            招待URLをコピー
          </button>

          {users.map((u) => (
            <div key={u.id} className="member-row">
              <div className="member-main">
                <div className="member-info">
                  <div
                    className={`avatar ${u.speaking ? 'speaking' : ''}`}
                    style={{
                      width: 34,
                      height: 34,
                      fontSize: 12,
                      background: u.color || 'var(--accent)',
                    }}
                  >
                    {getInitials(u.name)}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div className="member-name">
                      {u.name}
                      {u.id === selfId && (
                        <span style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 5 }}>
                          (あなた)
                        </span>
                      )}
                    </div>
                    <div className="member-sub">
                      {u.id === hostId && (
                        <span style={{ color: 'var(--warn-ink)', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                          <Crown size={11} /> ホスト
                        </span>
                      )}
                      {u.voiceJoined ? (
                        <span style={{ color: u.speaking ? 'var(--live-ink)' : 'var(--text-muted)' }}>
                          {u.speaking ? '通話中' : 'ボイス参加'}
                        </span>
                      ) : (
                        <span>テキストのみ</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="member-badges">
                  {u.screenSharing && <Monitor size={15} color="var(--accent)" title="画面共有中" />}
                  {u.deafened && <HeadphoneOff size={15} color="var(--danger-ink)" title="スピーカーミュート" />}
                  {u.voiceJoined &&
                    (u.muted ? (
                      <MicOff size={15} color="var(--danger-ink)" title="マイクオフ" />
                    ) : (
                      <Mic size={15} color="var(--live-ink)" title="マイクオン" />
                    ))}
                </div>
              </div>

              {(u.goal || Number.isFinite(u.todaySec)) && (
                <div className="member-study">
                  {u.goal && (
                    <span className="member-goal">
                      <Target size={13} />
                      {u.goal}
                    </span>
                  )}
                  {Number.isFinite(u.todaySec) && (
                    <span>
                      今日 <strong>{formatStudyTime(u.todaySec)}</strong>
                      {u.subject && `（${u.subject}）`}
                    </span>
                  )}
                </div>
              )}

              {inCall && u.voiceJoined && u.id !== selfId && (
                <div className="member-call">
                  <span title="推定値。マイクとスピーカー自体の遅れは含みません">{delayText(peerStats[u.id], links[u.id])}</span>
                  {canSetVolume && (
                    <label>
                      <Volume2 size={14} />
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        aria-label={`${u.name}の音量`}
                        value={volumes[u.name] ?? 1}
                        onChange={(e) => onVolumeChange(u.name, Number(e.target.value))}
                      />
                    </label>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}
