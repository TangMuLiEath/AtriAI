import { createPool, type Pool, type RowDataPacket } from 'mysql2/promise';
import { readFile } from 'node:fs/promises';
import type { Config } from './config.js';

export interface PromptItemRow extends RowDataPacket {
  id: number;
  platform: string;
  external_id: string;
  media_type: string;
  prompt: string;
  negative_prompt: string | null;
  model: string | null;
  aspect_ratio: string | null;
  duration_seconds: number | null;
  has_audio: number | null;
  image_path: string | null;
  image_width: number | null;
  image_height: number | null;
  image_mime: string | null;
  video_path: string | null;
  video_mime: string | null;
  source_url: string | null;
  title: string | null;
  author: string | null;
  note: string | null;
  tags: string | null;
  favorite: number;
  created_at: Date;
  updated_at: Date;
}

export type NewItem = Omit<PromptItemRow, 'id' | 'created_at' | 'updated_at'>;

export interface ListOpts {
  platforms?: string[];
  models?: string[];
  tags?: string[];
  q?: string;
  favorite?: boolean;
  mediaType?: string;
  sort?: 'newest' | 'oldest' | 'favorite';
  limit: number;
  offset: number;
}

const EXPECTED_COLUMNS: Record<string, string> = {
  media_type: "VARCHAR(16) NOT NULL DEFAULT 'image'",
  aspect_ratio: 'VARCHAR(16) NULL',
  duration_seconds: 'DECIMAL(8,2) NULL',
  has_audio: 'TINYINT(1) NULL',
  video_path: 'VARCHAR(512) NULL',
  video_mime: 'VARCHAR(64) NULL',
  favorite: 'TINYINT(1) NOT NULL DEFAULT 0',
};

export class Db {
  private pool: Pool;

  constructor(cfg: Config['db']) {
    this.pool = createPool({
      host: cfg.host,
      port: cfg.port,
      user: cfg.user,
      password: cfg.password,
      database: cfg.database,
      waitForConnections: true,
      connectionLimit: 5,
      charset: 'utf8mb4',
      timezone: 'Z',
      // MySQL 8 默认 caching_sha2_password，容器内首次连接需要取服务器公钥
      allowPublicKeyRetrieval: true,
    });
  }

  async init(schemaPath: string): Promise<void> {
    const sql = await readFile(schemaPath, 'utf8');
    for (const stmt of sql.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean)) {
      await this.pool.query(stmt);
    }
    await this.migrate();
  }

  /** 老库补列：CREATE TABLE IF NOT EXISTS 不会给已有表加字段 */
  private async migrate(): Promise<void> {
    const [cols] = await this.pool.query<RowDataPacket[]>('SHOW COLUMNS FROM prompt_item');
    const existing = new Set(cols.map((c) => String(c.Field)));
    for (const [name, def] of Object.entries(EXPECTED_COLUMNS)) {
      if (!existing.has(name)) {
        await this.pool.query(`ALTER TABLE prompt_item ADD COLUMN ${name} ${def}`);
      }
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async findByExternalId(platform: string, externalId: string): Promise<PromptItemRow | null> {
    const [rows] = await this.pool.query<PromptItemRow[]>(
      'SELECT * FROM prompt_item WHERE platform = ? AND external_id = ? LIMIT 1',
      [platform, externalId],
    );
    return rows[0] || null;
  }

  async list(opts: ListOpts): Promise<{ rows: PromptItemRow[]; total: number }> {
    const where: string[] = [];
    const params: unknown[] = [];
    if (opts.platforms?.length) {
      where.push(`platform IN (${opts.platforms.map(() => '?').join(',')})`);
      params.push(...opts.platforms);
    }
    if (opts.models?.length) {
      where.push(`model IN (${opts.models.map(() => '?').join(',')})`);
      params.push(...opts.models);
    }
    if (opts.tags?.length) {
      for (const t of opts.tags) {
        where.push('JSON_CONTAINS(tags, ?)');
        params.push(JSON.stringify(t));
      }
    }
    if (opts.favorite) where.push('favorite = 1');
    if (opts.mediaType) {
      where.push('media_type = ?');
      params.push(opts.mediaType);
    }
    if (opts.q) {
      where.push('(prompt LIKE ? OR title LIKE ? OR note LIKE ? OR author LIKE ? OR tags LIKE ?)');
      const like = `%${opts.q}%`;
      params.push(like, like, like, like, like);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const orderBy =
      opts.sort === 'oldest' ? 'created_at ASC, id ASC'
      : opts.sort === 'favorite' ? 'favorite DESC, created_at DESC, id DESC'
      : 'created_at DESC, id DESC';

    const [countRows] = await this.pool.query<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM prompt_item ${whereSql}`, params);
    const [rows] = await this.pool.query<PromptItemRow[]>(
      `SELECT * FROM prompt_item ${whereSql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
      [...params, opts.limit, opts.offset],
    );
    return { rows, total: Number(countRows[0]?.total || 0) };
  }

  /** 筛选用的元数据：平台、模型、标签（各自带计数） */
  async meta(): Promise<{ platforms: { name: string; count: number }[]; models: { name: string; count: number }[]; tags: { name: string; count: number }[] }> {
    const [platforms] = await this.pool.query<RowDataPacket[]>('SELECT platform AS name, COUNT(*) AS count FROM prompt_item GROUP BY platform ORDER BY count DESC');
    const [models] = await this.pool.query<RowDataPacket[]>("SELECT model AS name, COUNT(*) AS count FROM prompt_item WHERE model IS NOT NULL AND model <> '' GROUP BY model ORDER BY count DESC");
    const [tagRows] = await this.pool.query<RowDataPacket[]>('SELECT tags FROM prompt_item WHERE tags IS NOT NULL');
    const tagCount = new Map<string, number>();
    for (const r of tagRows) {
      try {
        const arr = JSON.parse(String(r.tags));
        if (Array.isArray(arr)) for (const t of arr) if (typeof t === 'string') tagCount.set(t, (tagCount.get(t) || 0) + 1);
      } catch {
        // 跳过脏数据
      }
    }
    const tags = [...tagCount.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    return {
      platforms: platforms.map((r) => ({ name: String(r.name), count: Number(r.count) })),
      models: models.map((r) => ({ name: String(r.name), count: Number(r.count) })),
      tags,
    };
  }

  async insert(item: NewItem): Promise<number> {
    const fields = [
      'platform', 'external_id', 'media_type', 'prompt', 'negative_prompt', 'model', 'aspect_ratio', 'duration_seconds', 'has_audio',
      'image_path', 'image_width', 'image_height', 'image_mime', 'video_path', 'video_mime',
      'source_url', 'title', 'author', 'note', 'tags',
    ] as const;
    type Field = (typeof fields)[number];
    const values = fields.map((f: Field) => {
      const v = item[f] as unknown;
      if (f === 'tags') return v ? JSON.stringify(v) : null;
      return v ?? null;
    });
    const [res] = await this.pool.query(
      `INSERT INTO prompt_item (${fields.join(', ')}) VALUES (${fields.map(() => '?').join(',')})`,
      values,
    );
    return (res as { insertId: number }).insertId;
  }

  async updateMeta(
    id: number,
    patch: { note?: string; tags?: string[]; prompt?: string; negativePrompt?: string | null; favorite?: boolean; title?: string; model?: string; aspectRatio?: string | null },
  ): Promise<void> {
    const map: Record<string, unknown> = {
      note: patch.note,
      tags: patch.tags === undefined ? undefined : JSON.stringify(patch.tags),
      prompt: patch.prompt,
      negative_prompt: patch.negativePrompt,
      favorite: patch.favorite === undefined ? undefined : patch.favorite ? 1 : 0,
      title: patch.title,
      model: patch.model,
      aspect_ratio: patch.aspectRatio,
    };
    const sets: string[] = [];
    const params: unknown[] = [];
    for (const [col, val] of Object.entries(map)) {
      if (val === undefined) continue;
      sets.push(`${col} = ?`);
      params.push(val);
    }
    if (!sets.length) return;
    params.push(id);
    await this.pool.query(`UPDATE prompt_item SET ${sets.join(', ')} WHERE id = ?`, params);
  }

  async remove(id: number): Promise<void> {
    await this.pool.query('DELETE FROM prompt_item WHERE id = ?', [id]);
  }

  async findById(id: number): Promise<PromptItemRow | null> {
    const [rows] = await this.pool.query<PromptItemRow[]>('SELECT * FROM prompt_item WHERE id = ? LIMIT 1', [id]);
    return rows[0] || null;
  }

  async allForExport(): Promise<PromptItemRow[]> {
    const [rows] = await this.pool.query<PromptItemRow[]>('SELECT * FROM prompt_item ORDER BY created_at DESC, id DESC');
    return rows;
  }

  /** AI 助手用量 */
  async recordAiUsage(u: { model: string; promptTokens: number; completionTokens: number; totalTokens: number; goal: string | null }): Promise<void> {
    await this.pool.query(
      'INSERT INTO ai_usage (model, prompt_tokens, completion_tokens, total_tokens, goal) VALUES (?, ?, ?, ?, ?)',
      [u.model.slice(0, 64), u.promptTokens, u.completionTokens, u.totalTokens, u.goal ? u.goal.slice(0, 255) : null],
    );
  }

  async aiUsageSummary(): Promise<{ today: number; total: number; calls: number; promptTokens: number; completionTokens: number }> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      'SELECT COUNT(*) AS calls, COALESCE(SUM(total_tokens), 0) AS total, COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens, COALESCE(SUM(completion_tokens), 0) AS completion_tokens FROM ai_usage',
    );
    const [today] = await this.pool.query<RowDataPacket[]>(
      'SELECT COALESCE(SUM(total_tokens), 0) AS today FROM ai_usage WHERE created_at >= CURDATE()',
    );
    return {
      calls: Number(rows[0].calls), total: Number(rows[0].total), promptTokens: Number(rows[0].prompt_tokens), completionTokens: Number(rows[0].completion_tokens),
      today: Number(today[0].today),
    };
  }
}

function pathBasename(p: string) {
  return p.split(/[\\/]/).pop() || p;
}

export function toApiItem(row: PromptItemRow, baseUrl = '') {
  let tags: string[] = [];
  try {
    const parsed = row.tags ? JSON.parse(row.tags) : [];
    if (Array.isArray(parsed)) tags = parsed.filter((t): t is string => typeof t === 'string');
  } catch {
    tags = [];
  }
  return {
    id: row.id,
    platform: row.platform,
    externalId: row.external_id,
    mediaType: row.media_type === 'video' ? 'video' : 'image',
    prompt: row.prompt,
    negativePrompt: row.negative_prompt,
    model: row.model,
    aspectRatio: row.aspect_ratio,
    duration: row.duration_seconds ? Number(row.duration_seconds) : null,
    hasAudio: row.has_audio === null ? null : row.has_audio === 1,
    imageUrl: row.image_path ? `${baseUrl}/images/${pathBasename(row.image_path)}` : null,
    videoUrl: row.video_path ? `${baseUrl}/videos/${pathBasename(row.video_path)}` : null,
    imageWidth: row.image_width,
    imageHeight: row.image_height,
    sourceUrl: row.source_url,
    title: row.title,
    author: row.author,
    note: row.note,
    tags,
    favorite: row.favorite === 1,
    createdAt: row.created_at,
  };
}
