import React from 'react';
import { formatStudyTime } from '../utils/helpers.js';

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

// Study time of the last seven days, oldest first, today last
export default function WeekChart({ days }) {
  const max = Math.max(...days.map((d) => d.sec), 3600);

  return (
    <ol className="week-chart" aria-label="直近7日間の勉強時間">
      {days.map(({ date, sec }, i) => {
        const today = i === days.length - 1;
        const text = `${date.getMonth() + 1}/${date.getDate()}（${WEEKDAYS[date.getDay()]}） ${formatStudyTime(sec)}`;
        return (
          <li key={date.getTime()} className={`week-day ${today ? 'today' : ''}`} tabIndex={0} aria-label={text}>
            <span className="week-tip" aria-hidden="true">
              {text}
            </span>
            <span className="week-track">
              {sec > 0 && <span className="week-bar" style={{ height: `${(sec / max) * 100}%` }} />}
            </span>
            <span className="week-label">{today ? '今日' : WEEKDAYS[date.getDay()]}</span>
          </li>
        );
      })}
    </ol>
  );
}
