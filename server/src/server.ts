import fastifyMultipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { requireToken } from './auth.js';
import { loadConfig, type Config } from './config.js';
import { Db, toApiItem, type PromptItemRow, type ListOpts } from './db.js';
import { safeMediaName, saveMedia } from './storage.js';
import { callAssist, type AssistInput } from './assist.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const VIDEO_MAX_BYTES = 300 * 1024 * 1024;

interface SaveMeta {
  platform: string;
  externalId: string;
  prompt: string;
  mediaType?: 'image' | 'video';
  negativePrompt?: string | null;
  model?: string | null;
  aspectRatio?: string | null;
  duration?: number | null;
  hasAudio?: boolean | null;
  sourceUrl?: string | null;
  title?: string | null;
  author?: string | null;
  note?: string | null;
  tags?: string[] | null;
  imageWidth?: number | null;
  imageHeight?: number | null;
}

function parseMeta(raw: unknown): SaveMeta {
  let obj: SaveMeta;
  try {
    obj = typeof raw === 'string' ? JSON.parse(raw) : (raw as SaveMeta);
  } catch {
    throw new Error('meta 不是合法 JSON');
  }
  if (!obj || typeof obj !== 'object') throw new Error('meta 不是对象');
  if (!obj.platform || typeof obj.platform !== 'string') throw new Error('meta.platform 必填');
  if (!obj.externalId || typeof obj.externalId !== 'string') throw new Error('meta.externalId 必填');
  if (typeof obj.prompt !== 'string' || !obj.prompt.trim()) throw new Error('meta.prompt 必填');
  return obj;
}

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildExportUrl(req: FastifyRequest, row: PromptItemRow, kind: 'image' | 'video'): string {
  const file = kind === 'image' ? row.image_path : row.video_path;
  if (!file) return '';
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const dir = kind === 'image' ? 'images' : 'videos';
  return `${proto}://${host}/${dir}/${path.basename(file)}`;
}

export function buildApp(cfg: Config, db: Db) {
  const app = fastify({ logger: true, bodyLimit: 60 * 1024 * 1024 });

  app.register(fastifyMultipart, { limits: { fileSize: VIDEO_MAX_BYTES, files: 2 } });

  app.addHook('onRequest', async (_req, reply) => {
    reply.header('Access-Control-Allow-Origin', '*');
    reply.header('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Auth-Token');
    reply.header('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  });
  app.options('/*', async (_req, reply) => reply.code(204).send());

  app.get('/api/health', async () => ({ ok: true }));

  // ---------- 保存（multipart：meta + image + video） ----------
  app.post('/api/items', async (req, reply) => {
    if (!requireToken(req, reply, cfg.accessToken)) return reply;
    const contentType = String(req.headers['content-type'] || '');
    try {
      if (contentType.includes('multipart/form-data')) {
        let metaRaw: unknown = null;
        const files: Partial<Record<'image' | 'video', { buf: Buffer; mime: string }>> = {};
        for await (const part of req.parts()) {
          if ('file' in part && (part.fieldname === 'image' || part.fieldname === 'video')) {
            const chunks: Buffer[] = [];
            for await (const chunk of part.file) chunks.push(chunk as Buffer);
            files[part.fieldname] = { buf: Buffer.concat(chunks), mime: part.mimetype };
          } else if ('value' in part && part.fieldname === 'meta') {
            metaRaw = part.value;
          } else if ('file' in part) {
            part.file.resume();
          }
        }
        return await saveItem(db, cfg, parseMeta(metaRaw), files.image, files.video, reply);
      }
      return await saveItem(db, cfg, parseMeta(req.body), undefined, undefined, reply);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ---------- 列表 ----------
  app.get('/api/items', async (req, reply) => {
    if (!requireToken(req, reply, cfg.accessToken)) return reply;
    const q = req.query as Record<string, string | undefined>;
    const split = (v?: string) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : undefined);
    const opts: ListOpts = {
      platforms: split(q.platforms),
      models: split(q.models),
      tags: split(q.tags),
      q: q.q?.trim() || undefined,
      favorite: q.favorite === '1',
      mediaType: q.media || undefined,
      sort: q.sort === 'oldest' || q.sort === 'favorite' ? q.sort : 'newest',
      limit: Math.min(Number(q.limit) || 60, 200),
      offset: Math.max(Number(q.offset) || 0, 0),
    };
    const { rows, total } = await db.list(opts);
    return { total, items: rows.map((r) => toApiItem(r)) };
  });

  app.get('/api/meta', async (req, reply) => {
    if (!requireToken(req, reply, cfg.accessToken)) return reply;
    return db.meta();
  });

  // ---------- 导出 ----------
  app.get('/api/export', async (req, reply) => {
    if (!requireToken(req, reply, cfg.accessToken)) return reply;
    const format = String((req.query as { format?: string }).format || 'json');
    const rows = await db.allForExport();
    const items = rows.map((r) => toApiItem(r));
    const stamp = new Date().toISOString().slice(0, 10);
    const disposition = (name: string) => reply.header('Content-Disposition', `attachment; filename="${name}"`);

    if (format === 'csv') {
      disposition(`prompt-vault-${stamp}.csv`);
      const head = ['id', 'platform', 'media_type', 'model', 'aspect_ratio', 'duration', 'prompt', 'negative_prompt', 'title', 'author', 'tags', 'note', 'source_url', 'image_url', 'video_url', 'created_at'];
      const lines = [head.join(',')];
      for (const r of rows) {
        const it = toApiItem(r);
        lines.push([
          r.id, r.platform, it.mediaType, r.model, r.aspect_ratio, it.duration ?? '',
          r.prompt, r.negative_prompt, r.title, r.author, it.tags.join('|'), r.note, r.source_url,
          buildExportUrl(req, r, 'image'), buildExportUrl(req, r, 'video'),
          r.created_at.toISOString().slice(0, 19).replace('T', ' '),
        ].map(csvCell).join(','));
      }
      return reply.type('text/csv; charset=utf-8').send('\ufeff' + lines.join('\n'));
    }

    if (format === 'md') {
      disposition(`prompt-vault-${stamp}.md`);
      const lines = [`# Prompt Vault 导出（${rows.length} 条，${stamp}）`, ''];
      for (const r of rows) {
        const it = toApiItem(r);
        lines.push(`## ${it.title || `#${r.id}`}${it.favorite ? ' ⭐' : ''}`);
        lines.push('');
        lines.push(`- 平台：${r.platform}${r.author ? `｜作者：${r.author}` : ''}${r.model ? `｜模型：${r.model}` : ''}${r.aspect_ratio ? `｜比例：${r.aspect_ratio}` : ''}${it.mediaType === 'video' ? '｜视频' : ''}`);
        if (it.sourceUrl) lines.push(`- 来源：${it.sourceUrl}`);
        if (it.tags.length) lines.push(`- 标签：${it.tags.join('、')}`);
        if (r.note) lines.push(`- 备注：${r.note}`);
        lines.push('');
        lines.push('```', r.prompt, '```');
        if (r.negative_prompt) lines.push('', '负向提示词：', '', '```', r.negative_prompt, '```');
        const img = buildExportUrl(req, r, 'image');
        if (img) lines.push('', `![预览](${img})`);
        lines.push('');
        lines.push('---', '');
      }
      return reply.type('text/markdown; charset=utf-8').send(lines.join('\n'));
    }

    disposition(`prompt-vault-${stamp}.json`);
    return { exportedAt: new Date().toISOString(), count: items.length, items };
  });

  // ---------- AI 辅助：参考库里的提示词生成新提示词 ----------
  app.get('/api/assist/status', async (req, reply) => {
    if (!requireToken(req, reply, cfg.accessToken)) return reply;
    return { enabled: Boolean(cfg.ai.apiKey), model: cfg.ai.model, priceIn: cfg.ai.priceIn, priceOut: cfg.ai.priceOut, usage: await db.aiUsageSummary() };
  });

  app.post('/api/assist', async (req, reply) => {
    if (!requireToken(req, reply, cfg.accessToken)) return reply;
    const body = (req.body || {}) as Partial<AssistInput>;
    const goal = String(body.goal || '').trim();
    if (!goal) return reply.code(400).send({ error: '请描述你想做什么' });
    if (goal.length > 2000) return reply.code(400).send({ error: '描述太长了' });
    const rows = await db.allForExport();
    try {
      const result = await callAssist(cfg, rows, {
        goal,
        media: body.media === 'video' ? 'video' : body.media === 'image' ? 'image' : undefined,
        tags: Array.isArray(body.tags) ? body.tags.map(String).slice(0, 10) : undefined,
        model: typeof body.model === 'string' ? body.model.slice(0, 60) : undefined,
        previous: body.previous && typeof body.previous.prompt === 'string' ? { prompt: body.previous.prompt.slice(0, 4000), negativePrompt: body.previous.negativePrompt ? String(body.previous.negativePrompt).slice(0, 1000) : null } : null,
        history: Array.isArray(body.history) ? body.history.filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string').slice(-6).map((h) => ({ role: h.role as 'user' | 'assistant', content: h.content.slice(0, 3000) })) : undefined,
      });
      await db.recordAiUsage({ model: result.model, promptTokens: result.usage.promptTokens, completionTokens: result.usage.completionTokens, totalTokens: result.usage.totalTokens, goal });
      return { ...result, librarySize: rows.length, usageSummary: await db.aiUsageSummary(), priceIn: cfg.ai.priceIn, priceOut: cfg.ai.priceOut };
    } catch (err) {
      return reply.code(502).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/items/:id', async (req, reply) => {
    if (!requireToken(req, reply, cfg.accessToken)) return reply;
    const id = Number((req.params as { id: string }).id);
    const row = await db.findById(id);
    if (!row) return reply.code(404).send({ error: '不存在' });
    return toApiItem(row);
  });

  app.patch('/api/items/:id', async (req, reply) => {
    if (!requireToken(req, reply, cfg.accessToken)) return reply;
    const id = Number((req.params as { id: string }).id);
    const body = (req.body || {}) as Parameters<Db['updateMeta']>[1];
    await db.updateMeta(id, body);
    const row = await db.findById(id);
    return row ? toApiItem(row) : reply.code(404).send({ error: '不存在' });
  });

  app.delete('/api/items/:id', async (req, reply) => {
    if (!requireToken(req, reply, cfg.accessToken)) return reply;
    const id = Number((req.params as { id: string }).id);
    await db.remove(id);
    return { ok: true };
  });

  // ---------- 媒体文件（<img>/<video> 无法带 header，用 token 查询参数） ----------
  app.get('/images/:name', async (req, reply) => {
    if (!requireToken(req, reply, cfg.accessToken)) return reply;
    return reply.sendFile(safeMediaName((req.params as { name: string }).name), cfg.imagesDir);
  });
  app.get('/videos/:name', async (req, reply) => {
    if (!requireToken(req, reply, cfg.accessToken)) return reply;
    return reply.sendFile(safeMediaName((req.params as { name: string }).name), cfg.videosDir);
  });

  // ---------- 管理页静态资源 ----------
  if (existsSync(cfg.webDistDir)) {
    app.register(fastifyStatic, { root: cfg.webDistDir, prefix: '/', decorateReply: true });
    app.setNotFoundHandler((req, reply) => {
      if (req.raw.url?.startsWith('/api/')) return reply.code(404).send({ error: '接口不存在' });
      return reply.sendFile('index.html');
    });
  } else {
    app.get('/', async () => ({ name: 'prompt-vault', note: '管理页未构建，仅 API 可用' }));
  }

  return app;
}

async function saveItem(
  db: Db,
  cfg: Config,
  meta: SaveMeta,
  image: { buf: Buffer; mime: string } | undefined,
  video: { buf: Buffer; mime: string } | undefined,
  reply: FastifyReply,
) {
  const existing = await db.findByExternalId(meta.platform, meta.externalId);
  if (existing) {
    return reply.code(200).send({ duplicated: true, item: toApiItem(existing) });
  }
  const mediaType = video?.buf.length || meta.mediaType === 'video' ? 'video' : 'image';

  let imagePath: string | null = null;
  let imageMime: string | null = null;
  if (image?.buf.length && image.mime.startsWith('image/')) {
    imagePath = await saveMedia(cfg.imagesDir, image.buf, image.mime);
    imageMime = image.mime;
  }
  let videoPath: string | null = null;
  let videoMime: string | null = null;
  if (video?.buf.length && video.mime.startsWith('video/')) {
    videoPath = await saveMedia(cfg.videosDir, video.buf, video.mime);
    videoMime = video.mime;
  }

  const id = await db.insert({
    platform: meta.platform,
    external_id: meta.externalId,
    media_type: mediaType,
    prompt: meta.prompt.trim(),
    negative_prompt: meta.negativePrompt || null,
    model: meta.model || null,
    aspect_ratio: meta.aspectRatio || null,
    duration_seconds: meta.duration ?? null,
    has_audio: meta.hasAudio ?? null,
    image_path: imagePath,
    image_width: meta.imageWidth || null,
    image_height: meta.imageHeight || null,
    image_mime: imageMime,
    video_path: videoPath,
    video_mime: videoMime,
    source_url: meta.sourceUrl || null,
    title: meta.title || null,
    author: meta.author || null,
    note: meta.note || null,
    tags: meta.tags || null,
    favorite: 0,
  });
  const row = await db.findById(id);
  return reply.code(201).send({ duplicated: false, item: row ? toApiItem(row) : null });
}

export async function main() {
  const rootDir = path.resolve(here, '..', '..');
  const cfg = await loadConfig(rootDir);
  const db = new Db(cfg.db);
  await db.init(path.join(rootDir, 'server', 'schema.sql'));
  const app = buildApp(cfg, db);
  await app.listen({ port: cfg.port, host: '0.0.0.0' });
  app.log.info(`prompt-vault 已启动 :${cfg.port}`);
  const shutdown = async () => {
    await app.close();
    await db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
