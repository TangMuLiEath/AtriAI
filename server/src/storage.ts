import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Config } from './config.js';

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
};

export async function saveImage(imagesDir: string, buf: Buffer, mime: string): Promise<{ relPath: string; ext: string }> {
  await mkdir(imagesDir, { recursive: true });
  const ext = MIME_EXT[mime] || (mime.split('/')[1] || 'bin').replace(/[^a-z0-9]/g, '') || 'bin';
  const name = `${Date.now()}-${randomUUID().slice(0, 8)}.${ext}`;
  await writeFile(path.join(imagesDir, name), buf);
  return { relPath: name, ext };
}

export function imageMimeFromExt(ext: string): string | null {
  const found = Object.entries(MIME_EXT).find(([, e]) => e === ext.toLowerCase());
  return found ? found[0] : null;
}

export function resolveImagePath(cfg: Config, relPath: string): string {
  // 只允许 images 目录内的文件，防止路径穿越
  const base = path.resolve(cfg.imagesDir);
  const full = path.resolve(base, path.basename(relPath));
  return full.startsWith(base) ? full : path.join(base, 'missing');
}
