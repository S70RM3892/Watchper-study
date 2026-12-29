import { addDays, dayKey, daysBetween } from './dates.js';

// Common test: first Saturday from January 13. Kyoto University's first-round exam: February 25.
export function examDates(year) {
  const jan13 = new Date(year, 0, 13);
  return {
    common: addDays(dayKey(jan13), (6 - jan13.getDay() + 7) % 7),
    kyoto: `${year}-02-25`,
  };
}

// The exam season that is still ahead
export function nextExamYear(today = dayKey()) {
  const year = Number(today.slice(0, 4));
  return today <= `${year}-02-26` ? year : year + 1;
}

export function examCountdown(year, today = dayKey()) {
  const { common, kyoto } = examDates(year);
  return [
    { id: 'common', label: '共通テスト', date: common, days: daysBetween(today, common) },
    { id: 'kyoto', label: '京大二次', date: kyoto, days: daysBetween(today, kyoto) },
  ].filter((e) => e.days >= 0);
}

// Real exam lengths in minutes. `subject` is the study log subject, where there is just one.
export const KYOTO_EXAMS = [
  { name: '数学', min: 150, subject: '数学' },
  { name: '理科', min: 180 },
  { name: '英語', min: 120, subject: '英語' },
  { name: '国語', min: 90, subject: '国語' },
];
export const COMMON_EXAMS = [
  { name: '国語', min: 90, subject: '国語' },
  { name: '英語R', min: 80, subject: '英語' },
  { name: '英語L', min: 30, subject: '英語' },
  { name: '数学①', min: 70, subject: '数学' },
  { name: '数学②', min: 70, subject: '数学' },
  { name: '理科1科目', min: 60 },
  { name: '地歴公民1科目', min: 60, subject: '地歴公民' },
  { name: '情報Ⅰ', min: 60, subject: '情報' },
];

// Seconds left at which to warn during a past-exam session
const ALERTS_SEC = [30 * 60, 10 * 60, 5 * 60];

export function dueExamAlert(durationSec, before, after) {
  return ALERTS_SEC.find((at) => durationSec > at * 1.5 && before > at && after <= at) ?? null;
}
