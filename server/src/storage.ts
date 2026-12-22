import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
};

export function extForMime(mime: string): string {
  return MIME_EXT[mime] || (mime.split('/')[1] || 'bin').replace(/[^a-z0-9]/g, '') || 'bin';
}

/** 保存媒体文件，返回目录内的文件名 */
export async function saveMedia(dir: string, buf: Buffer, mime: string): Promise<string> {
  await mkdir(dir, { recursive: true });
  const name = `${Date.now()}-${randomUUID().slice(0, 8)}.${extForMime(mime)}`;
  await writeFile(path.join(dir, name), buf);
  return name;
}

export function safeMediaName(name: string): string {
  return path.basename(name).replace(/[^A-Za-z0-9._-]/g, '');
}
