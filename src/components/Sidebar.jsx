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
} from 'lucide-react';
import { formatTime, getInitials } from '../utils/helpers.js';

const QUICK_EMOJIS = ['🔥', '😂', '👏', '❤️', '😮', '🎉', '👀', '👍'];

export default function Sidebar({
  messages,
  users,
  hostId,
  selfId,
  onSendMessage,
  onSendReaction,
  onCopyInvite,
}) {
  const [tab, setTab] = useState('chat');
  const [text, setText] = useState('');
  const endRef = useRef(null);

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
                <div key={m.id} className="chat-msg">
                  <div
                    className="avatar"
                    style={{
                      width: 30,
                      height: 30,
                      fontSize: 11,
                      background: m.color || '#ff8c42',
                    }}
                  >
                    {getInitials(m.name)}
                  </div>
                  <div className="chat-msg-body">
                    <div className="chat-msg-head">
                      <span className="chat-msg-name" style={{ color: m.color || '#ff8c42' }}>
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
              <div className="member-info">
                <div
                  className={`avatar ${u.speaking ? 'speaking' : ''}`}
                  style={{
                    width: 34,
                    height: 34,
                    fontSize: 12,
                    background: u.color || '#ff8c42',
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
                      <span style={{ color: '#fbbf24', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <Crown size={11} /> ホスト
                      </span>
                    )}
                    {u.voiceJoined ? (
                      <span style={{ color: u.speaking ? '#86efac' : 'var(--text-muted)' }}>
                        {u.speaking ? '通話中' : 'ボイス参加'}
                      </span>
                    ) : (
                      <span>テキストのみ</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="member-badges">
                {u.screenSharing && <Monitor size={15} color="#ff8c42" title="画面共有中" />}
                {u.deafened && <HeadphoneOff size={15} color="#fda4af" title="スピーカーミュート" />}
                {u.voiceJoined &&
                  (u.muted ? (
                    <MicOff size={15} color="#fda4af" title="マイクオフ" />
                  ) : (
                    <Mic size={15} color="#86efac" title="マイクオン" />
                  ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}
