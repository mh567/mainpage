import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection } from 'astro:content';
import { publishedMedia } from '../../lib/published-media';
import sharp from 'sharp';
import { isHeic, NOTE_MEDIA_SOURCE } from '../../lib/note-media';
import { noteMediaForBuild } from '../../lib/note-media-build';

type MediaFile = {
  source: string;
  format: 'jpeg' | 'mp4' | 'original' | 'webp';
  bytes?: { start: number; end: number };
  draftOnly?: boolean;
};

export const getStaticPaths = (async () => {
  const notes = await getCollection('notes');
  const assets = new Map<string, MediaFile>();
  for (const note of notes) {
    for (const src of note.data.images) {
      const { image, motion, range, thumbnail } = await noteMediaForBuild(src);
      const name = src.split('/').at(-1)!;
      const directory = src.startsWith('/media/') ? NOTE_MEDIA_SOURCE : 'public/uploads';
      const source = join(directory, name);
      if (thumbnail && !note.data.draft) {
        assets.set(thumbnail.slice('/media/'.length), {
          source,
          format: 'webp',
          bytes: range && { start: 0, end: range.stillEnd },
        });
      }
      if (image !== src || motion) {
        const filename = image.slice('/media/'.length);
        if (!note.data.draft || !assets.has(filename)) {
          assets.set(filename, {
            source,
            format: isHeic(name) ? 'jpeg' : 'original',
            bytes: range && { start: 0, end: range.stillEnd },
            draftOnly: note.data.draft,
          });
        }
      }
      if (motion && !note.data.draft) {
        const filename = motion.slice('/media/'.length);
        assets.set(filename, {
          source: range ? source : join(NOTE_MEDIA_SOURCE, filename.replace(/\.mp4$/, '.mov')),
          format: 'mp4',
          bytes: range && { start: range.videoStart, end: range.videoEnd },
        });
      }
    }
  }
  return Array.from(assets, ([file, props]) => ({ params: { file }, props }));
}) satisfies GetStaticPaths;

const run = promisify(execFile);
const imageTypes: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
};

export const GET: APIRoute = async ({ props, params }) => {
  const media = props as MediaFile;
  try {
    const native = media.format === 'mp4' || media.format === 'jpeg' ||
      (media.format === 'webp' && isHeic(media.source));
    if (process.env.MEDIA_BUILD && native && !media.draftOnly) {
      return await publishedMedia(params.file!, media.source, () => renderMedia(media));
    }
    return await renderMedia(media);
  } catch (error) {
    if (!media.draftOnly) throw error;
    console.warn('无法生成草稿图片封面：' + media.source, error);
    return new Response(null, { status: 404 });
  }
};

async function renderMedia({ source, format, bytes }: MediaFile): Promise<Response> {
  if (format === 'original') {
    const extension = source.split('.').at(-1) ?? '';
    const content = await readFile(source);
    return new Response(new Uint8Array(bytes ? content.subarray(bytes.start, bytes.end) : content), {
      headers: { 'Content-Type': imageTypes[extension.toLowerCase()] ?? 'application/octet-stream' },
    });
  }

  const directory = await mkdtemp(join(tmpdir(), 'note-media-'));
  try {
    let input = resolve(source);
    if (bytes) {
      const extension = format === 'mp4' ? 'mp4' : source.split('.').at(-1);
      input = join(directory, 'input.' + extension);
      const content = await readFile(source);
      await writeFile(input, content.subarray(bytes.start, bytes.end));
    }
    const options = { timeout: 120_000 };
    if (format === 'webp') {
      if (isHeic(source)) {
        const still = join(directory, 'still.png');
        await run('sips', ['-s', 'format', 'png', '-Z', '600', input, '--out', still], options);
        input = still;
      }
      const thumbnail = await sharp(input, { animated: true })
        .autoOrient()
        .resize(600, 600, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 76 })
        .toBuffer();
      return new Response(new Uint8Array(thumbnail), { headers: { 'Content-Type': 'image/webp' } });
    }

    const output = join(directory, format === 'jpeg' ? 'photo.jpg' : 'motion.mp4');
    if (format === 'jpeg') {
      await run('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '85', input, '--out', output], options);
      // sips can exit successfully after writing only JPEG metadata.
      const { stdout } = await run('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', output], options);
      if (!/pixelWidth: [1-9]\d*\s*$/m.test(stdout) || !/pixelHeight: [1-9]\d*\s*$/m.test(stdout)) {
        throw new Error('生成的 JPEG 缺少有效图像尺寸');
      }
    } else {
      await run('avconvert', ['--source', input, '--preset', 'Preset1280x720', '--output', output], options);
    }
    return new Response(new Uint8Array(await readFile(output)), {
      headers: { 'Content-Type': format === 'jpeg' ? 'image/jpeg' : 'video/mp4' },
    });
  } catch (error) {
    throw new Error('无法转换图片附件 ' + source + '。请检查源文件，并在 macOS 上构建。', { cause: error });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
