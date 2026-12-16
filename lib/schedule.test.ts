import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, daySlots, interleaveByClip, localDate, localToUtc, planAhead } from './schedule.ts';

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

const items = (clips: string[], per: number) => clips.flatMap((c) => Array.from({ length: per }, (_, i) => ({ id: `${c}${i}`, clip_id: c })));

test('addDays cruza meses y años', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-28', 2), '2026-03-30');
});

test('planAhead: 3 clips (30 vídeos) con 10/día → 3 días llenos, sin repetir clip seguido', () => {
  const now = localToUtc('2026-12-16', 6 * 60); // 6:00 de Madrid: hoy cuenta entero
  const plan = planAhead({ ready: items(['a', 'b', 'c'], 10), taken: [], dailyLimit: 10, now });
  assert.equal(plan.length, 30);
  const byDay = new Map<string, typeof plan>();
  for (const p of plan) byDay.set(localDate(p.at), [...(byDay.get(localDate(p.at)) ?? []), p]);
  assert.deepEqual([...byDay.keys()], ['2026-12-16', '2026-12-17', '2026-12-18']);
  for (const day of byDay.values()) {
    assert.equal(day.length, 10);
    for (let i = 1; i < day.length; i++) assert.notEqual(day[i].item.clip_id, day[i - 1].item.clip_id);
  }
  assert.equal(new Set(plan.map((p) => p.at.getTime())).size, 30);
});

test('planAhead: hoy solo usa horas que no han pasado y respeta lo ya programado', () => {
  const now = localToUtc('2026-12-16', 15 * 60); // 15:00
  const taken = [daySlots('2026-12-16', 10)[9].getTime()]; // las 21:00 ya ocupadas
  const plan = planAhead({ ready: items(['a'], 12), taken, dailyLimit: 10, now });
  const today = plan.filter((p) => localDate(p.at) === '2026-12-16');
  assert.ok(today.every((p) => p.at.getTime() > now.getTime() && !taken.includes(p.at.getTime())));
  assert.equal(today.length, 4); // 15:40, 17:00, 18:20, 19:40 (21:00 ya estaba)
  assert.equal(plan.length, 12); // el resto, mañana
  assert.equal(plan.filter((p) => localDate(p.at) === '2026-12-17').length, 8);
});

test('planAhead: sin plan no programa nada', () => {
  assert.deepEqual(planAhead({ ready: items(['a'], 3), taken: [], dailyLimit: 0, now: new Date() }), []);
});
