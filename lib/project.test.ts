import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanTitle, projectName, projectStage } from './project.ts';

test('nombre por defecto: Proyecto día N', () => {
  assert.equal(projectName(null, 3), 'Proyecto día 3');
  assert.equal(projectName('  ', 1), 'Proyecto día 1');
  assert.equal(projectName('Gimnasio lunes', 1), 'Gimnasio lunes');
});

test('cleanTitle recorta espacios y largo', () => {
  assert.equal(cleanTitle('  Día   1  '), 'Día 1');
  assert.equal(cleanTitle('   '), null);
  assert.equal(cleanTitle('x'.repeat(80))!.length, 60);
});

test('projectStage: del análisis a la revisión y la programación', () => {
  const c = (status: string, kind = 'broll') => ({ status, kind });
  const n = (o: Partial<Record<'ready' | 'working' | 'scheduled' | 'published' | 'failed', number>>) =>
    ({ ready: 0, working: 0, scheduled: 0, published: 0, failed: 0, ...o });
  assert.equal(projectStage(c('processing')), 'analyzing');
  assert.equal(projectStage(c('ready', 'unknown')), 'classify');
  assert.equal(projectStage(c('ready')), 'creating');
  assert.equal(projectStage(c('ready'), n({ ready: 4, working: 6 })), 'rendering');
  assert.equal(projectStage(c('ready'), n({ ready: 10 })), 'review');
  assert.equal(projectStage(c('ready'), n({ ready: 2, scheduled: 8 })), 'review');
  assert.equal(projectStage(c('ready'), n({ scheduled: 10 })), 'scheduled');
  assert.equal(projectStage(c('ready'), n({ published: 10 })), 'published');
});
