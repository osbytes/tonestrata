import { createHash } from 'node:crypto';

/** Model libraries are for the few who set up a model, so they are fetched, and then kept, on first use. */
const isModelLibrary = ({ moduleIds = [] }) => {
  const modules = moduleIds.filter((id) => !id.startsWith('\0')).map((id) => id.replaceAll('\\', '/'));
  return (
    modules.some((id) => /\/node_modules\/(@ai-sdk|@openrouter|ai)\//.test(id)) &&
    modules.every((id) => id.includes('/node_modules/'))
  );
};

/**
 * Writes `sw.js`, which keeps a copy of the studio so it opens with no connection. Pages come from the network first,
 * so a new version is never hidden behind an old copy. Files in `assets` have their contents in their names, so a
 * copy of one is always right. An old copy stays until every page using it has closed, as those may still need its files.
 */
export function offline() {
  return {
    name: 'tonestrata-offline',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle)
        .filter((name) => name.startsWith('assets/') && !name.endsWith('.map'))
        .map((name) => `/${name}`)
        .sort();
      const later = files.filter((name) => isModelLibrary(bundle[name.slice(1)]));
      const first = files.filter((name) => !later.includes(name));
      const version = createHash('sha256').update(files.join()).digest('hex').slice(0, 12);
      const source = `const CACHE = 'tonestrata-${version}';
const FILES = ${JSON.stringify(['/', '/icon.svg', '/manifest.webmanifest', ...first])};
const LATER = ${JSON.stringify(later)};
addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)));
});
addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith('tonestrata-') && name !== CACHE).map((name) => caches.delete(name))))
      .then(() => clients.claim()),
  );
});
addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET' || origin !== location.origin) return;
  if (request.mode === 'navigate') {
    if (!/^\\/($|s\\/|p\\/)/.test(pathname)) return;
    event.respondWith(fetch(request).catch(() => caches.match('/')));
  } else if (FILES.includes(pathname) && pathname !== '/') {
    event.respondWith(caches.match(pathname).then((copy) => copy ?? fetch(request)));
  } else if (LATER.includes(pathname)) {
    event.respondWith(
      caches.match(pathname).then(
        (copy) =>
          copy ??
          fetch(request).then((response) => {
            const kept = response.clone();
            if (response.ok) event.waitUntil(caches.open(CACHE).then((cache) => cache.put(pathname, kept)));
            return response;
          }),
      ),
    );
  }
});
`;
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}
