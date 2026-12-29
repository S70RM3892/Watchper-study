import { addDays, dayKey } from './dates.js';

// Days until the next try after each success
export const REVIEW_DAYS = [1, 3, 7, 14, 30];

export function createMistake({ id, subject, text }, today = dayKey()) {
  return { id, subject, text, stage: 0, due: addDays(today, REVIEW_DAYS[0]), done: false, updatedAt: Date.now() };
}

// Solved: wait longer next time, and retire it after the last step. Not solved: start over.
export function reviewMistake(item, solved, today = dayKey()) {
  const stage = solved ? item.stage + 1 : 0;
  const done = stage >= REVIEW_DAYS.length;
  return {
    ...item,
    stage,
    done,
    due: done ? today : addDays(today, REVIEW_DAYS[stage]),
    updatedAt: Date.now(),
  };
}

export const isDue = (item, today = dayKey()) => !item.done && item.due <= today;
