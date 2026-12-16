import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daySlots, interleaveByClip, localDate, localToUtc } from './schedule.ts';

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
