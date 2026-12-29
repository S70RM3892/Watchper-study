import { useEffect, useState } from 'react';

// Seconds left on the shared timer, ticking locally between server updates
export function useCountdown(timer) {
  const [left, setLeft] = useState(timer.remainingSec);

  useEffect(() => {
    setLeft(timer.remainingSec);
    if (!timer.running) return undefined;
    const receivedAt = Date.now();
    const interval = setInterval(() => {
      setLeft(Math.max(0, Math.round(timer.remainingSec - (Date.now() - receivedAt) / 1000)));
    }, 250);
    return () => clearInterval(interval);
  }, [timer]);

  return left;
}
