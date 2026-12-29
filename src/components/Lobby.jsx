import React, { useEffect, useState } from 'react';
import {
  PlayCircle,
  Monitor,
  PenTool,
  Timer,
  Gamepad2,
  ArrowRight,
  Sparkles,
  Link2,
} from 'lucide-react';
import LobbyPreview from './LobbyPreview.jsx';
import ThemeToggle from './ThemeToggle.jsx';
import { AVATAR_COLORS, generateRoomCode } from '../utils/helpers.js';

const FEATURES = [
  {
    mode: 'watch',
    icon: PlayCircle,
    title: '動画をいっしょに',
    text: 'YouTubeや動画URLを、全員で同じ位置から再生',
  },
  {
    mode: 'screen',
    icon: Monitor,
    title: '通話と画面共有',
    text: '話しながら、タブや画面をその場で見せる',
  },
  {
    mode: 'board',
    icon: PenTool,
    title: 'ホワイトボード',
    text: '図や式を、みんなで同時に書き込む',
  },
  {
    mode: 'study',
    icon: Timer,
    title: '勉強タイマーと記録',
    text: '過去問演習の時間計測、科目別の記録、共有メモ',
  },
  {
    mode: 'play',
    icon: Gamepad2,
    title: '休憩のミニゲーム',
    text: '投票、ルーレット、○×ゲーム、早押し勝負',
  },
];

export default function Lobby({ initialRoomId = '', onJoin }) {
  const [tab, setTab] = useState(initialRoomId ? 'join' : 'create');
  const [name, setName] = useState(() => localStorage.getItem('watchper_name') || '');
  const [color, setColor] = useState(
    () => localStorage.getItem('watchper_color') || AVATAR_COLORS[0]
  );
  const [roomName, setRoomName] = useState('');
  const [roomId, setRoomId] = useState(initialRoomId);
  const [roomPreview, setRoomPreview] = useState(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (initialRoomId) {
      setTab('join');
      setRoomId(initialRoomId);
    }
  }, [initialRoomId]);

  useEffect(() => {
    const clean = roomId.trim().toLowerCase();
    if (tab !== 'join' || clean.length < 2) {
      setRoomPreview(null);
      return;
    }
    const timer = setTimeout(() => {
      fetch(`/api/rooms/${encodeURIComponent(clean)}`)
        .then((r) => r.json())
        .then((data) => {
          if (data.exists) setRoomPreview(data);
          else setRoomPreview(null);
        })
        .catch(() => setRoomPreview(null));
    }, 300);
    return () => clearTimeout(timer);
  }, [roomId, tab]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const displayName = name.trim();
    if (!displayName) {
      setError('ニックネームを入力してください');
      return;
    }
    const targetRoomId =
      tab === 'create'
        ? generateRoomCode()
        : roomId
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9-_]/g, '');

    if (!targetRoomId) {
      setError('参加するルームIDを入力してください');
      return;
    }

    localStorage.setItem('watchper_name', displayName);
    localStorage.setItem('watchper_color', color);

    setSubmitting(true);
    try {
      await onJoin({
        roomId: targetRoomId,
        roomName: tab === 'create' ? roomName.trim() : '',
        name: displayName,
        color,
      });
    } catch (err) {
      setError(err?.message || 'ルームに参加できませんでした');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="lobby-page">
      <header className="lobby-header">
        <div className="brand-mark">
          <span className="brand-icon">
            <PlayCircle size={20} strokeWidth={2.4} />
          </span>
          <span>Watchper</span>
        </div>
        <ThemeToggle />
      </header>

      <main className="lobby-main">
        <section className="lobby-hero">
          <h1>
            通話しながら、
            <br />
            <em>なんでも一緒に。</em>
          </h1>
          <p>
            アカウント登録はなし。URLを送るだけで、動画も勉強もゲームも、ひとつの部屋で楽しめます。
          </p>
        </section>

        <section className="lobby-card" aria-label="ルームに参加または作成">
          {initialRoomId && (
            <div className="invite-banner">
              <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <Link2 size={15} />
                招待ルーム: <strong>{initialRoomId}</strong>
              </span>
              {roomPreview && (
                <span style={{ fontSize: 12 }}>現在 {roomPreview.userCount} 人</span>
              )}
            </div>
          )}

          <div className="lobby-card-tabs" role="tablist">
            <button
              type="button"
              id="tab-create-room"
              className={`lobby-card-tab ${tab === 'create' ? 'active' : ''}`}
              onClick={() => {
                setTab('create');
                setError('');
              }}
            >
              新しく作る
            </button>
            <button
              type="button"
              id="tab-join-room"
              className={`lobby-card-tab ${tab === 'join' ? 'active' : ''}`}
              onClick={() => {
                setTab('join');
                setError('');
              }}
            >
              IDで参加する
            </button>
          </div>

          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label className="form-label" htmlFor="input-nickname">
                ニックネーム
              </label>
              <input
                id="input-nickname"
                className="input"
                type="text"
                maxLength={24}
                placeholder="例: たくみ / みさき"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoFocus
              />
            </div>

            <div className="form-group">
              <span className="form-label">アバターカラー</span>
              <div className="color-swatches">
                {AVATAR_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`カラー ${c}`}
                    className={`color-swatch ${color === c ? 'active' : ''}`}
                    style={{ background: c }}
                    onClick={() => setColor(c)}
                  />
                ))}
              </div>
            </div>

            {tab === 'create' ? (
              <div className="form-group">
                <label className="form-label" htmlFor="input-room-name">
                  ルーム名（任意）
                </label>
                <input
                  id="input-room-name"
                  className="input"
                  type="text"
                  maxLength={40}
                  placeholder="例: 週末の映画会・もくもく作業部屋"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                />
              </div>
            ) : (
              <div className="form-group">
                <label className="form-label" htmlFor="input-room-id">
                  ルームID
                </label>
                <input
                  id="input-room-id"
                  className="input"
                  type="text"
                  maxLength={32}
                  placeholder="例: study-k7m2xp"
                  value={roomId}
                  onChange={(e) => setRoomId(e.target.value)}
                />
                {roomPreview && (
                  <p className="form-found">
                    ● 「{roomPreview.name}」が見つかりました（現在 {roomPreview.userCount} 人参加中）
                  </p>
                )}
              </div>
            )}

            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}

            <button
              id="btn-enter-room"
              type="submit"
              className="btn btn-primary lobby-submit"
              disabled={submitting}
            >
              {tab === 'create' ? (
                <>
                  <Sparkles size={17} />
                  {submitting ? 'ルームを作成中…' : 'ルームを作成して入室'}
                </>
              ) : (
                <>
                  {submitting ? '入室中…' : 'ルームに参加する'}
                  <ArrowRight size={17} />
                </>
              )}
            </button>

            <p className="lobby-note">
              マイク・画面共有は入室後にいつでもON/OFFできます
            </p>
          </form>
        </section>

        <LobbyPreview />

        <section className="lobby-features" aria-label="できること">
          {FEATURES.map(({ mode, icon: Icon, title, text }) => (
            <div key={title} className="lobby-feature" data-mode={mode}>
              <span className="feature-tile">
                <Icon size={22} />
              </span>
              <strong>{title}</strong>
              <span>{text}</span>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
