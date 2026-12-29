import { test } from 'node:test';
import assert from 'node:assert/strict';
import { examCountdown, examDates, dueExamAlert, nextExamYear } from '../src/utils/exam.js';
import { bedtimeStatus, bedtimeWarning } from '../src/utils/bedtime.js';
import { createMistake, isDue, reviewMistake } from '../src/utils/mistakes.js';
import { mergeLogs, mergeMistakes } from '../src/utils/backup.js';
import { decodeMuLaw, encodeMuLaw, FRAME_SAMPLES } from '../src/utils/voiceRelay.js';

test('exam dates follow the official rule and the countdown drops past exams', () => {
  // 2025: Jan 18, 2026: Jan 17, 2027: Jan 16
  assert.deepEqual([2025, 2026, 2027].map((y) => examDates(y).common), ['2025-01-18', '2026-01-17', '2027-01-16']);
  assert.deepEqual(examCountdown(2027, '2026-12-29').map((e) => e.days), [18, 58]);
  assert.deepEqual(examCountdown(2027, '2027-01-18').map((e) => e.id), ['kyoto']);
  assert.equal(nextExamYear('2026-12-29'), 2027);
  assert.equal(nextExamYear('2027-02-25'), 2027);
  assert.equal(nextExamYear('2027-02-27'), 2028);
});

test('past-exam warnings fire once when their mark is crossed', () => {
  assert.equal(dueExamAlert(9000, 1801, 1800), 1800);
  assert.equal(dueExamAlert(9000, 1800, 1799), null);
  assert.equal(dueExamAlert(1800, 1801, 1800), null); // the timer has only just started
  assert.equal(dueExamAlert(9000, 1000, 200), 600); // a tab that slept still gets one warning
});

test('bedtime works across midnight', () => {
  const at = (h, m) => new Date(2027, 0, 5, h, m);
  assert.equal(bedtimeStatus('23:00', at(22, 0)).phase, 'soon');
  assert.equal(bedtimeStatus('23:00', at(21, 59)).phase, 'day');
  assert.equal(bedtimeStatus('23:00', at(1, 30)).phase, 'night');
  assert.equal(bedtimeStatus('23:00', at(4, 0)).phase, 'day');
  assert.equal(bedtimeStatus('00:30', at(23, 45)).minutesLeft, 45);
  assert.equal(bedtimeWarning('23:00', 1500, at(22, 0)), null);
  assert.match(bedtimeWarning('23:00', 9000, at(21, 30)), /0:00/);
  assert.match(bedtimeWarning('23:00', 60, at(23, 10)), /過ぎています/);
});

test('mistakes come back at growing intervals and restart when not solved', () => {
  let item = createMistake({ id: 'a', subject: '数学', text: '第3問' }, '2026-12-30');
  assert.equal(item.due, '2026-12-31');
  assert.equal(isDue(item, '2026-12-30'), false);
  const dues = [];
  for (let i = 0; i < 5; i += 1) {
    item = reviewMistake(item, true, item.due);
    dues.push(item.due);
  }
  assert.deepEqual(dues.slice(0, 4), ['2027-01-03', '2027-01-10', '2027-01-24', '2027-02-23']);
  assert.equal(item.done, true);
  assert.equal(isDue(item, '2028-01-01'), false);
  assert.deepEqual(
    (({ stage, due }) => ({ stage, due }))(reviewMistake({ ...item, stage: 3, done: false }, false, '2027-02-01')),
    { stage: 0, due: '2027-02-02' }
  );
});

test('restoring a backup never lowers or duplicates records', () => {
  assert.deepEqual(
    mergeLogs({ '2027-01-01': { 数学: 100 } }, { '2027-01-01': { 数学: 60, 英語: 5 }, bad: { 数学: 1 }, '2027-01-02': { 数学: 'x' } }),
    { '2027-01-01': { 数学: 100, 英語: 5 }, '2027-01-02': {} }
  );
  const m = (id, updatedAt) => ({ id, subject: '数学', text: 't', stage: 0, due: '2027-01-01', updatedAt });
  const merged = mergeMistakes([m('a', 5)], [m('a', 3), m('b', 1), { id: 'c' }, null]);
  assert.deepEqual(merged.map((x) => [x.id, x.updatedAt]), [['a', 5], ['b', 1]]);
});

test('relayed voice survives mu-law with little error', () => {
  const samples = Float32Array.from({ length: FRAME_SAMPLES }, (_, i) => Math.sin(i / 5) * (i / FRAME_SAMPLES));
  const bytes = encodeMuLaw(samples);
  assert.equal(bytes.length, FRAME_SAMPLES);
  decodeMuLaw(bytes).forEach((v, i) => {
    assert.ok(Math.abs(v - samples[i]) < 0.001 + Math.abs(samples[i]) * 0.04, `${i}: ${v} / ${samples[i]}`);
  });
  assert.equal(Math.abs(decodeMuLaw(encodeMuLaw([0]))[0]), 0);
});
