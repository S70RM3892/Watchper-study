import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Dices,
  Grid3X3,
  Zap,
  RotateCcw,
  Plus,
  Trash2,
} from 'lucide-react';

const WHEEL_COLORS = [
  '#ff8c42',
  '#38bdf8',
  '#34d399',
  '#fbbf24',
  '#fb7185',
  '#a3e635',
  '#2dd4bf',
  '#f472b6',
];

function buildConicGradient(count) {
  if (count <= 0) return 'var(--bg-elevated)';
  const step = 360 / count;
  const stops = [];
  for (let i = 0; i < count; i++) {
    const c = WHEEL_COLORS[i % WHEEL_COLORS.length];
    stops.push(`${c} ${i * step}deg ${(i + 1) * step}deg`);
  }
  return `conic-gradient(${stops.join(', ')})`;
}

export default function PlayHub({ socket, play, users, selfId }) {
  const poll = play?.poll;
  const roulette = play?.roulette || {
    items: [],
    spinning: false,
    lastResult: null,
    targetAngle: 0,
  };
  const ttt = play?.ttt || {
    board: Array(9).fill(null),
    turn: 'X',
    players: { X: null, O: null },
    winner: null,
    winningLine: null,
  };
  const reaction = play?.reaction || { phase: 'idle', results: [] };

  // Poll form state
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOpts, setPollOpts] = useState(['', '']);

  // Roulette item state
  const [newItem, setNewItem] = useState('');

  const totalVotes = useMemo(() => {
    if (!poll) return 0;
    return poll.options.reduce((sum, o) => sum + o.votes.length, 0);
  }, [poll]);

  const userNameById = (id) => users.find((u) => u.id === id)?.name || '誰か';

  const handleCreatePoll = (e) => {
    e.preventDefault();
    const q = pollQuestion.trim();
    const opts = pollOpts.map((o) => o.trim()).filter(Boolean);
    if (!q || opts.length < 2) return;
    socket.emit('play:poll-create', { question: q, options: opts });
    setPollQuestion('');
    setPollOpts(['', '']);
  };

  const handleAddRouletteItem = (e) => {
    e.preventDefault();
    const clean = newItem.trim();
    if (!clean) return;
    socket.emit('play:roulette-set-items', { items: [...roulette.items, clean] });
    setNewItem('');
  };

  const handleRemoveRouletteItem = (idx) => {
    const next = roulette.items.filter((_, i) => i !== idx);
    if (next.length === 0) return;
    socket.emit('play:roulette-set-items', { items: next });
  };

  const wheelBg = buildConicGradient(roulette.items.length);

  return (
    <div className="play-layout">
      {/* 1. LIVE POLL */}
      <section className="play-card">
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <h3>
            <BarChart3 size={17} color="var(--accent)" />
            ライブ投票
          </h3>
          {poll && (
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => socket.emit('play:poll-toggle-close')}
              >
                {poll.closed ? '再開' : '締切'}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => socket.emit('play:poll-clear')}
              >
                消去
              </button>
            </div>
          )}
        </div>

        {!poll ? (
          <form onSubmit={handleCreatePoll} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <input
              className="input"
              placeholder="質問を入力（例: 次なに観る？）"
              value={pollQuestion}
              onChange={(e) => setPollQuestion(e.target.value)}
            />
            {pollOpts.map((opt, idx) => (
              <input
                key={idx}
                className="input"
                placeholder={`選択肢 ${idx + 1}`}
                value={opt}
                onChange={(e) => {
                  const next = [...pollOpts];
                  next[idx] = e.target.value;
                  setPollOpts(next);
                }}
              />
            ))}
            <div style={{ display: 'flex', gap: 8 }}>
              {pollOpts.length < 6 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setPollOpts([...pollOpts, ''])}
                >
                  <Plus size={14} />
                  選択肢追加
                </button>
              )}
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                style={{ marginLeft: 'auto' }}
                disabled={!pollQuestion.trim() || pollOpts.filter((o) => o.trim()).length < 2}
              >
                投票を開始
              </button>
            </div>
          </form>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 15, fontWeight: 700 }}>{poll.question}</div>
            {poll.options.map((opt) => {
              const pct = totalVotes > 0 ? Math.round((opt.votes.length / totalVotes) * 100) : 0;
              const voted = opt.votes.includes(selfId);
              return (
                <button
                  key={opt.id}
                  type="button"
                  className={`poll-option-btn ${voted ? 'voted' : ''}`}
                  disabled={poll.closed}
                  onClick={() => socket.emit('play:poll-vote', { optionId: opt.id })}
                >
                  <div className="poll-bar-fill" style={{ width: `${pct}%` }} />
                  <span>{opt.text}</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--text-secondary)' }}>
                    {opt.votes.length}票 ({pct}%)
                  </span>
                </button>
              );
            })}
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              合計 {totalVotes} 票 · 作成: {poll.createdBy} {poll.closed ? '（締切済み）' : ''}
            </span>
          </div>
        )}
      </section>

      {/* 2. SYNCED ROULETTE */}
      <section className="play-card">
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <h3>
            <Dices size={17} color="var(--accent)" />
            みんなでルーレット
          </h3>
          <button
            id="btn-spin-roulette"
            type="button"
            className="btn btn-primary btn-sm"
            disabled={roulette.spinning || roulette.items.length === 0}
            onClick={() => socket.emit('play:roulette-spin')}
          >
            {roulette.spinning ? '回転中…' : 'まわす！'}
          </button>
        </div>

        <div className="roulette-wrap">
          <div className="roulette-stage">
            <div className="roulette-pointer" />
            <div
              className="roulette-wheel"
              style={{
                background: wheelBg,
                transform: `rotate(${roulette.targetAngle || 0}deg)`,
              }}
            >
              <svg viewBox="0 0 240 240" width="240" height="240">
                {roulette.items.map((item, idx) => {
                  const angle = (360 / roulette.items.length) * (idx + 0.5) - 90;
                  const rad = (angle * Math.PI) / 180;
                  const x = 120 + Math.cos(rad) * 66;
                  const y = 120 + Math.sin(rad) * 66;
                  const flip = angle > 90 && angle < 270;
                  const label = item.length > 8 ? `${item.slice(0, 7)}…` : item;
                  return (
                    <text
                      key={`${item}-${idx}`}
                      x={x}
                      y={y}
                      fill="#111318"
                      fontSize="10"
                      fontWeight="700"
                      textAnchor="middle"
                      dominantBaseline="middle"
                      transform={`rotate(${flip ? angle + 180 : angle}, ${x}, ${y})`}
                    >
                      {label}
                    </text>
                  );
                })}
                <circle cx="120" cy="120" r="18" fill="var(--bg-surface)" />
              </svg>
            </div>
          </div>

          {roulette.lastResult && !roulette.spinning && (
            <div className="roulette-result">🎯 結果: {roulette.lastResult}</div>
          )}

          <form onSubmit={handleAddRouletteItem} style={{ display: 'flex', gap: 6, width: '100%' }}>
            <input
              className="input"
              placeholder="候補を追加…"
              value={newItem}
              onChange={(e) => setNewItem(e.target.value)}
            />
            <button type="submit" className="btn btn-secondary btn-icon" aria-label="候補を追加">
              <Plus size={15} />
            </button>
          </form>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, width: '100%' }}>
            {roulette.items.map((item, idx) => (
              <span
                key={`${item}-${idx}`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  fontSize: 12,
                  padding: '3px 8px',
                  borderRadius: 6,
                  background: 'var(--bg-elevated)',
                }}
              >
                {item}
                {roulette.items.length > 1 && (
                  <button
                    type="button"
                    aria-label={`${item} を削除`}
                    onClick={() => handleRemoveRouletteItem(idx)}
                    style={{ color: 'var(--text-muted)', display: 'grid', placeItems: 'center' }}
                  >
                    <Trash2 size={11} />
                  </button>
                )}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* 3. TIC-TAC-TOE */}
      <section className="play-card">
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <h3>
            <Grid3X3 size={17} color="var(--accent)" />
            ○×ゲーム
          </h3>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => socket.emit('play:ttt-reset')}
          >
            <RotateCcw size={13} />
            リセット
          </button>
        </div>

        <div className="ttt-seats">
          {['X', 'O'].map((side) => {
            const occupant = ttt.players[side];
            const isMe = occupant === selfId;
            return (
              <button
                key={side}
                type="button"
                className={`btn btn-sm ${ttt.turn === side && !ttt.winner ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => socket.emit('play:ttt-join', { side })}
              >
                {side === 'X' ? '×' : '○'}:{' '}
                {occupant ? (isMe ? 'あなた' : userNameById(occupant)) : '座る'}
              </button>
            );
          })}
        </div>

        <div className="ttt-board">
          {ttt.board.map((cell, idx) => {
            const isWin = ttt.winningLine?.includes(idx);
            return (
              <button
                key={idx}
                type="button"
                className={`ttt-cell ${cell === 'X' ? 'x' : cell === 'O' ? 'o' : ''} ${isWin ? 'win' : ''}`}
                onClick={() => socket.emit('play:ttt-move', { index: idx })}
              >
                {cell === 'X' ? '×' : cell === 'O' ? '○' : ''}
              </button>
            );
          })}
        </div>

        <div style={{ textAlign: 'center', fontSize: 13, color: 'var(--text-secondary)' }}>
          {ttt.winner === 'draw'
            ? '引き分け！'
            : ttt.winner
            ? `🎉 ${ttt.winner === 'X' ? '×' : '○'} の勝ち！`
            : `手番: ${ttt.turn === 'X' ? '×' : '○'}`}
        </div>
      </section>

      {/* 4. REACTION DUEL */}
      <section className="play-card">
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <h3>
            <Zap size={17} color="var(--accent)" />
            早押しリアクション勝負
          </h3>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => socket.emit('play:reaction-start')}
          >
            スタート
          </button>
        </div>

        <button
          type="button"
          className={`reaction-pad ${reaction.phase}`}
          onClick={() => {
            if (reaction.phase === 'idle') {
              socket.emit('play:reaction-start');
            } else {
              socket.emit('play:reaction-click');
            }
          }}
        >
          {reaction.phase === 'idle' && (
            <>
              <span>クリックで開始</span>
              <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-muted)', marginTop: 4 }}>
                緑になったら最速でクリック！
              </span>
            </>
          )}
          {reaction.phase === 'waiting' && <span>まだ待って…</span>}
          {reaction.phase === 'go' && <span>今だ！クリック！</span>}
        </button>

        {reaction.results && reaction.results.length > 0 && (
          <div className="reaction-list">
            {reaction.results.map((r, i) => (
              <div key={r.socketId} className="reaction-row">
                <span>
                  {i + 1}.{' '}
                  <strong className="user-name" style={{ '--user': r.color }}>{r.name}</strong>
                </span>
                <span className="ms" style={{ color: r.ms === -1 ? 'var(--danger-ink)' : 'var(--live-ink)' }}>
                  {r.ms === -1 ? 'フライング' : `${r.ms} ms`}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
