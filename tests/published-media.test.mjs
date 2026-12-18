import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { reuseMedia } from '../src/lib/published-media.ts';

const data = Buffer.from('video');
const hash = createHash('sha256').update(data).digest('hex');
const get = async file => file.endsWith('.sha256') ? Buffer.from('v1 original ' + hash) : data;

test('reuse only a matching original and intact output', async () => {
  assert.deepEqual(await reuseMedia('live.mp4', 'original', get), data);
  await assert.rejects(reuseMedia('live.mp4', 'changed', get), /原件/);
  await assert.rejects(reuseMedia('live.mp4', 'original', async name =>
    name.endsWith('.sha256') ? get(name) : Buffer.from('bad')), /校验/);
  await assert.rejects(reuseMedia('live.mp4', 'original', async () => { throw Error('404'); }), /404/);
});
