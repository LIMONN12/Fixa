// Генерация ключей лицензий в браузере (CSP запрещает inline-скрипты, поэтому отдельный файл)
addEventListener('DOMContentLoaded', () => {
  const $ = (id) => document.getElementById(id);
  $('go').onclick = async () => {
    const { privateKey, publicKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const priv = await crypto.subtle.exportKey('jwk', privateKey);
    const pub = await crypto.subtle.exportKey('jwk', publicKey);
    delete pub.key_ops; delete pub.ext;
    $('priv').value = JSON.stringify(priv);
    $('pub').value = JSON.stringify(pub);
  };
  const copy = (id, btn) => async () => { await navigator.clipboard.writeText($(id).value); btn.textContent = 'Скопировано ✓'; };
  $('cp1').onclick = copy('priv', $('cp1'));
  $('cp2').onclick = copy('pub', $('cp2'));
});
