// Фейковый Paddle API для тестов: подменяет global fetch для запросов к *.paddle.com
export const PRICES = { yearly: 'pri_01yearly000000000000000000', monthly: 'pri_01monthly00000000000000000', lifetime: 'pri_01lifetime0000000000000000' };
const id = (p, s) => p + '_' + s.padEnd(26, '0').slice(0, 26);
export const IDS = {
  txnYearly: id('txn', '01yearlyok'), txnProcessing: id('txn', '01processing'), txnUnpaid: id('txn', '01canceled'),
  txnOther: id('txn', '01otherproduct'), txnLifetime: id('txn', '01lifetimeok'), txnRefunded: id('txn', '01refunded'),
  subActive: id('sub', '01active'), subCanceled: id('sub', '01canceled'), cus: id('ctm', '01customer'),
};
const now = Date.now();
const DATA = {
  transactions: {
    [IDS.txnYearly]: { id: IDS.txnYearly, status: 'completed', customer_id: IDS.cus, subscription_id: IDS.subActive, items: [{ price: { id: PRICES.yearly } }] },
    [IDS.txnProcessing]: { id: IDS.txnProcessing, status: 'ready', customer_id: IDS.cus, items: [{ price: { id: PRICES.yearly } }] },
    [IDS.txnUnpaid]: { id: IDS.txnUnpaid, status: 'canceled', customer_id: IDS.cus, items: [{ price: { id: PRICES.yearly } }] },
    [IDS.txnOther]: { id: IDS.txnOther, status: 'completed', customer_id: IDS.cus, items: [{ price: { id: 'pri_somethingelse' } }] },
    [IDS.txnLifetime]: { id: IDS.txnLifetime, status: 'completed', customer_id: IDS.cus, items: [{ price: { id: PRICES.lifetime } }], details: { totals: { grand_total: '1999' }, adjusted_totals: { grand_total: '1999' } } },
    [IDS.txnRefunded]: { id: IDS.txnRefunded, status: 'completed', customer_id: IDS.cus, items: [{ price: { id: PRICES.lifetime } }], details: { totals: { grand_total: '1999' }, adjusted_totals: { grand_total: '0' } } },
  },
  subscriptions: {
    [IDS.subActive]: { id: IDS.subActive, status: 'active', customer_id: IDS.cus, items: [{ price: { id: PRICES.yearly } }], current_billing_period: { ends_at: new Date(now + 300 * 864e5).toISOString() } },
    [IDS.subCanceled]: { id: IDS.subCanceled, status: 'canceled', customer_id: IDS.cus, items: [{ price: { id: PRICES.yearly } }], current_billing_period: { ends_at: new Date(now - 864e5).toISOString() } },
  },
};
export const calls = [];

export function installMockPaddle(realFetch = globalThis.fetch) {
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (url.hostname.endsWith('.example')) {
      // Фейковая статья для теста импорта по ссылке
      return new Response(`<html><head><title>Test article</title><meta property="og:title" content="Статья для теста"></head><body>
        <nav><a href="/">Menu</a> Home News Sport</nav>
        <article><h1>Статья для теста</h1><p>Первый абзац статьи достаточно длинный, чтобы пройти фильтр мусора.</p>
        <p>Второй абзац статьи <script>window.__pwned=9</script> тоже длинный и содержательный.</p></article>
        <footer>© 2026 Footer text that should be skipped by reader mode.</footer></body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
    if (!url.hostname.endsWith('paddle.com')) return realFetch(input, init);
    calls.push({ url: url.toString(), method: init.method || 'GET', auth: init.headers?.Authorization });
    if (init.headers?.Authorization !== 'Bearer test_key') return new Response('{"error":{}}', { status: 403 });
    const m = /^\/(transactions|subscriptions)\/([\w]+)$/.exec(url.pathname);
    if (m) {
      const obj = DATA[m[1]][m[2]];
      return obj ? Response.json({ data: obj }) : new Response('{}', { status: 404 });
    }
    const p = /^\/customers\/(ctm_\w+)\/portal-sessions$/.exec(url.pathname);
    if (p && init.method === 'POST') return Response.json({ data: { urls: { general: { overview: 'https://customer-portal.paddle.com/cpl_test' } } } });
    return new Response('{}', { status: 404 });
  };
}

export async function testEnv() {
  const { privateKey, publicKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const priv = await crypto.subtle.exportKey('jwk', privateKey);
  const pub = await crypto.subtle.exportKey('jwk', publicKey);
  delete pub.key_ops; delete pub.ext;
  return {
    env: { PADDLE_ENV: 'sandbox', PADDLE_API_KEY: 'test_key', PRICE_YEARLY: PRICES.yearly, PRICE_MONTHLY: PRICES.monthly, PRICE_LIFETIME: PRICES.lifetime, LICENSE_PRIVATE_JWK: JSON.stringify(priv) },
    pub,
  };
}
