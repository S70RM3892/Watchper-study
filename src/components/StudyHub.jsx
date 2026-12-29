import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Plus,
  Trash2,
  Check,
  FileText,
  CheckSquare,
  Lock,
  Unlock,
  BookOpen,
  NotebookPen,
} from 'lucide-react';
import { formatDuration, formatStudyTime } from '../utils/helpers.js';
import { bedtimeWarning } from '../utils/bedtime.js';
import { dayKey } from '../utils/dates.js';
import { COMMON_EXAMS, KYOTO_EXAMS } from '../utils/exam.js';
import { isDue } from '../utils/mistakes.js';
import { MISTAKES_KEY } from '../utils/backup.js';
import { useStored } from '../hooks/useStored.js';
import MistakeNote from './MistakeNote.jsx';
import StudyStrip from './StudyStrip.jsx';
import WeekChart from './WeekChart.jsx';
import { SUBJECTS } from '../hooks/useStudyLog.js';

const MODE_LABELS = {
  focus: '集中タイム',
  short: '小休憩',
  long: '長休憩',
  custom: '演習タイム',
};

const NO_MISTAKES = [];

export default function StudyHub({
  socket,
  study,
  timeLeft,
  studyLog,
  settings,
  goal,
  onGoalChange,
  onChangeSettings,
  onOpenSettings,
  onLocalNotes,
}) {
  const { timer, focusLock } = study;
  const notes = study?.notes || '';
  const todos = study?.todos || [];

  const [mistakes, changeMistakes] = useStored(MISTAKES_KEY, NO_MISTAKES);
  const [noteTab, setNoteTab] = useState('notes');
  const today = dayKey();
  const dueCount = mistakes.filter((m) => isDue(m, today)).length;

  const [customMin, setCustomMin] = useState('');
  const [todoInput, setTodoInput] = useState('');
  const [localNotes, setLocalNotes] = useState(notes);
  const notesTimeoutRef = useRef(null);
  const unsentNotesRef = useRef(null);
  const localEditingRef = useRef(false);
  const composingRef = useRef(false);

  // Sync incoming notes when not actively typing
  useEffect(() => {
    if (!localEditingRef.current) {
      setLocalNotes(notes);
    }
  }, [notes]);

  const flushNotesRef = useRef(null);
  flushNotesRef.current = () => {
    clearTimeout(notesTimeoutRef.current);
    if (unsentNotesRef.current === null) return;
    const val = unsentNotesRef.current;
    unsentNotesRef.current = null;
    localEditingRef.current = false;
    onLocalNotes(val);
    socket.emit('study:notes-update', { notes: val });
  };

  // Do not lose the last keystrokes when switching to another tab
  useEffect(() => () => flushNotesRef.current(), []);

  const scheduleNotesFlush = () => {
    clearTimeout(notesTimeoutRef.current);
    // Wait for the IME: replacing the text during a conversion would break it
    if (composingRef.current) return;
    notesTimeoutRef.current = setTimeout(() => flushNotesRef.current(), 220);
  };

  const handleNotesChange = (e) => {
    setLocalNotes(e.target.value);
    localEditingRef.current = true;
    unsentNotesRef.current = e.target.value;
    scheduleNotesFlush();
  };

  const handleCustomTimer = (e) => {
    e.preventDefault();
    const min = Number(customMin);
    if (!(min >= 1 && min <= 180)) return;
    setCustomTimer(min);
    setCustomMin('');
  };

  const setCustomTimer = (min, label = '') =>
    socket.emit('study:timer-action', {
      action: 'preset',
      mode: 'custom',
      durationSec: min * 60,
      label,
    });

  const setExam = (group, { name, min, subject }) => {
    setCustomTimer(min, `${group} ${name}`);
    if (subject) studyLog.setSubject(subject);
  };

  const handleToggleTimer = () => {
    const studying = timer.mode === 'focus' || timer.mode === 'custom';
    if (!timer.running && studying && settings.bedtimeOn) {
      const warning = bedtimeWarning(settings.bedtime, timeLeft || timer.durationSec);
      if (warning && !window.confirm(`${warning}\n\nそれでも始めますか？`)) return;
    }
    socket.emit('study:timer-action', { action: timer.running ? 'pause' : 'start' });
  };

  const handleAddTodo = (e) => {
    e.preventDefault();
    const clean = todoInput.trim();
    if (!clean) return;
    socket.emit('study:todo-add', { text: clean });
    setTodoInput('');
  };

  const progress = timer.durationSec > 0 ? timeLeft / timer.durationSec : 0;
  const radius = 84;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - Math.min(1, Math.max(0, progress)));

  return (
    <div className="study-layout">
      <StudyStrip
        settings={settings}
        goal={goal}
        onGoalChange={onGoalChange}
        onOpenSettings={onOpenSettings}
      />

      <div className="study-left">
        <div className={`timer-card ${timer.mode === 'short' || timer.mode === 'long' ? 'break' : ''}`}>
          <div className="timer-presets">
            <button
              type="button"
              className={`timer-preset-btn ${timer.mode === 'focus' ? 'active' : ''}`}
              disabled={timer.running}
              onClick={() => socket.emit('study:timer-action', { action: 'preset', mode: 'focus' })}
            >
              集中 25分
            </button>
            <button
              type="button"
              className={`timer-preset-btn ${timer.mode === 'short' ? 'active' : ''}`}
              disabled={timer.running}
              onClick={() => socket.emit('study:timer-action', { action: 'preset', mode: 'short' })}
            >
              休憩 5分
            </button>
            <button
              type="button"
              className={`timer-preset-btn ${timer.mode === 'long' ? 'active' : ''}`}
              disabled={timer.running}
              onClick={() => socket.emit('study:timer-action', { action: 'preset', mode: 'long' })}
            >
              長休 15分
            </button>
          </div>

          <div className="timer-exam">
            <span className="timer-exam-label">過去問（京大 工学部の本番時間）</span>
            {KYOTO_EXAMS.map((exam) => (
              <button
                key={exam.name}
                type="button"
                className={`timer-preset-btn ${timer.label === `京大 ${exam.name}` ? 'active' : ''}`}
                disabled={timer.running}
                onClick={() => setExam('京大', exam)}
              >
                {exam.name}
                <small>{exam.min}分</small>
              </button>
            ))}
            <select
              id="select-common-exam"
              className="input"
              aria-label="共通テストの科目"
              disabled={timer.running}
              value={timer.label?.startsWith('共テ ') ? timer.label.slice(3) : ''}
              onChange={(e) => setExam('共テ', COMMON_EXAMS.find((x) => x.name === e.target.value))}
            >
              <option value="" disabled>
                共通テスト
              </option>
              {COMMON_EXAMS.map((exam) => (
                <option key={exam.name} value={exam.name}>
                  {exam.name} {exam.min}分
                </option>
              ))}
            </select>
            <form onSubmit={handleCustomTimer}>
              <input
                id="input-custom-min"
                className="input"
                type="number"
                min={1}
                max={180}
                placeholder="分"
                aria-label="任意の分数（1〜180）"
                disabled={timer.running}
                value={customMin}
                onChange={(e) => setCustomMin(e.target.value)}
              />
              <button type="submit" className="btn btn-secondary btn-sm" disabled={timer.running || !customMin}>
                設定
              </button>
            </form>
          </div>

          <div className="timer-ring-wrap">
            <svg width="196" height="196" viewBox="0 0 196 196">
              <circle
                cx="98"
                cy="98"
                r={radius}
                fill="none"
                className="timer-ring-track"
                strokeWidth="9"
              />
              <circle
                cx="98"
                cy="98"
                r={radius}
                fill="none"
                className="timer-ring-value"
                strokeWidth="9"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                style={{ transition: 'stroke-dashoffset 0.25s linear' }}
              />
            </svg>
            <div className="timer-display">
              <span className="timer-digits">{formatDuration(timeLeft)}</span>
              <span className="timer-mode-label">
                {timer.label || MODE_LABELS[timer.mode] || '集中タイム'}
              </span>
            </div>
          </div>

          <div className="timer-actions">
            <button
              id="btn-timer-toggle"
              type="button"
              className="btn btn-primary"
              onClick={handleToggleTimer}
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
            完了セッション: <strong>{timer.completedSessions || 0}</strong> 回
          </div>

          <button
            id="btn-focus-lock"
            type="button"
            className={`focus-lock ${focusLock ? 'on' : ''}`}
            aria-pressed={focusLock}
            onClick={() => socket.emit('study:focus-lock', { enabled: !focusLock })}
          >
            {focusLock ? <Lock size={13} /> : <Unlock size={13} />}
            集中ロック {focusLock ? 'ON' : 'OFF'}
            <span>集中中はあそび・リアクション禁止</span>
          </button>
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
        <div className="log-card">
          <div className="panel-header">
            <h3>
              <BookOpen size={16} color="var(--accent)" />
              自分の勉強記録
            </h3>
            <span className="log-week">7日間 {formatStudyTime(studyLog.weekSec)}</span>
          </div>
          <div className="log-overview">
            <div className="log-total">
              今日
              <strong>{formatStudyTime(studyLog.todaySec)}</strong>
            </div>
            <WeekChart days={studyLog.week} />
          </div>
          <div className="log-subjects" role="group" aria-label="いま勉強する科目">
            {SUBJECTS.map((name) => (
              <button
                key={name}
                type="button"
                className={`log-subject ${studyLog.subject === name ? 'active' : ''}`}
                aria-pressed={studyLog.subject === name}
                onClick={() => studyLog.setSubject(name)}
              >
                {name}
                {studyLog.today[name] >= 60 && <span>{formatStudyTime(studyLog.today[name])}</span>}
              </button>
            ))}
          </div>
          <p className="log-note">
            選んだ科目に、集中・演習タイマーが動いた時間だけ加算。記録はこの端末のみ。
          </p>
          <label className="share-study">
            <input
              id="check-share-study"
              type="checkbox"
              checked={settings.shareStudy}
              onChange={(e) => onChangeSettings({ shareStudy: e.target.checked })}
            />
            今日の合計と科目をメンバー欄で見せ合う
          </label>
        </div>

        <div className="notes-card">
          <div className="note-tabs" role="tablist">
            <button
              id="note-tab-notes"
              type="button"
              role="tab"
              aria-selected={noteTab === 'notes'}
              className={noteTab === 'notes' ? 'active' : ''}
              onClick={() => setNoteTab('notes')}
            >
              <FileText size={15} />
              共有メモ
            </button>
            <button
              id="note-tab-mistakes"
              type="button"
              role="tab"
              aria-selected={noteTab === 'mistakes'}
              className={noteTab === 'mistakes' ? 'active' : ''}
              onClick={() => setNoteTab('mistakes')}
            >
              <NotebookPen size={15} />
              間違いノート
              {dueCount > 0 && <span className="due-badge">今日 {dueCount}</span>}
            </button>
            {noteTab === 'notes' && <span className="hint">{localNotes.length} 文字</span>}
          </div>
          {noteTab === 'mistakes' ? (
            <MistakeNote
              items={mistakes}
              today={today}
              subject={studyLog.subject}
              onChange={changeMistakes}
            />
          ) : (
            <textarea
              id="textarea-shared-notes"
              className="notes-textarea"
              placeholder="勉強ノート・議事録・リンク集などを自由に書き込めます…"
              value={localNotes}
              maxLength={20000}
              onChange={handleNotesChange}
              onCompositionStart={() => {
                composingRef.current = true;
                localEditingRef.current = true;
              }}
              onCompositionEnd={() => {
                composingRef.current = false;
                if (unsentNotesRef.current === null) localEditingRef.current = false;
                else scheduleNotesFlush();
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
