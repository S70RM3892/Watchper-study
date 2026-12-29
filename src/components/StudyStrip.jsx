import React from 'react';
import { CalendarDays, Moon, Target } from 'lucide-react';
import { examCountdown, nextExamYear } from '../utils/exam.js';
import { bedtimeStatus } from '../utils/bedtime.js';
import { dayKey } from '../utils/dates.js';
import { useNow } from '../hooks/useNow.js';

const formatDate = (key) => `${Number(key.slice(5, 7))}/${Number(key.slice(8))}`;

function bedtimeText({ phase, minutesLeft }) {
  if (phase === 'night') return '就寝時刻を過ぎています';
  const h = Math.floor(minutesLeft / 60);
  return `就寝まで${h > 0 ? `${h}時間` : ''}${minutesLeft % 60}分`;
}

export default function StudyStrip({ settings, goal, onGoalChange, onOpenSettings }) {
  const now = useNow();
  const today = dayKey(now);
  const exams = examCountdown(settings.examYear || nextExamYear(today), today);
  const bed = settings.bedtimeOn ? bedtimeStatus(settings.bedtime, now) : null;

  return (
    <section className="study-strip" aria-label="今日の予定">
      <button type="button" className="strip-exams" title="受験年度を変える" onClick={onOpenSettings}>
        <CalendarDays size={18} color="var(--accent)" />
        {exams.map((e) => (
          <span key={e.id} className="strip-exam">
            <span>
              {e.label} {formatDate(e.date)}
            </span>
            <strong>{e.days === 0 ? '今日' : `あと${e.days}日`}</strong>
          </span>
        ))}
        {exams.length === 0 && <span>受験年度を設定</span>}
      </button>

      <label className="strip-goal">
        <Target size={18} color="var(--accent)" />
        <input
          id="input-goal"
          className="input"
          type="text"
          maxLength={60}
          placeholder="今日の目標（全員に公開）"
          aria-label="今日の目標（全員に見えます）"
          value={goal}
          onChange={(e) => onGoalChange(e.target.value)}
        />
      </label>

      {bed && (
        <button
          type="button"
          className={`strip-bed ${bed.phase}`}
          title="就寝時刻を変える"
          onClick={onOpenSettings}
        >
          <Moon size={16} />
          {bedtimeText(bed)}
        </button>
      )}
    </section>
  );
}
