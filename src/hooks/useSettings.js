import { useCallback, useMemo } from 'react';
import { SETTINGS_KEY } from '../utils/backup.js';
import { useStored } from './useStored.js';

const DEFAULTS = {
  examYear: null, // null: the next season
  bedtimeOn: true,
  bedtime: '23:00',
  examAlerts: true,
  keepAwake: true,
  notify: false,
  shareStudy: false,
};

export function useSettings() {
  const [saved, update] = useStored(SETTINGS_KEY, {});
  const settings = useMemo(() => ({ ...DEFAULTS, ...saved }), [saved]);
  const change = useCallback((patch) => update((prev) => ({ ...prev, ...patch })), [update]);
  return [settings, change];
}
