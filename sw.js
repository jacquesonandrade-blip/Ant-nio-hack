// Service worker do Deck Master.
// Estratégia: responde na hora com o que está no cache e, em paralelo, busca a versão
// nova na rede para a próxima visita. Assim o app abre offline e não fica preso em
// uma versão antiga. Ao mudar a lista de arquivos, aumente o número do CACHE.
const CACHE = 'deck-master-v2';
const ASSETS = ['./', './index.html', './styles.css', './cards.js', './app.js', './manifest.json', './icon.svg'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(async cache => {
      const cached = await cache.match(req);
      const fresh = fetch(req)
        .then(res => { if (res.ok) cache.put(req, res.clone()); return res; })
        .catch(() => cached || cache.match('./index.html'));
      return cached || fresh;
    })
  );
});
