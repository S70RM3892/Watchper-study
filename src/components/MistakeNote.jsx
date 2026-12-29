import React, { useState } from 'react';
import { Check, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { SUBJECTS } from '../hooks/useStudyLog.js';
import { createMistake, isDue, REVIEW_DAYS, reviewMistake } from '../utils/mistakes.js';
import { randomToken } from '../utils/helpers.js';

const MAX_ITEMS = 1000;
const formatDue = (key) => `${Number(key.slice(5, 7))}/${Number(key.slice(8))}`;

// Problems to solve again, at growing intervals. Personal: stays on this device.
export default function MistakeNote({ items, today, subject, onChange }) {
  const [text, setText] = useState('');
  const open = items.filter((m) => !m.done);
  const due = open.filter((m) => isDue(m, today));
  const later = open.filter((m) => !isDue(m, today)).sort((a, b) => a.due.localeCompare(b.due));

  const handleAdd = (e) => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean || items.length >= MAX_ITEMS) return;
    onChange((prev) => [createMistake({ id: randomToken(12), subject, text: clean }, today), ...prev]);
    setText('');
  };
  const review = (item, solved) =>
    onChange((prev) => prev.map((m) => (m.id === item.id ? reviewMistake(m, solved, today) : m)));
  const remove = (item) => {
    if (window.confirm(`「${item.text}」を消します。元に戻せません。`)) {
      onChange((prev) => prev.filter((m) => m.id !== item.id));
    }
  };

  const row = (item, isToday) => (
    <li key={item.id} className="mistake-item">
      <span className="mistake-subject">{item.subject}</span>
      <span className="mistake-text">{item.text}</span>
      {isToday ? (
        <span className="mistake-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => review(item, true)}>
            <Check size={14} />
            解けた
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => review(item, false)}>
            <RotateCcw size={14} />
            まだ
          </button>
        </span>
      ) : (
        <span className="mistake-due">次 {formatDue(item.due)}</span>
      )}
      <button type="button" className="btn-icon" aria-label="削除" onClick={() => remove(item)}>
        <Trash2 size={14} />
      </button>
    </li>
  );

  return (
    <div className="mistakes">
      <form className="todo-form" onSubmit={handleAdd}>
        <input
          id="input-mistake"
          className="input"
          type="text"
          maxLength={200}
          placeholder={`${SUBJECTS.includes(subject) ? subject : ''}で間違えた問題（例: 2024 第3問 場合分け漏れ）`}
          aria-label="間違えた問題"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="btn btn-primary btn-icon" aria-label="間違いを追加">
          <Plus size={16} />
        </button>
      </form>
      {due.length > 0 && (
        <>
          <h4>今日解き直す（{due.length}問）</h4>
          <ul>{due.map((m) => row(m, true))}</ul>
        </>
      )}
      {later.length > 0 && (
        <>
          <h4>予定（{later.length}問）</h4>
          <ul>{later.map((m) => row(m, false))}</ul>
        </>
      )}
      <p className="log-note">
        「解けた」たびに{REVIEW_DAYS.join('・')}日後と間隔をあけて出し直し、「まだ」なら翌日からやり直し。
        {items.length > open.length && `克服済み ${items.length - open.length}問。`}記録はこの端末のみ。
      </p>
    </div>
  );
}
