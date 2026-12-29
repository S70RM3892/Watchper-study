import { useEffect, useRef } from 'react';

const TYPING = 'input:not([type="range"], [type="checkbox"]), textarea, select, dialog, [contenteditable="true"]';
const isTyping = (el) => Boolean(el?.closest?.(TYPING));

// Single-key shortcuts, plus "hold V to talk". Matches physical keys, so an active IME is no problem.
export function useShortcuts(handlers) {
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    let talking = false;
    const stopTalking = () => {
      if (!talking) return;
      talking = false;
      ref.current.onTalk(false);
    };
    const onKeyDown = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.repeat || isTyping(e.target)) return;
      const { onMute, onDeafen, onSidebar, onChat, onHelp, onTalk } = ref.current;
      if (e.code === 'KeyV') {
        talking = onTalk(true);
        return;
      }
      const action = e.key === '?' ? onHelp : { KeyM: onMute, KeyD: onDeafen, KeyB: onSidebar, Slash: onChat }[e.code];
      if (!action) return;
      e.preventDefault();
      action();
    };
    const onKeyUp = (e) => e.code === 'KeyV' && stopTalking();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', stopTalking);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', stopTalking);
    };
  }, []);
}
