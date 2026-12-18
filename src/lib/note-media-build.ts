import { readFile } from 'node:fs/promises';
import { findEmbeddedMotion } from './motion-photo';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { isHeic, noteMedia, NOTE_MEDIA_SOURCE } from './note-media';

const legacyRanges = new Map<string, Promise<ReturnType<typeof findEmbeddedMotion>>>();

const descriptions = new Map<string, ReturnType<typeof describe>>();

async function describe(path: string) {
  try {
    const data = await readFile(path);
    const meta = await sharp(data).metadata();
    const { width, height } = meta.autoOrient;
    const id = createHash('sha256').update('webp82-v1').update(data).digest('hex').slice(0, 20);
    const widths = meta.pages && meta.pages > 1 ? [] : width > 960 ? [960, 1440] : [960];
    const previews = widths.map(size => ({ size, file: 'view-' + id + '-' + size + '.webp' }));
    return { width, height, previews };
  } catch {
    // Leave unsupported originals on the existing thumbnail and full-image path.
    return undefined;
  }
}

export async function noteMediaForBuild(src: string) {
  const local = /^\/(media|uploads)\/([a-z0-9_-][a-z0-9_.-]*\.(?:hei[cf]|avif|jpe?g|png|webp))$/i.exec(src);
  const thumbnail = local ? `/media/thumb-${local[1]}~${local[2]}.webp` : undefined;
  const path = local && (local[1] === 'media' ? NOTE_MEDIA_SOURCE : 'public/uploads') + '/' + local[2];
  if (path && (import.meta.env.DEV || !descriptions.has(path))) descriptions.set(path, describe(path));
  const info = path ? await descriptions.get(path) : undefined;
  const media = { ...noteMedia(src), thumbnail, info };
  const name = /^\/uploads\/([a-z0-9_-][a-z0-9_.-]*\.(?:heic|heif|avif|jpe?g))$/i.exec(src)?.[1];
  if (!name) return { ...media, range: undefined };

  if (!legacyRanges.has(src)) {
    legacyRanges.set(src, readFile('public/uploads/' + name).then(findEmbeddedMotion, (error) => {
      if (error.code !== 'ENOENT') throw error;
    }));
  }
  const range = await legacyRanges.get(src);
  if (!range) return { ...media, range };

  return {
    ...media,
    image: isHeic(name) ? media.image : '/media/' + name,
    motion: '/media/' + name + '.mp4',
    range,
  };
}
