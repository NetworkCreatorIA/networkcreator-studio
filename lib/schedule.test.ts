import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, checkPlan, daySlots, interleaveByClip, intervalSlots, localDate, localToUtc, suggestStart } from './schedule.ts';

const hhmm = (d: Date) =>
  new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);

test('10 publicaciones entre las 9:00 y las 21:00 de Madrid', () => {
  const s = daySlots('2026-12-16', 10);
  assert.equal(s.length, 10);
  assert.equal(hhmm(s[0]), '09:00');
  assert.equal(hhmm(s[9]), '21:00');
  for (let i = 1; i < s.length; i++) assert.ok(s[i] > s[i - 1]);
  assert.ok(s.every((d) => localDate(d) === '2026-12-16'));
});

test('invierno UTC+1 y verano UTC+2', () => {
  assert.equal(localToUtc('2026-12-16', 9 * 60).toISOString(), '2026-12-16T08:00:00.000Z');
  assert.equal(localToUtc('2026-07-16', 9 * 60).toISOString(), '2026-07-16T07:00:00.000Z');
});

test('día del cambio de hora (29 marzo 2026)', () => {
  const s = daySlots('2026-03-29', 2);
  assert.deepEqual(s.map(hhmm), ['09:00', '21:00']);
});

test('20 publicaciones: cada 5 min redondeado y sin repetir', () => {
  const s = daySlots('2026-12-16', 20);
  assert.equal(new Set(s.map((d) => d.getTime())).size, 20);
  assert.ok(s.every((d) => d.getUTCMinutes() % 5 === 0));
});

test('alterna clips', () => {
  const items = [
    { id: 'a1', clip_id: 'A' }, { id: 'a2', clip_id: 'A' }, { id: 'a3', clip_id: 'A' },
    { id: 'b1', clip_id: 'B' }, { id: 'c1', clip_id: 'C' },
  ];
  assert.deepEqual(interleaveByClip(items, 4).map((x) => x.id), ['a1', 'b1', 'c1', 'a2']);
  assert.equal(interleaveByClip(items, 99).length, 5);
});

test('addDays cruza meses y años', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-28', 2), '2026-03-30');
});

test('intervalSlots: 10 reels cada hora desde las 9:00 → de 9:00 a 18:00', () => {
  const s = intervalSlots('2026-12-16', 9 * 60, 60, 10);
  assert.equal(s.length, 10);
  assert.equal(hhmm(s[0]), '09:00');
  assert.equal(hhmm(s[9]), '18:00');
});

test('intervalSlots: cada 2 h pasa de medianoche (se publica mientras duermes)', () => {
  const s = intervalSlots('2026-12-16', 9 * 60, 120, 10);
  assert.equal(hhmm(s[9]), '03:00');
  assert.equal(localDate(s[9]), '2026-12-17');
});

test('checkPlan: hora pasada, choque y límite diario', () => {
  const now = localToUtc('2026-12-16', 12 * 60);
  const today = intervalSlots('2026-12-16', 9 * 60, 60, 10);
  assert.match(checkPlan({ slots: today, taken: [], dailyLimit: 10, now })!, /ya ha pasado/);
  const tomorrow = intervalSlots('2026-12-17', 9 * 60, 60, 10);
  assert.equal(checkPlan({ slots: tomorrow, taken: [], dailyLimit: 10, now }), null);
  const clash = [localToUtc('2026-12-17', 10 * 60 + 5).getTime()];
  assert.match(checkPlan({ slots: tomorrow, taken: clash, dailyLimit: 20, now })!, /10:05/);
  const other = [localToUtc('2026-12-17', 20 * 60).getTime()];
  assert.match(checkPlan({ slots: tomorrow, taken: other, dailyLimit: 10, now })!, /ya tienes 1 vídeos y tu plan permite 10/);
});

test('suggestStart: hoy si cabe, si no mañana a las 9:00; con Pro se intercala a las medias', () => {
  const early = localToUtc('2026-12-16', 7 * 60);
  assert.deepEqual(suggestStart({ taken: [], n: 10, dailyLimit: 10, now: early }), { date: '2026-12-16', startMin: 9 * 60 });
  const late = localToUtc('2026-12-16', 16 * 60 + 10);
  assert.deepEqual(suggestStart({ taken: [], n: 10, dailyLimit: 10, now: late }), { date: '2026-12-16', startMin: 16 * 60 + 30 });
  const full = intervalSlots('2026-12-17', 9 * 60, 60, 10).map((d) => d.getTime());
  const night = localToUtc('2026-12-16', 23 * 60 + 30);
  assert.deepEqual(suggestStart({ taken: full, n: 10, dailyLimit: 10, now: night }), { date: '2026-12-18', startMin: 9 * 60 });
  assert.deepEqual(suggestStart({ taken: full, n: 10, dailyLimit: 20, now: night }), { date: '2026-12-17', startMin: 9 * 60 + 30 });
  assert.equal(suggestStart({ taken: [], n: 10, dailyLimit: 0, now: early }), null);
  // Eligiendo otro día, propone su mejor hora (no la de hoy).
  assert.deepEqual(suggestStart({ taken: full, n: 10, dailyLimit: 20, now: night, from: '2026-12-17', days: 1 }), { date: '2026-12-17', startMin: 9 * 60 + 30 });
  assert.deepEqual(suggestStart({ taken: [], n: 10, dailyLimit: 10, now: late, from: '2026-12-19', days: 1 }), { date: '2026-12-19', startMin: 9 * 60 });
});
