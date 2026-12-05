import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

import { normaliseAccountUsername } from '../../shared/accountRules.ts';

const SESSION_LIFETIME_MS = 14 * 24 * 60 * 60 * 1000;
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

export function createAccountService(db, { now = Date.now, sessionLifetime = SESSION_LIFETIME_MS } = {}) {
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

  async function authenticate(credentials, creating) {
    const time = now();
    if (time - windowStarted >= WINDOW_MS) {
      windowStarted = time;
      attempts = 0;
    }
    if (attempts >= PASSWORD_ATTEMPT_LIMIT || activeHashes >= MAX_CONCURRENT_HASHES) {
      return { error: 'busy', retryAfter: attempts >= PASSWORD_ATTEMPT_LIMIT ? '60' : '1' };
    }
    attempts += 1;
    activeHashes += 1;
    try {
      const username = normaliseAccountUsername(credentials.username);
      const { password } = credentials;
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
        return session ? { session } : { error: 'username-taken' };
      }

      const account = findAccount.get(username);
      const suppliedHash = await hashPassword(password, account?.salt ?? dummySalt);
      const matches = timingSafeEqual(suppliedHash, account?.password_hash ?? dummyHash);
      if (!account || !matches) {
        return { error: 'invalid-credentials' };
      }
      return { session: issueSession({ id: account.id, username: account.username }) };
    } finally {
      activeHashes -= 1;
    }
  }

  return {
    authenticate,
    restore(accessToken) {
      const session = findSession.get(hashToken(accessToken), now());
      return session ? { user: { id: session.id, username: session.username }, expiresAt: session.expiresAt } : null;
    },
    revoke(accessToken) {
      deleteSession.run(hashToken(accessToken));
    },
  };
}
