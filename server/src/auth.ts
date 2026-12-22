import type { FastifyReply, FastifyRequest } from 'fastify';

export function requireToken(req: FastifyRequest, reply: FastifyReply, token: string): boolean {
  const auth = String(req.headers.authorization || '');
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const headerToken = String(req.headers['x-auth-token'] || '').trim();
  const queryToken = String((req.query as { token?: string } | undefined)?.token || '').trim();
  const presented = bearer || headerToken || queryToken;
  if (presented && presented === token) return true;
  reply.code(401).send({ error: '未授权：缺少或错误的访问令牌' });
  return false;
}
