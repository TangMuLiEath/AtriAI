import fastifyMultipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fastify, { type FastifyInstance } from 'fastify';
import { requireToken } from './auth.js';
import { loadConfig, type Config } from './config.js';
import { Db, toApiItem } from './db.js';
import { saveImage } from './storage.js';

const here = path.dirname(fileURLToPath(import.meta.url));

interface SaveMeta {
  platform: string;
  externalId: string;
  prompt: string;
  negativePrompt?: string | null;
  model?: string | null;
  sourceUrl?: string | null;
  title?: string | null;
  author?: string | null;
  note?: string | null;
  tags?: string[] | null;
  imageWidth?: number | null;
  imageHeight?: number | null;
}

function parseMeta(raw: unknown): SaveMeta {
  const obj = typeof raw === 'string' ? JSON.parse(raw) : (raw as SaveMeta);
  if (!obj || typeof obj !== 'object') throw new Error('meta 不是对象');
  if (!obj.platform || typeof obj.platform !== 'string') throw new Error('meta.platform 必填');
  if (!obj.externalId || typeof obj.externalId !== 'string') throw new Error('meta.externalId 必填');
  if (typeof obj.prompt !== 'string' || !obj.prompt.trim()) throw new Error('meta.prompt 必填');
  return obj;
}

export function buildApp(cfg: Config, db: Db) {
  const app = fastify({ logger: true, bodyLimit: 60 * 1024 * 1024 });

  app.register(fastifyMultipart, { limits: { fileSize: 50 * 1024 * 1024, files: 1 } });

  // CORS：扩展与管理页都跨源调用
  app.addHook('onRequest', async (_req, reply) => {
    reply.header('Access-Control-Allow-Origin', '*');
    reply.header('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Auth-Token');
    reply.header('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  });
  app.options('/*', async (_req, reply) => reply.code(204).send());

  app.get('/api/health', async () => ({ ok: true }));

  // 保存一条（multipart：meta JSON + image 文件；或纯 JSON）
  app.post('/api/items', async (req, reply) => {
    if (!requireToken(req, reply, cfg.accessToken)) return reply;
    const contentType = String(req.headers['content-type'] || '');
    try {
      if (contentType.includes('multipart/form-data')) {
        let metaRaw: unknown = null;
        let imageBuf: Buffer | null = null;
        let imageMime: string | null = null;
        for await (const part of req.parts()) {
          if ('file' in part && part.fieldname === 'image') {
            imageMime = part.mimetype;
            const chunks: Buffer[] = [];
            for await (const chunk of part.file) chunks.push(chunk as Buffer);
            imageBuf = Buffer.concat(chunks);
          } else if ('value' in part && part.fieldname === 'meta') {
            metaRaw = part.value;
          } else if ('file' in part) {
            part.file.resume(); // 丢弃未使用的文件字段
          }
        }
        return await saveItem(db, cfg, metaRaw, imageBuf, imageMime, reply);
      }
      return await saveItem(db, cfg, req.body, null, null, reply);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return reply.code(400).send({ error: msg });
    }
  });

  app.get('/api/items', async (req, reply) => {
    if (!requireToken(req, reply, cfg.accessToken)) return reply;
    const q = req.query as { platform?: string; q?: string; tag?: string; limit?: string; offset?: string };
    const limit = Math.min(Number(q.limit) || 60, 200);
    const offset = Math.max(Number(q.offset) || 0, 0);
    const { rows, total } = await db.list({ platform: q.platform, q: q.q?.trim() || undefined, tag: q.tag, limit, offset });
    return { total, items: rows.map(toApiItem) };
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
    const body = (req.body || {}) as { note?: string; tags?: string[]; prompt?: string };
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

  app.get('/api/tags', async (req, reply) => {
    if (!requireToken(req, reply, cfg.accessToken)) return reply;
    return { tags: await db.listTags() };
  });

  // 图片：带 token 查询参数即可（<img src> 无法带 header）
  app.get('/images/:name', async (req, reply) => {
    const name = path.basename((req.params as { name: string }).name);
    if (!requireToken(req, reply, cfg.accessToken)) return reply;
    return reply.sendFile(name, cfg.imagesDir);
  });

  // 管理页静态资源
  if (existsSync(cfg.webDistDir)) {
    app.register(fastifyStatic, {
      root: cfg.webDistDir,
      prefix: '/',
      decorateReply: true,
    });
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
  metaRaw: unknown,
  imageBuf: Buffer | null,
  imageMime: string | null,
  reply: import('fastify').FastifyReply,
) {
  const meta = parseMeta(metaRaw);
  const existing = await db.findByExternalId(meta.platform, meta.externalId);
  if (existing) {
    const api = toApiItem(existing);
    return reply.code(200).send({ duplicated: true, item: api });
  }
  let imagePath: string | null = null;
  let mime: string | null = null;
  if (imageBuf && imageBuf.length > 0 && imageMime) {
    const saved = await saveImage(cfg.imagesDir, imageBuf, imageMime);
    imagePath = saved.relPath;
    mime = imageMime;
  }
  const id = await db.insert({
    platform: meta.platform,
    external_id: meta.externalId,
    prompt: meta.prompt,
    negative_prompt: meta.negativePrompt || null,
    model: meta.model || null,
    image_path: imagePath,
    image_width: meta.imageWidth || null,
    image_height: meta.imageHeight || null,
    image_mime: mime,
    source_url: meta.sourceUrl || null,
    title: meta.title || null,
    author: meta.author || null,
    note: meta.note || null,
    tags: meta.tags || null,
  } as never);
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
