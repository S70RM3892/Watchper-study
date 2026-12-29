import React from 'react';
import { Check, Mic, Play } from 'lucide-react';

const FACES = ['#fbbf24', '#38bdf8', '#34d399'];

// Decorative picture of a room, drawn with the app's own styles
export default function LobbyPreview() {
  return (
    <div className="lobby-preview" aria-hidden="true">
      <div className="pv-window">
        <div className="pv-rail">
          <i data-mode="watch" />
          <i data-mode="screen" />
          <i data-mode="board" />
          <i data-mode="study" />
          <i data-mode="play" />
        </div>
        <div className="pv-main">
          <div className="pv-video">
            <span className="pv-play">
              <Play size={24} fill="currentColor" />
            </span>
            <span className="pv-progress" />
          </div>
          <div className="pv-call">
            {FACES.map((color, i) => (
              <span key={color} className={`pv-face ${i === 1 ? 'speaking' : ''}`} style={{ background: color }} />
            ))}
            <span className="pv-mic">
              <Mic size={14} />
            </span>
          </div>
        </div>
      </div>

      <div className="pv-timer" data-mode="study">
        <svg viewBox="0 0 80 80" width="80" height="80">
          <circle cx="40" cy="40" r="33" className="timer-ring-track" />
          <circle cx="40" cy="40" r="33" className="timer-ring-value" pathLength="100" strokeDasharray="68 100" />
        </svg>
        <b>25:00</b>
      </div>

      <div className="pv-todo">
        <span>
          <i className="done">
            <Check size={11} strokeWidth={3.5} />
          </i>
          <s />
        </span>
        <span>
          <i />
          <s />
        </span>
      </div>

      <div className="pv-bubble">ここ、どう解いた？</div>
    </div>
  );
}
