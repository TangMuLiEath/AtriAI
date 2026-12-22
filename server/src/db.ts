import { createPool, type Pool, type RowDataPacket } from 'mysql2/promise';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Config } from './config.js';

export interface PromptItemRow extends RowDataPacket {
  id: number;
  platform: string;
  external_id: string;
  prompt: string;
  negative_prompt: string | null;
  model: string | null;
  image_path: string | null;
  image_width: number | null;
  image_height: number | null;
  image_mime: string | null;
  source_url: string | null;
  title: string | null;
  author: string | null;
  note: string | null;
  tags: string | null;
  created_at: Date;
  updated_at: Date;
}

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
    });
  }

  async init(schemaPath: string): Promise<void> {
    const sql = await readFile(schemaPath, 'utf8');
    const statements = sql.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean);
    for (const stmt of statements) {
      await this.pool.query(stmt);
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

  async list(opts: { platform?: string; q?: string; tag?: string; limit: number; offset: number }): Promise<{ rows: PromptItemRow[]; total: number }> {
    const where: string[] = [];
    const params: unknown[] = [];
    if (opts.platform) {
      where.push('platform = ?');
      params.push(opts.platform);
    }
    if (opts.q) {
      where.push('(prompt LIKE ? OR title LIKE ? OR note LIKE ? OR author LIKE ?)');
      const like = `%${opts.q}%`;
      params.push(like, like, like, like);
    }
    if (opts.tag) {
      where.push('JSON_CONTAINS(tags, ?)');
      params.push(JSON.stringify(opts.tag));
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [countRows] = await this.pool.query<RowDataPacket[]>(`SELECT COUNT(*) AS total FROM prompt_item ${whereSql}`, params);
    const [rows] = await this.pool.query<PromptItemRow[]>(
      `SELECT * FROM prompt_item ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`,
      [...params, opts.limit, opts.offset],
    );
    return { rows, total: Number(countRows[0]?.total || 0) };
  }

  async listTags(): Promise<string[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>('SELECT tags FROM prompt_item WHERE tags IS NOT NULL');
    const set = new Set<string>();
    for (const r of rows) {
      try {
        const arr = JSON.parse(String(r.tags));
        if (Array.isArray(arr)) for (const t of arr) if (typeof t === 'string') set.add(t);
      } catch {
        // 跳过脏数据
      }
    }
    return [...set].sort();
  }

  async insert(item: Omit<PromptItemRow, 'id' | 'created_at' | 'updated_at'>): Promise<number> {
    const [res] = await this.pool.query(
      `INSERT INTO prompt_item
        (platform, external_id, prompt, negative_prompt, model, image_path, image_width, image_height, image_mime, source_url, title, author, note, tags)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        item.platform,
        item.external_id,
        item.prompt,
        item.negative_prompt || null,
        item.model || null,
        item.image_path || null,
        item.image_width || null,
        item.image_height || null,
        item.image_mime || null,
        item.source_url || null,
        item.title || null,
        item.author || null,
        item.note || null,
        item.tags ? JSON.stringify(item.tags) : null,
      ],
    );
    return (res as { insertId: number }).insertId;
  }

  async updateMeta(id: number, patch: { note?: string; tags?: string[]; prompt?: string }): Promise<void> {
    const sets: string[] = [];
    const params: unknown[] = [];
    if (patch.note !== undefined) {
      sets.push('note = ?');
      params.push(patch.note);
    }
    if (patch.tags !== undefined) {
      sets.push('tags = ?');
      params.push(JSON.stringify(patch.tags));
    }
    if (patch.prompt !== undefined) {
      sets.push('prompt = ?');
      params.push(patch.prompt);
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
}

export function toApiItem(row: PromptItemRow) {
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
    prompt: row.prompt,
    negativePrompt: row.negative_prompt,
    model: row.model,
    imageUrl: row.image_path ? `/images/${path.basename(row.image_path)}` : null,
    imageWidth: row.image_width,
    imageHeight: row.image_height,
    sourceUrl: row.source_url,
    title: row.title,
    author: row.author,
    note: row.note,
    tags,
    createdAt: row.created_at,
  };
}
