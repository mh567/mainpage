import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const digest = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
const version = 'v1';
const origin = 'https://emolu.cn/media/';

// Published before v1 sidecars existed. Only accept these exact source and output pairs.
const initial: Record<string, string> = {
  '1795617463758-1711315c.live.heic.jpg': 'v1 edb78b2c31abe5529662adec14119108f29315ada3aa2075a2162310c2c1ae76 4fa1e2a7b7cf15933572b6ece4a110101d541d989c473b99563fca62be919092',
  'thumb-media~1795617463758-1711315c.live.heic.webp': 'v1 edb78b2c31abe5529662adec14119108f29315ada3aa2075a2162310c2c1ae76 d02c2d6a265eff2b911fe152fa9c52238b1bf1303c5efb42ede80c7c1db21a79',
  '1795617463758-1711315c.live.mp4': 'v1 ca514d7b9d3c85789c139140a50a713e3fd167220cc9d6637ed18b69571afbf5 da0e4cd8c1eab0f966e5eff346abc845917dad1c4a4cc7ed1b6d569b3d176b97',
};

async function download(file: string) {
  const response = await fetch(origin + encodeURIComponent(file), {
    redirect: 'error', signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(file + ' HTTP ' + response.status);
  return new Uint8Array(await response.arrayBuffer());
}

export async function reuseMedia(file: string, source: string, get = download) {
  const key = version + ' ' + source + ' ';
  let stamp: string;
  try {
    stamp = new TextDecoder().decode(await get(file + '.sha256')).trim();
  } catch (error) {
    if (!Object.hasOwn(initial, file)) throw error;
    stamp = initial[file];
  }
  if (!stamp.startsWith(key)) throw new Error('原件或转换版本已变化');
  const data = await get(file);
  if (key + digest(data) !== stamp) throw new Error('产物校验失败');
  return data;
}

export async function publishedMedia(file: string, source: string, render: () => Promise<Response>) {
  const hash = digest(await readFile(source));
  let data: Uint8Array;
  try {
    data = await reuseMedia(file, hash);
    console.log('复用已发布媒体', file);
  } catch (error) {
    if (process.env.MEDIA_BUILD === 'linux') {
      await writeFile('.needs-macos', file);
      throw new Error('需要 macOS 转换 ' + file, { cause: error });
    }
    data = new Uint8Array(await (await render()).arrayBuffer());
  }
  await mkdir('dist/media', { recursive: true });
  await writeFile(join('dist/media', file + '.sha256'), version + ' ' + hash + ' ' + digest(data));
  const type = file.endsWith('.mp4') ? 'video/mp4' : file.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
  return new Response(new Uint8Array(data), { headers: { 'Content-Type': type } });
}
