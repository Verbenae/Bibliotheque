const CACHE = 'biblio-v1';
const FICHIERS = ['./', 'index.html', 'app.js', 'manifest.json', 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHIERS))));
// Réseau d'abord pour les fichiers de l'application, cache si hors connexion
self.addEventListener('fetch', e => {
  e.respondWith(fetch(e.request).then(r => {
    if (FICHIERS.some(f => new URL(f, self.location).href === e.request.url)) {
      const copie = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copie));
    }
    return r;
  }).catch(() => caches.match(e.request)));
});
