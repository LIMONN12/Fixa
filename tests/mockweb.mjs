// Фейковые сайты для теста импорта по ссылке (хосты *.example)
export function installMockWeb(realFetch = globalThis.fetch) {
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (url.hostname.endsWith('.example')) {
      return new Response(`<html><head><title>Test article</title><meta property="og:title" content="Статья для теста"></head><body>
        <nav><a href="/">Menu</a> Home News Sport</nav>
        <article><h1>Статья для теста</h1><p>Первый абзац статьи достаточно длинный, чтобы пройти фильтр мусора.</p>
        <p>Второй абзац статьи <script>window.__pwned=9</script> тоже длинный и содержательный.</p></article>
        <footer>© 2026 Footer text that should be skipped by reader mode.</footer></body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
    return realFetch(input, init);
  };
}
