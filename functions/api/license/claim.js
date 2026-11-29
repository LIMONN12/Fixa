// POST /api/license/claim { transactionId } → { token }
// Активирует Pro после оплаты или восстанавливает покупку по ID транзакции из чека Paddle.
import { handler, readJson, json, HttpError, rateLimit, paddle, planForPrice, tokenForSubscription, tokenForLifetime, ID_RE } from '../../../server/lib.js';

export const onRequestPost = handler(async ({ request, env }) => {
  rateLimit(request, 'claim', 15);
  const { transactionId } = await readJson(request);
  if (typeof transactionId !== 'string' || !ID_RE.txn.test(transactionId)) throw new HttpError(400, 'Invalid transaction ID');

  const txn = await paddle(env, `/transactions/${transactionId}`);
  if (txn.status === 'ready' || txn.status === 'billed' || txn.status === 'draft') throw new HttpError(409, 'Payment is still processing');
  if (txn.status !== 'paid' && txn.status !== 'completed') throw new HttpError(403, 'Transaction is not paid');

  const plan = (txn.items || []).map((i) => planForPrice(env, i.price?.id || i.price_id)).find(Boolean);
  if (!plan) throw new HttpError(403, 'This transaction is not for Fixa Pro');

  let token;
  if (plan === 'lifetime') {
    token = await tokenForLifetime(env, txn.id);
  } else {
    if (!txn.subscription_id) throw new HttpError(409, 'Subscription is being created');
    token = await tokenForSubscription(env, txn.subscription_id, { plan, txn: txn.id });
  }
  return json({ token, plan });
});
