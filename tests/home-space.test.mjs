import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import sharp from 'sharp';

const read = path => readFileSync(new URL('../dist/' + path, import.meta.url));
const home = read('index.html').toString();

test('the project list precedes the feed, and the cover and small avatar are discoverable in HTML', () => {
  assert.match(home, /<aside class="projects".*id="short-notes"/s);
  assert.match(home, /<img class="cover" src="\/space-cover\.svg\?v=[a-f0-9]+"[^>]*fetchpriority="high"/);
  assert.match(home, /<img class="avatar-img" src="\/avatar\.webp\?v=[a-f0-9]+"/);
  assert.ok(read('avatar.webp').length < read('avatar.png').length);
  assert.ok((home.match(/<article class="note"/g) ?? []).length <= 20);
});

test('live still has reserved dimensions, two real WebP choices and a video with no initial source', async () => {
  const page = read('notes/2026-11-25-mac-app-ireader/index.html').toString();
  const link = page.match(/<a [^>]*data-media-preview[^>]*>\s*<img[^>]*>/)?.[0];
  assert.ok(link);
  assert.match(link, /width="\d+" height="\d+"/);
  const sources = [...link.matchAll(/data-(?:small|large)="\/(media\/view-[a-f0-9]+-\d+\.webp)"/g)];
  assert.equal(sources.length, 2);
  for (const [, path] of sources) {
    const meta = await sharp(read(path)).metadata();
    assert.equal(meta.format, 'webp');
    assert.ok(path.endsWith('-' + meta.width + '.webp'));
  }
  const video = page.match(/<video[^>]*>/)?.[0];
  assert.match(video, /preload="none"/);
  assert.doesNotMatch(video, /\b(?:src|autoplay)=/);
});

test('non-home stylesheets resolve to built assets', () => {
  for (const path of ['inkbuddy/index.html', 'notes/2026-11-25-mac-app-ireader/index.html', 'admin/index.html']) {
    const styles = [...read(path).toString().matchAll(/<link rel="stylesheet" href="\/([^"]+)"/g)];
    assert.ok(styles.length, path);
    for (const [, file] of styles) assert.ok(read(file).length);
  }
});
