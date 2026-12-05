const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const { mkdirSync, mkdtempSync, rmSync, rmdirSync } = require('node:fs');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');

const { createAccountClient, parseStoredAccountSession } = require('../src/account/accountClient.ts');
const { isValidAccountPassword, isValidAccountUsername } = require('../shared/accountRules.ts');

const { getBackendEndpoint, requireReleaseBackendEndpoint } = require('../shared/backendConfig.ts');

async function openServer(options) {
  const { createIrisFitServer } = await import('../server/index.mjs');
  const server = createIrisFitServer(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  return {
    url,
    client: createAccountClient(url),
    close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
  };
}

test('registers, restores, persists and revokes independent account sessions', async (t) => {
  const localCache = join(__dirname, '..', '.expo');
  mkdirSync(localCache, { recursive: true });
  const folder = mkdtempSync(join(localCache, 'account-test-'));
  const databasePath = join(folder, 'accounts.sqlite');
  t.after(() => {
    rmSync(databasePath, { force: true });
    rmdirSync(folder);
  });

  let account;
  let firstToken;
  const syntheticPassword = 'UnitTest passphrase 1!';
  const first = await openServer({ databasePath });
  try {
    const registered = await first.client.authenticate(' Sample-User ', syntheticPassword, true);
    assert.equal(registered.status, 'ok');
    account = registered.session.user;
    firstToken = registered.session.accessToken;
    assert.equal(account.username, 'sample-user');
    assert.equal((await first.client.authenticate('SAMPLE-user', syntheticPassword, true)).status, 'username-taken');
    assert.equal((await first.client.authenticate('unknown-user', syntheticPassword, false)).status, 'invalid-credentials');
    assert.equal((await first.client.authenticate(account.username, 'Wrong passphrase!', false)).status, 'invalid-credentials');
    assert.deepEqual((await first.client.restore(firstToken)).user, account);
  } finally {
    await first.close();
  }

  const db = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const credential = db.prepare('SELECT salt, password_hash FROM account').get();
    assert.equal(credential.salt.length, 16);
    assert.equal(credential.password_hash.length, 32);
    assert.equal(Buffer.from(credential.password_hash).includes(syntheticPassword), false);
    const storedTokenHash = db.prepare('SELECT token_hash FROM session').get().token_hash;
    assert.equal(storedTokenHash, createHash('sha256').update(firstToken).digest('hex'));
  } finally {
    db.close();
  }

  const second = await openServer({ databasePath });
  try {
    assert.deepEqual((await second.client.restore(firstToken)).user, account);
    const login = await second.client.authenticate('SAMPLE-USER', syntheticPassword, false);
    assert.equal(login.status, 'ok');
    assert.deepEqual(login.session.user, account);
    assert.notEqual(login.session.accessToken, firstToken);

    assert.equal(await second.client.revoke(firstToken), true);
    assert.deepEqual(await second.client.restore(firstToken), { status: 'invalid-session' });
    assert.deepEqual((await second.client.restore(login.session.accessToken)).user, account);
  } finally {
    await second.close();
  }
});

test('expires sessions and rejects invalid or oversized account input', async () => {
  let time = Date.now();
  const { client, url, close } = await openServer({ databasePath: ':memory:', now: () => time, sessionLifetime: 1000 });
  try {
    const rejected = await client.authenticate('a', 'too short', true);
    assert.equal(rejected.status, 'invalid-input');

    const oversized = await fetch(url + '/api/v1/accounts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'x'.repeat(4097),
    });
    assert.equal(oversized.status, 413);
    assert.equal(oversized.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await oversized.json(), { error: 'invalid-input' });

    const registered = await client.authenticate('sim-user', 'ExamplePassword456', true);
    assert.equal(registered.status, 'ok');
    time += 1000;
    assert.deepEqual(await client.restore(registered.session.accessToken), { status: 'invalid-session' });
  } finally {
    await close();
  }
});

test('account endpoint and stored session validation keep credentials bound to their service', () => {
  assert.equal(isValidAccountUsername('A.lice'), true);
  assert.equal(isValidAccountUsername('无效的用户名'), false);
  assert.equal(isValidAccountPassword(' '.repeat(10)), false);
  assert.equal(isValidAccountPassword(' not trimmed '), true);
  assert.equal(getBackendEndpoint(' https://accounts.example.com/ '), 'https://accounts.example.com');
  assert.equal(getBackendEndpoint(undefined), null);
  assert.equal(getBackendEndpoint('https://accounts.example.com/irisfit'), null);
  assert.equal(getBackendEndpoint('http://127.0.0.1:8787'), 'http://127.0.0.1:8787');
  assert.equal(getBackendEndpoint('http://10.0.2.2:8787'), null);
  assert.equal(getBackendEndpoint('http://127.0.0.1:8787@example.com'), null);
  assert.equal(getBackendEndpoint('https://accounts.example.com:70000'), null);
  assert.equal(getBackendEndpoint('https://accounts.example.com?token=sample'), null);

  const session = { endpoint: 'https://accounts.example.com', accessToken: 'a'.repeat(43), expiresAt: 1000 };
  const raw = JSON.stringify(session);
  assert.deepEqual(parseStoredAccountSession(raw, session.endpoint), session);
  assert.equal(parseStoredAccountSession(raw, 'https://other.example.com'), null);
  assert.equal(parseStoredAccountSession(JSON.stringify({ ...session, accessToken: 'invalid' }), session.endpoint), null);
});

test('the Android Release backend requires an explicit non-loopback HTTPS origin', () => {
  assert.equal(requireReleaseBackendEndpoint(' HTTPS://TEST.example.com:8443/ '), 'https://test.example.com:8443');
  for (const input of [
    undefined, '', 'http://127.0.0.1:8787', 'https://127.1', 'https://localhost',
    'https://device.localhost.', 'https://.', 'https://bad-.example.com', 'https://accounts.example.com/path',
    'https://accounts.example.com:70000', 'https://accounts.example.com?token=sample',
  ]) {
    assert.throws(() => requireReleaseBackendEndpoint(input), /Android Release requires EXPO_PUBLIC_IRIS_FIT_BACKEND_URL/);
  }
});
