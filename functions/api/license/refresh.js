// POST /api/license/refresh { token } → { token }
// Продлевает токен подписки, если она всё ещё активна в Paddle.
import { handler, readJson, json, HttpError, rateLimit, verifyToken, tokenForSubscription, tokenForLifetime } from '../../../server/lib.js';

const MAX_STALE_MS = 400 * 86_400_000; // старые токены (больше ~года без обновления) не принимаем

export const onRequestPost = handler(async ({ request, env }) => {
  rateLimit(request, 'refresh', 30);
  const { token } = await readJson(request);
  const p = await verifyToken(env, token);
  if (!p) throw new HttpError(401, 'Invalid token');
  if (Date.now() - p.exp > MAX_STALE_MS) throw new HttpError(401, 'Token too old');

  if (p.plan === 'lifetime') {
    return json({ token: await tokenForLifetime(env, p.txn) });
  }
  if (!p.sub) throw new HttpError(401, 'Invalid token');
  return json({ token: await tokenForSubscription(env, p.sub, { plan: p.plan, txn: p.txn }) });
});
