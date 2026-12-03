import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { closeSync, mkdirSync, openSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';

import { isValidAccountPassword, isValidAccountUsername, normaliseAccountUsername } from '../src/account/accountRules.ts';

const SESSION_LIFETIME_MS = 14 * 24 * 60 * 60 * 1000;
const BODY_LIMIT_BYTES = 4096;
const WINDOW_MS = 60_000;
const PASSWORD_ATTEMPT_LIMIT = 30;
const MAX_CONCURRENT_HASHES = 4;
const deriveKey = promisify(scrypt);
const derivationOptions = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

function hashPassword(password, salt) {
  return deriveKey(password, salt, 32, derivationOptions);
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function reply(response, status, body) {
  response.writeHead(status, {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(body === undefined ? undefined : JSON.stringify(body));
}

async function readCredentials(request) {
  if (Number(request.headers['content-length']) > BODY_LIMIT_BYTES) {
    request.resume();
    return { error: 413 };
  }
  if (!/^application\/json(?:\s*;|$)/iu.test(request.headers['content-type'] ?? '')) {
    request.resume();
    return { error: 415 };
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    total += chunk.length;
    if (total > BODY_LIMIT_BYTES) {
      request.resume();
      return { error: 413 };
    }
    chunks.push(chunk);
  }

  try {
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
    if (typeof value?.username === 'string' && isValidAccountUsername(value.username)
      && typeof value?.password === 'string' && isValidAccountPassword(value.password)) {
      return { username: normaliseAccountUsername(value.username), password: value.password };
    }
  } catch {
    // Invalid input receives the same response as missing credential fields.
  }
  return { error: 400 };
}

function openAccounts(databasePath) {
  if (databasePath !== ':memory:') {
    mkdirSync(dirname(databasePath), { recursive: true, mode: 0o700 });
    closeSync(openSync(databasePath, 'a', 0o600));
  }
  const db = new DatabaseSync(databasePath);
  db.exec(
    'PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;'
    + 'CREATE TABLE IF NOT EXISTS account ('
    + ' id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, salt BLOB NOT NULL,'
    + ' password_hash BLOB NOT NULL'
    + ') STRICT;'
    + 'CREATE TABLE IF NOT EXISTS session ('
    + ' token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,'
    + ' expires_at INTEGER NOT NULL'
    + ') STRICT;'
    + 'CREATE INDEX IF NOT EXISTS session_expiry ON session(expires_at);',
  );
  return db;
}

export function createAccountServer({ databasePath, now = Date.now, sessionLifetime = SESSION_LIFETIME_MS }) {
  const db = openAccounts(databasePath);
  const findAccount = db.prepare('SELECT id, username, salt, password_hash FROM account WHERE username = ?');
  const addAccount = db.prepare('INSERT INTO account VALUES (?, ?, ?, ?) ON CONFLICT(username) DO NOTHING');
  const addSession = db.prepare('INSERT INTO session VALUES (?, ?, ?)');
  const findSession = db.prepare(
    'SELECT account.id, account.username, session.expires_at AS expiresAt FROM session'
    + ' JOIN account ON account.id = session.account_id WHERE token_hash = ? AND expires_at > ?',
  );
  const deleteSession = db.prepare('DELETE FROM session WHERE token_hash = ?');
  const deleteExpired = db.prepare('DELETE FROM session WHERE expires_at <= ?');
  const dummySalt = randomBytes(16);
  const dummyHash = randomBytes(32);
  let activeHashes = 0;
  let windowStarted = now();
  let attempts = 0;

  function issueSession(user) {
    const time = now();
    deleteExpired.run(time);
    const accessToken = randomBytes(32).toString('base64url');
    const expiresAt = time + sessionLifetime;
    addSession.run(hashToken(accessToken), user.id, expiresAt);
    return { accessToken, expiresAt, user };
  }

  async function authenticate(request, response, creating) {
    const credentials = await readCredentials(request);
    if (credentials.error) {
      return reply(response, credentials.error, { error: 'invalid-input' });
    }

    const time = now();
    if (time - windowStarted >= WINDOW_MS) {
      windowStarted = time;
      attempts = 0;
    }
    if (attempts >= PASSWORD_ATTEMPT_LIMIT || activeHashes >= MAX_CONCURRENT_HASHES) {
      response.setHeader('Retry-After', attempts >= PASSWORD_ATTEMPT_LIMIT ? '60' : '1');
      return reply(response, 429, { error: 'busy' });
    }
    attempts += 1;
    activeHashes += 1;
    try {
      const { username, password } = credentials;
      if (creating) {
        const salt = randomBytes(16);
        const passwordHash = await hashPassword(password, salt);
        const user = { id: randomUUID(), username };
        db.exec('BEGIN IMMEDIATE');
        let session;
        try {
          if (addAccount.run(user.id, username, salt, passwordHash).changes > 0) {
            session = issueSession(user);
          }
          db.exec('COMMIT');
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
        return session
          ? reply(response, 201, session)
          : reply(response, 409, { error: 'username-taken' });
      }

      const account = findAccount.get(username);
      const suppliedHash = await hashPassword(password, account?.salt ?? dummySalt);
      const matches = timingSafeEqual(suppliedHash, account?.password_hash ?? dummyHash);
      if (!account || !matches) {
        return reply(response, 401, { error: 'invalid-credentials' });
      }
      return reply(response, 200, issueSession({ id: account.id, username: account.username }));
    } finally {
      activeHashes -= 1;
    }
  }

  async function handle(request, response) {
    const { method, url } = request;
    if (method === 'GET' && url === '/health') {
      request.resume();
      return reply(response, 200, { ok: true });
    }
    if (method === 'POST' && url === '/v1/accounts') return authenticate(request, response, true);
    if (method === 'POST' && url === '/v1/session') return authenticate(request, response, false);
    if (url === '/v1/session' && (method === 'GET' || method === 'DELETE')) {
      request.resume();
      const accessToken = /^Bearer ([A-Za-z0-9_-]{43})$/u.exec(request.headers.authorization ?? '')?.[1];
      if (!accessToken) return reply(response, 401, { error: 'invalid-session' });
      const tokenHash = hashToken(accessToken);
      if (method === 'DELETE') {
        deleteSession.run(tokenHash);
        return reply(response, 204);
      }
      const session = findSession.get(tokenHash, now());
      return session
        ? reply(response, 200, { user: { id: session.id, username: session.username }, expiresAt: session.expiresAt })
        : reply(response, 401, { error: 'invalid-session' });
    }
    request.resume();
    return reply(response, 404, { error: 'not-found' });
  }

  const server = createServer({ requestTimeout: 15_000, headersTimeout: 8_000, maxHeaderSize: 8192 }, (request, response) => {
    void handle(request, response).catch(() => {
      if (!response.headersSent && !response.destroyed) reply(response, 500, { error: 'unavailable' });
    });
  });
  server.once('close', () => db.close());
  return server;
}

if (import.meta.main) {
  const port = Number(process.env.IRIS_FIT_ACCOUNT_PORT ?? '8787');
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid IRIS_FIT_ACCOUNT_PORT');
  }
  const databasePath = resolve(process.env.IRIS_FIT_ACCOUNT_DB ?? '.expo/iris-fit-accounts.sqlite');
  const server = createAccountServer({ databasePath });
  server.listen(port, '127.0.0.1', () => {
    console.log('Iris Fit account service listening at http://127.0.0.1:' + port);
  });
}
