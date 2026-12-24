// AI 辅助：从提示词库里挑相关条目做参考，调用 OpenAI 兼容接口生成新提示词
import type { PromptItemRow } from './db.js';
import type { Config } from './config.js';

export interface AssistInput {
  goal: string;
  media?: 'image' | 'video';
  tags?: string[];
  model?: string;
  /** 上一轮结果与追问，用于继续调整 */
  previous?: { prompt: string; negativePrompt: string | null } | null;
  history?: { role: 'user' | 'assistant'; content: string }[];
}

export interface AssistResult {
  prompt: string;
  negativePrompt: string | null;
  references: { id: number; title: string }[];
  model: string;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
}

type RowLike = Pick<PromptItemRow, 'id' | 'platform' | 'prompt' | 'negative_prompt' | 'model' | 'media_type' | 'tags' | 'favorite' | 'title'>;

const clip = (s: string | null | undefined, n: number) => (s || '').replace(/\s+/g, ' ').trim().slice(0, n);

/** 中文友好的粗粒度分词：英文词 + 中文二字组 */
function tokens(s: string): Set<string> {
  const out = new Set<string>();
  for (const w of s.toLowerCase().match(/[a-z0-9][a-z0-9.-]*/g) || []) out.add(w);
  const zh = s.replace(/[^\u4e00-\u9fa5]+/g, ' ');
  for (const seg of zh.split(' ')) {
    for (let i = 0; i + 1 < seg.length; i++) out.add(seg.slice(i, i + 2));
  }
  return out;
}

/** 从库里挑最相关的若干条做参考：标签 / 模型 / 关键词重叠 / 收藏 打分 */
export function pickReferences(rows: RowLike[], input: AssistInput, limit = 8): RowLike[] {
  const goal = tokens(input.goal);
  const scored = rows.map((r) => {
    let score = 0;
    let tags: string[] = [];
    try { tags = r.tags ? (JSON.parse(r.tags) as string[]) : []; } catch { tags = []; }
    for (const t of input.tags || []) if (tags.includes(t)) score += 3;
    if (input.model && r.model === input.model) score += 2;
    if (r.favorite) score += 1;
    if (input.media && r.media_type === input.media) score += 1;
    const pt = tokens(r.prompt + ' ' + (r.title || '') + ' ' + tags.join(' '));
    let overlap = 0;
    for (const g of goal) if (pt.has(g)) overlap += 1;
    score += Math.min(overlap, 12);
    return { r, score };
  });
  scored.sort((a, b) => b.score - a.score);
  const hits = scored.filter((x) => x.score > 0).map((x) => x.r);
  return (hits.length ? hits : rows).slice(0, limit);
}

export function buildMessages(rows: RowLike[], input: AssistInput) {
  const mediaName = input.media === 'video' ? '视频' : '图片';
  const refs = rows.map((r) => {
    let tags: string[] = [];
    try { tags = r.tags ? (JSON.parse(r.tags) as string[]) : []; } catch { tags = []; }
    return `#${r.id} [${r.title || clip(r.prompt, 24)}] 标签:${tags.join('、') || '无'} 模型:${r.model || '未知'}\n  正向：${clip(r.prompt, 500)}${r.negative_prompt ? `\n  负向：${clip(r.negative_prompt, 150)}` : ''}`;
  });
  const system = `你是「AtriAI」提示词库的 AI 助手，擅长为即梦（Seedream 图片 / Seedance 视频）写中文提示词。
下面是用户自己收藏的提示词（参考库），请学习它们的句式、镜头语言、风格词偏好和负向词习惯，但不要照抄整句。

参考库：
${refs.join('\n') || '（库还是空的，按通用最佳实践来写）'}

要求：
1. 根据用户的创作目标写一版可直接使用的${mediaName}提示词，风格贴近参考库；目标里没提的细节可合理补全。
2. ${input.media === 'video' ? '视频提示词要包含主体动作、镜头运动（推拉摇移）、节奏与氛围，必要时写时长和运镜顺序。' : '图片提示词要包含主体、场景、构图/视角、光线、风格、画质词，顺序清晰。'}
3. 给出一段配套的负向提示词（如：低质量、模糊、畸形、多余文字）。
4. 只输出 JSON，格式：{"prompt":"...","negativePrompt":"...","references":[参考库里的编号，如 12,31],"tips":"一句话说明思路"}`;
  const user = input.previous
    ? `这是我上一版：${input.previous.prompt}\n\n请按新的要求调整：${input.goal}`
    : `创作目标：${input.goal}${input.tags?.length ? `\n希望带上标签：${input.tags.join('、')}` : ''}${input.model ? `\n目标模型：${input.model}` : ''}`;
  const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [{ role: 'system', content: system }];
  for (const h of input.history || []) messages.push({ role: h.role, content: h.content });
  messages.push({ role: 'user', content: user });
  return messages;
}

export async function callAssist(cfg: Config, rows: RowLike[], input: AssistInput): Promise<AssistResult> {
  if (!cfg.ai.apiKey) throw new Error('未配置 AI：请在服务器 .env 里填写 AI_API_KEY 后重启');
  const refs = pickReferences(rows, input);
  const messages = buildMessages(refs, input);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 90_000);
  try {
    const res = await fetch(`${cfg.ai.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.ai.apiKey}` },
      body: JSON.stringify({ model: cfg.ai.model, messages, temperature: 0.7, response_format: { type: 'json_object' } }),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`AI 接口返回 ${res.status}：${text.slice(0, 200)}`);
    const usageRaw = JSON.parse(text).usage || {};
    const usage = { promptTokens: Number(usageRaw.prompt_tokens) || 0, completionTokens: Number(usageRaw.completion_tokens) || 0, totalTokens: Number(usageRaw.total_tokens) || 0 };
    let content = '';
    try { content = JSON.parse(text).choices[0].message.content as string; } catch { throw new Error('AI 返回格式异常'); }
    let parsed: { prompt?: string; negativePrompt?: string; references?: unknown };
    try {
      parsed = JSON.parse(content.replace(/^```json\s*|\s*```$/g, ''));
    } catch {
      throw new Error('AI 没有按要求返回 JSON，请重试');
    }
    const prompt = String(parsed.prompt || '').trim();
    if (!prompt) throw new Error('AI 没有给出提示词，请重试');
    const ids = Array.isArray(parsed.references) ? parsed.references.map(Number).filter((n) => refs.some((r) => r.id === n)) : [];
    const references = (ids.length ? ids.map((id) => refs.find((r) => r.id === id)!) : refs.slice(0, 3)).map((r) => ({ id: r.id, title: r.title || clip(r.prompt, 30) }));
    return { prompt, negativePrompt: String(parsed.negativePrompt || '').trim() || null, references, model: cfg.ai.model, usage };
  } finally {
    clearTimeout(timer);
  }
}
