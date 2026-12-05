import { closeSync, mkdirSync, openSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { handleAccountRequest } from './account/http.mjs';
import { createAccountService } from './account/service.mjs';
import { createCatalogHandler } from './catalog/index.mjs';
import { replyJson } from './http.mjs';

export function createIrisFitServer({ databasePath, snapshotDir, now, sessionLifetime }) {
  if (databasePath !== ':memory:') {
    mkdirSync(dirname(databasePath), { recursive: true, mode: 0o700 });
    closeSync(openSync(databasePath, 'a', 0o600));
  }

  const db = new DatabaseSync(databasePath);
  try {
    db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    const account = createAccountService(db, { now, sessionLifetime });
    const handleCatalog = createCatalogHandler(db, snapshotDir);

    async function handle(request, response) {
      const pathname = request.url?.split('?', 1)[0];
      if (request.method === 'GET' && pathname === '/healthz') {
        request.resume();
        replyJson(response, 200, { ok: true });
      } else if (!handleCatalog(request, response, pathname) && !await handleAccountRequest(request, response, pathname, account)) {
        request.resume();
        replyJson(response, 404, { error: 'not-found' });
      }
    }

    const server = createServer({ requestTimeout: 15_000, headersTimeout: 8_000, maxHeaderSize: 8192 }, (request, response) => {
      void handle(request, response).catch(() => {
        if (!response.headersSent && !response.destroyed) replyJson(response, 500, { error: 'unavailable' });
        else response.destroy();
      });
    });
    server.once('close', () => db.close());
    return server;
  } catch (error) {
    db.close();
    throw error;
  }
}

if (import.meta.main) {
  const host = process.env.IRIS_FIT_HOST ?? '127.0.0.1';
  const port = Number(process.env.PORT ?? process.env.IRIS_FIT_PORT ?? '8787');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid Iris Fit port');
  // Keep the existing local account database as the default upgrade path.
  const databasePath = resolve(process.env.IRIS_FIT_DB ?? process.env.IRIS_FIT_ACCOUNT_DB ?? '.expo/iris-fit-accounts.sqlite');
  const server = createIrisFitServer({ databasePath });
  server.listen(port, host, () => console.log(`Iris Fit backend listening on ${host}:${port}`));
}
