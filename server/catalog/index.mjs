import { fileURLToPath } from 'node:url';
import { loadCatalogSnapshot, sha256 } from './snapshot.mjs';
import { initializeCatalog } from './store.mjs';

const defaultSnapshot = fileURLToPath(new URL('./snapshot/', import.meta.url));

export function createCatalogHandler(db, snapshotDir = defaultSnapshot) {
  const snapshot = loadCatalogSnapshot(snapshotDir);
  const catalog = initializeCatalog(db, snapshot);
  const body = Buffer.from(JSON.stringify(catalog));
  const etag = `"${sha256(body)}"`;
  const catalogHeaders = { 'Cache-Control': 'public, no-cache', ETag: etag };

  return function handleCatalogRequest(request, response, pathname) {
    if (request.method !== 'GET') return false;
    if (pathname === '/api/v1/catalog') {
      request.resume();
      const tags = request.headers['if-none-match']?.split(',').map(tag => tag.trim().replace(/^W\//u, ''));
      if (tags?.includes(etag) || tags?.includes('*')) {
        response.writeHead(304, catalogHeaders).end();
      } else {
        response.writeHead(200, {
          ...catalogHeaders,
          'Content-Type': 'application/json; charset=utf-8',
          'X-Content-Type-Options': 'nosniff',
          'Content-Length': body.length,
        }).end(body);
      }
      return true;
    }
    const png = snapshot.assets.get(pathname);
    if (!png) return false;
    request.resume();
    response.writeHead(200, {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Length': png.length,
    }).end(png);
    return true;
  };
}
