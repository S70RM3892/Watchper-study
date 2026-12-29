import { useCallback, useEffect, useState } from 'react';
import { readJson, writeJson } from '../utils/storage.js';
import { RESTORED_EVENT } from '../utils/backup.js';

// State kept in localStorage; reread when a backup is restored
export function useStored(key, fallback) {
  const [value, setValue] = useState(() => readJson(key, fallback));

  useEffect(() => {
    const reread = () => setValue(readJson(key, fallback));
    window.addEventListener(RESTORED_EVENT, reread);
    return () => window.removeEventListener(RESTORED_EVENT, reread);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const update = useCallback(
    (change) =>
      setValue((prev) => {
        const next = change(prev);
        writeJson(key, next);
        return next;
      }),
    [key]
  );

  return [value, update];
}
