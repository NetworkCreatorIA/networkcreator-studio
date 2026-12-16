import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cheer, coveredStreak, perDay } from './progress.ts';
import { localToUtc } from './schedule.ts';

const at = (date: string, h = 12) => localToUtc(date, h * 60).toISOString();

test('perDay: cuenta por día local y no cuenta los fallidos ni los que se montan', () => {
  const rows = [
    { created_at: at('2026-12-16'), status: 'ready', scheduled_for: null },
    { created_at: at('2026-12-16', 23.9), status: 'scheduled', scheduled_for: null },
    { created_at: at('2026-12-15'), status: 'failed', scheduled_for: null },
    { created_at: at('2026-12-14'), status: 'rendering', scheduled_for: null },
  ];
  const d = perDay(rows, '2026-12-16', 3);
  assert.deepEqual(d, [
    { date: '2026-12-14', count: 0 },
    { date: '2026-12-15', count: 0 },
    { date: '2026-12-16', count: 2 },
  ]);
});

test('coveredStreak: días seguidos con vídeos desde hoy', () => {
  const rows = ['2026-12-16', '2026-12-17', '2026-12-19'].map((d) => ({ created_at: at(d), status: 'scheduled', scheduled_for: at(d) }));
  assert.equal(coveredStreak(rows, '2026-12-16'), 2);
  assert.equal(coveredStreak(rows, '2026-12-18'), 0);
});

test('cheer: felicita la mejora y anima sin datos', () => {
  assert.match(cheer({ week: 20, prevWeek: 10, total: 30, streak: 0 }).title, /\+100 %/);
  assert.match(cheer({ week: 10, prevWeek: 0, total: 10, streak: 0 }).title, /arranque/);
  assert.match(cheer({ week: 0, prevWeek: 0, total: 0, streak: 0 }).title, /empieza/);
  assert.match(cheer({ week: 5, prevWeek: 10, total: 40, streak: 9 }).title, /9 días/);
});
