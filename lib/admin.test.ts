import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emailList, isAdminEmail, validateTrack } from './admin.ts';

test('emailList limpia espacios, mayúsculas y basura', () => {
  assert.deepEqual(emailList(' A@b.com, ,c@D.es,nada'), ['a@b.com', 'c@d.es']);
  assert.deepEqual(emailList(undefined), []);
});

test('isAdminEmail', () => {
  assert.equal(isAdminEmail('A@B.com', 'x@y.com, a@b.com'), true);
  assert.equal(isAdminEmail('z@b.com', 'a@b.com'), false);
  assert.equal(isAdminEmail(undefined, 'a@b.com'), false);
  assert.equal(isAdminEmail('a@b.com', undefined), false);
});

test('validateTrack', () => {
  assert.deepEqual(validateTrack({ style: 'chill', title: ' Hola ', contentType: 'audio/mpeg', size: 10 }), { ext: 'mp3', title: 'Hola' });
  assert.ok('error' in validateTrack({ style: 'rock', title: 'x', contentType: 'audio/mpeg', size: 10 }));
  assert.ok('error' in validateTrack({ style: 'chill', title: '  ', contentType: 'audio/mpeg', size: 10 }));
  assert.ok('error' in validateTrack({ style: 'chill', title: 'x', contentType: 'video/mp4', size: 10 }));
  assert.ok('error' in validateTrack({ style: 'chill', title: 'x', contentType: 'audio/wav', size: 60 * 1024 * 1024 }));
});
