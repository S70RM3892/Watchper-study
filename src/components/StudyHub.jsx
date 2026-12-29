import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause, RotateCcw, Plus, Trash2, Check, FileText, CheckSquare } from 'lucide-react';
import { formatDuration, playChime } from '../utils/helpers.js';

const MODE_LABELS = {
  focus: '集中タイム',
  short: '小休憩',
  long: '長休憩',
  custom: 'カスタム',
};

export default function StudyHub({ socket, study, onToast }) {
  const timer = study?.timer || {
    mode: 'focus',
    durationSec: 1500,
    remainingSec: 1500,
    running: false,
    completedSessions: 0,
  };
  const notes = study?.notes || '';
  const todos = study?.todos || [];

  const [displaySec, setDisplaySec] = useState(timer.remainingSec);
  const [todoInput, setTodoInput] = useState('');
  const [localNotes, setLocalNotes] = useState(notes);
  const notesTimeoutRef = useRef(null);
  const localEditingRef = useRef(false);
  const completedNotifiedRef = useRef(false);

  // Sync incoming notes when not actively typing
  useEffect(() => {
    if (!localEditingRef.current) {
      setLocalNotes(notes);
    }
  }, [notes]);

  // Smooth synced countdown tick
  useEffect(() => {
    setDisplaySec(timer.remainingSec);
    completedNotifiedRef.current = false;
    if (!timer.running) return;

    const syncedAt = Date.now();
    const startRemaining = timer.remainingSec;

    const interval = setInterval(() => {
      const elapsed = (Date.now() - syncedAt) / 1000;
      const next = Math.max(0, Math.round(startRemaining - elapsed));
      setDisplaySec(next);
      if (next === 0 && !completedNotifiedRef.current) {
        completedNotifiedRef.current = true;
        playChime();
        onToast?.('⏰ タイマーが終了しました！おつかれさまです');
        socket.emit('study:timer-action', { action: 'complete' });
      }
    }, 250);

    return () => clearInterval(interval);
  }, [onToast, socket, timer.remainingSec, timer.running, timer.serverNow]);

  const handleNotesChange = (e) => {
    const val = e.target.value;
    setLocalNotes(val);
    localEditingRef.current = true;
    if (notesTimeoutRef.current) clearTimeout(notesTimeoutRef.current);
    notesTimeoutRef.current = setTimeout(() => {
      socket.emit('study:notes-update', { notes: val });
      localEditingRef.current = false;
    }, 220);
  };

  const handleAddTodo = (e) => {
    e.preventDefault();
    const clean = todoInput.trim();
    if (!clean) return;
    socket.emit('study:todo-add', { text: clean });
    setTodoInput('');
  };

  const progress = timer.durationSec > 0 ? displaySec / timer.durationSec : 0;
  const radius = 84;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - Math.min(1, Math.max(0, progress)));

  return (
    <div className="study-layout">
      <div className="study-left">
        <div className="timer-card">
          <div className="timer-presets">
            <button
              type="button"
              className={`timer-preset-btn ${timer.mode === 'focus' ? 'active' : ''}`}
              onClick={() => socket.emit('study:timer-action', { action: 'preset', mode: 'focus' })}
            >
              集中 25分
            </button>
            <button
              type="button"
              className={`timer-preset-btn ${timer.mode === 'short' ? 'active' : ''}`}
              onClick={() => socket.emit('study:timer-action', { action: 'preset', mode: 'short' })}
            >
              休憩 5分
            </button>
            <button
              type="button"
              className={`timer-preset-btn ${timer.mode === 'long' ? 'active' : ''}`}
              onClick={() => socket.emit('study:timer-action', { action: 'preset', mode: 'long' })}
            >
              長休 15分
            </button>
          </div>

          <div className="timer-ring-wrap">
            <svg width="196" height="196" viewBox="0 0 196 196">
              <circle
                cx="98"
                cy="98"
                r={radius}
                fill="none"
                stroke="rgba(255,255,255,0.08)"
                strokeWidth="9"
              />
              <circle
                cx="98"
                cy="98"
                r={radius}
                fill="none"
                stroke={timer.mode === 'focus' ? '#ff8c42' : '#34d399'}
                strokeWidth="9"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                style={{ transition: 'stroke-dashoffset 0.25s linear' }}
              />
            </svg>
            <div className="timer-display">
              <span className="timer-digits">{formatDuration(displaySec)}</span>
              <span className="timer-mode-label">
                {MODE_LABELS[timer.mode] || '集中タイム'}
              </span>
            </div>
          </div>

          <div className="timer-actions">
            <button
              id="btn-timer-toggle"
              type="button"
              className="btn btn-primary"
              onClick={() =>
                socket.emit('study:timer-action', {
                  action: timer.running ? 'pause' : 'start',
                })
              }
            >
              {timer.running ? <Pause size={16} /> : <Play size={16} />}
              {timer.running ? '一時停止' : 'スタート'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              title="リセット"
              onClick={() => socket.emit('study:timer-action', { action: 'reset' })}
            >
              <RotateCcw size={16} />
            </button>
          </div>

          <div className="timer-sessions">
            完了セッション: <strong style={{ color: 'var(--text-primary)' }}>{timer.completedSessions || 0}</strong> 回
          </div>
        </div>

        <div className="todo-card">
          <div className="panel-header">
            <h3>
              <CheckSquare size={16} color="var(--accent)" />
              共有ToDo ({todos.filter((t) => t.done).length}/{todos.length})
            </h3>
          </div>
          <form className="todo-form" onSubmit={handleAddTodo}>
            <input
              id="input-todo"
              className="input"
              type="text"
              placeholder="タスクを追加…"
              maxLength={200}
              value={todoInput}
              onChange={(e) => setTodoInput(e.target.value)}
            />
            <button type="submit" className="btn btn-primary btn-icon" aria-label="追加">
              <Plus size={16} />
            </button>
          </form>
          <div className="todo-list">
            {todos.map((item) => (
              <div key={item.id} className={`todo-item ${item.done ? 'done' : ''}`}>
                <button
                  type="button"
                  className={`todo-check ${item.done ? 'checked' : ''}`}
                  aria-label="完了切替"
                  onClick={() => socket.emit('study:todo-toggle', { id: item.id })}
                >
                  {item.done && <Check size={12} strokeWidth={3} />}
                </button>
                <span className="todo-text">{item.text}</span>
                <span className="todo-by">{item.createdBy}</span>
                <button
                  type="button"
                  className="btn-icon"
                  style={{ width: 26, height: 26 }}
                  aria-label="削除"
                  onClick={() => socket.emit('study:todo-delete', { id: item.id })}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="study-right">
        <div className="notes-card">
          <div className="panel-header">
            <h3>
              <FileText size={16} color="var(--accent)" />
              共有メモ（リアルタイム同期）
            </h3>
            <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              {localNotes.length} 文字
            </span>
          </div>
          <textarea
            id="textarea-shared-notes"
            className="notes-textarea"
            placeholder="勉強ノート・議事録・リンク集などを自由に書き込めます…"
            value={localNotes}
            onChange={handleNotesChange}
          />
        </div>
      </div>
    </div>
  );
}
