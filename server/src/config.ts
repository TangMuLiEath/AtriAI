import { readFile } from 'node:fs/promises';
import path from 'node:path';

export interface Config {
  port: number;
  dataDir: string;
  imagesDir: string;
  videosDir: string;
  webDistDir: string;
  db: { host: string; port: number; user: string; password: string; database: string };
  accessToken: string;
  /** AI 辅助（OpenAI 兼容接口，默认 DeepSeek），未填 AI_API_KEY 时功能不可用；单价按每百万 token 人民币估算，0 表示不显示费用 */
  ai: { baseUrl: string; apiKey: string; model: string; priceIn: number; priceOut: number };
}

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`缺少环境变量 ${name}`);
  return v;
}

export async function loadConfig(rootDir: string): Promise<Config> {
  // 可选：读取仓库根目录 .env（本地用），容器里直接用环境变量
  try {
    const envText = await readFile(path.join(rootDir, '.env'), 'utf8');
    for (const line of envText.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && process.env[m[1]] === undefined) {
        process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
      }
    }
  } catch {
    // 没有 .env 文件，忽略
  }

  const dataDir = process.env.DATA_DIR || path.join(rootDir, 'data');
  return {
    port: Number(process.env.PORT || 3001),
    dataDir,
    imagesDir: path.join(dataDir, 'images'),
    videosDir: path.join(dataDir, 'videos'),
    webDistDir: process.env.WEB_DIST_DIR || path.join(rootDir, 'web', 'dist'),
    db: {
      host: process.env.DB_HOST || 'host.docker.internal',
      port: Number(process.env.DB_PORT || 3306),
      user: requireEnv('DB_USER'),
      password: requireEnv('DB_PASS'),
      database: process.env.DB_NAME || 'prompt_vault',
    },
    accessToken: requireEnv('ACCESS_TOKEN'),
    ai: {
      baseUrl: process.env.AI_BASE_URL || 'https://api.deepseek.com',
      apiKey: process.env.AI_API_KEY || '',
      model: process.env.AI_MODEL || 'deepseek-chat',
      priceIn: Number(process.env.AI_PRICE_IN || 0),
      priceOut: Number(process.env.AI_PRICE_OUT || 0),
    },
  };
}
