const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');

test('bundled upstream model and test photo match verified assets', () => {
  const manifest = readFileSync(path.join(root, 'third-party/mediapipe.sha256'), 'utf8').trimEnd();
  for (const line of manifest.split('\n')) {
    const entry = /^([\da-f]{64})  (.+)$/.exec(line);
    assert.ok(entry, 'expected a SHA-256 digest and repository-relative asset path');
    const [, expected, asset] = entry;
    const contents = readFileSync(path.join(root, asset));
    assert.equal(createHash('sha256').update(contents).digest('hex'), expected, asset);
  }
});

test('local-only artifacts remain ignored and untracked', t => {
  const gitRoot = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: root, encoding: 'utf8' });
  assert.ifError(gitRoot.error);
  if (gitRoot.status !== 0) {
    if (!process.env.GITHUB_ACTIONS && /not a git repository/.test(gitRoot.stderr)) {
      return t.skip('Git index is unavailable in a source archive');
    }
    assert.fail(gitRoot.stderr);
  }
  assert.equal(path.resolve(gitRoot.stdout.trim()), root);
  const tracked = spawnSync('git', ['ls-files', '-z', '--', 'doc/local'], { cwd: root, encoding: 'utf8' });
  assert.equal(tracked.status, 0, tracked.stderr);
  assert.equal(tracked.stdout, '', 'doc/local may contain local test data or operating details');
  const ignored = spawnSync('git', ['check-ignore', '-q', '--no-index', 'doc/local/probe'], { cwd: root });
  assert.equal(ignored.status, 0, 'doc/local must be ignored');
});

test('project ADB entry points always select the dedicated device', t => {
  const directory = mkdtempSync(path.join(tmpdir(), 'irisfit-adb-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  writeFileSync(path.join(directory, 'adb'), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o700 });
  writeFileSync(path.join(directory, 'expo'), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o700 });
  const env = { ...process.env, PATH: `${directory}${path.delimiter}${process.env.PATH}`, ANDROID_SERIAL: 'other-device' };
  const adb = (script, ...args) => spawnSync('sh', [`scripts/${script}.sh`, ...args], { cwd: root, env, encoding: 'utf8' });

  const install = adb('device-adb', 'install', '--', 'file with spaces.apk');
  assert.equal(install.status, 0, install.stderr);
  assert.deepEqual(install.stdout.trimEnd().split('\n'), ['-s', '1806aaaa', 'install', '--', 'file with spaces.apk']);
  const arm = adb('live-preview-fault', 'arm', 'gpu');
  assert.equal(arm.status, 0, arm.stderr);
  assert.deepEqual(arm.stdout.trimEnd().split('\n'), [
    '-s', '1806aaaa', 'shell', 'run-as', 'io.github.dowdah.irisfit', 'touch', 'files/irisfit-live-fault-gpu',
  ]);
  const androidCommand = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).scripts.android;
  const expo = spawnSync('sh', ['-c', androidCommand], { cwd: root, env, encoding: 'utf8' });
  assert.equal(expo.status, 0, expo.stderr);
  assert.deepEqual(expo.stdout.trimEnd().split('\n'), ['run:android', '--device', '1806aaaa']);
  const expoFlags = adb('device-adb', 'run-expo', '--variant', 'release');
  assert.equal(expoFlags.status, 0, expoFlags.stderr);
  assert.deepEqual(expoFlags.stdout.trimEnd().split('\n'), ['run:android', '--device', '1806aaaa', '--variant', 'release']);
  for (const option of ['--device', '--device=another', '-d']) {
    const override = adb('device-adb', 'run-expo', option);
    assert.equal(override.status, 2);
    assert.equal(override.stdout, '');
  }
  for (const args of [['-s', 'another', 'shell'], ['kill-server'], ['devices']]) {
    const blocked = adb('device-adb', ...args);
    assert.equal(blocked.status, 2);
    assert.equal(blocked.stdout, '');
  }
});
