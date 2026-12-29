import React, { useState } from 'react';
import { Moon, Sun, SunMoon } from 'lucide-react';
import { getThemeChoice, setThemeChoice } from '../utils/theme.js';

const CHOICES = {
  auto: { label: '自動', icon: SunMoon, next: 'light' },
  light: { label: 'ライト', icon: Sun, next: 'dark' },
  dark: { label: 'ダーク', icon: Moon, next: 'auto' },
};

export default function ThemeToggle() {
  const [choice, setChoice] = useState(getThemeChoice);
  const { label, icon: Icon, next } = CHOICES[choice];
  const title = `表示テーマ: ${label}（押すと${CHOICES[next].label}）`;

  return (
    <button
      id="btn-theme"
      type="button"
      className="btn-icon"
      title={title}
      aria-label={title}
      onClick={() => {
        setThemeChoice(next);
        setChoice(next);
      }}
    >
      <Icon size={19} />
    </button>
  );
}
