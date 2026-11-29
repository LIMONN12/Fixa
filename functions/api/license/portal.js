// POST /api/license/portal { token } → { url } — ссылка в кабинет Paddle (отмена, смена карты, чеки)
import { handler, readJson, json, HttpError, rateLimit, verifyToken, paddle, ID_RE } from '../../../server/lib.js';

export const onRequestPost = handler(async ({ request, env }) => {
  rateLimit(request, 'portal', 10);
  const { token } = await readJson(request);
  const p = await verifyToken(env, token);
  if (!p || !ID_RE.ctm.test(p.cus || '')) throw new HttpError(401, 'Invalid token');
  const body = p.sub && ID_RE.sub.test(p.sub) ? { subscription_ids: [p.sub] } : {};
  const session = await paddle(env, `/customers/${p.cus}/portal-sessions`, { method: 'POST', body: JSON.stringify(body) });
  const url = session?.urls?.general?.overview;
  if (!url || !/^https:\/\/([a-z0-9-]+\.)*paddle\.(com|net)\//.test(url)) throw new HttpError(502, 'Portal unavailable');
  return json({ url });
});
