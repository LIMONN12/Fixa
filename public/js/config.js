// ⚙️ Публичные настройки. Здесь нет секретов — это видит любой посетитель.
// Секретные ключи (Paddle API key, приватный ключ лицензий) задаются только в Cloudflare → Settings → Variables.
export const CONFIG = {
  appName: 'Fixa',
  freeLimit: 3, // сколько текстов можно хранить бесплатно

  paddle: {
    environment: 'sandbox', // 'sandbox' для теста, 'production' для реальных денег
    clientToken: '', // Paddle → Developer tools → Authentication → Client-side token (test_… или live_…)
    prices: {
      yearly: '', // pri_…
      monthly: '', // pri_…
      lifetime: '', // pri_…
    },
    // Показываются, пока Paddle не вернул локализованные цены
    fallbackPrices: { yearly: '$14.99', monthly: '$2.99', lifetime: '$19.99' },
    trialDays: { yearly: 7 },
  },

  // Публичный ключ для проверки подписи лицензий (создаётся: node tools/genkeys.mjs)
  licensePublicKey: null,

  supportEmail: 'support@example.com',
  termsUrl: '/legal/terms.html',
  privacyUrl: '/legal/privacy.html',
  refundUrl: '/legal/refund.html',
};
