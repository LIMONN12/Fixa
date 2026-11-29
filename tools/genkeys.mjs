// Генерирует пару ключей для подписи лицензий.
// Запуск: node tools/genkeys.mjs
//  - PRIVATE → в Cloudflare как секрет LICENSE_PRIVATE_JWK (никому не показывайте)
//  - PUBLIC  → в public/js/config.js в поле licensePublicKey
const { privateKey, publicKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const priv = await crypto.subtle.exportKey('jwk', privateKey);
const pub = await crypto.subtle.exportKey('jwk', publicKey);
delete pub.key_ops; delete pub.ext;
console.log('\n=== LICENSE_PRIVATE_JWK (secret, Cloudflare → Settings → Variables and Secrets → Encrypt) ===\n');
console.log(JSON.stringify(priv));
console.log('\n=== licensePublicKey (paste into public/js/config.js) ===\n');
console.log(JSON.stringify(pub));
console.log();
