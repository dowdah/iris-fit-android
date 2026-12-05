const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } = require('node:fs');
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
  writeFileSync(path.join(directory, 'adb'), `#!/bin/sh
if [ "$1" = devices ]; then
  printf 'List of devices attached\\n%s\\n' "$IRISFIT_TEST_ADB_DEVICES"
  exit 0
fi
test "$ANDROID_SERIAL" = "$2" || exit 1
printf '%s\\n' "$@"
`, { mode: 0o700 });
  writeFileSync(path.join(directory, 'expo'), `#!/bin/sh
test "$ANDROID_SERIAL" = "$3" || exit 1
printf '%s\\n' "$@"
`, { mode: 0o700 });
  const env = {
    ...process.env,
    PATH: `${directory}${path.delimiter}${process.env.PATH}`,
    ANDROID_SERIAL: 'other-device',
    IRISFIT_TEST_ADB_DEVICES: '',
  };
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

  const wireless = 'adb-1806aaaa-mNvg8y._adb-tls-connect._tcp';
  const otherDevices = [
    'adb-11806aaaa-mNvg8y._adb-tls-connect._tcp\tdevice',
    'adb-1806aaaa-extra-mNvg8y._adb-tls-connect._tcp\tdevice',
    'adb-1806aaaa-mNvg8y._adb-tls-pairing._tcp\tdevice',
    'adb-1806aaaa-Pu7xt2._adb-tls-connect._tcp\toffline',
  ];
  for (const [projectDevices, expected] of [
    [[`${wireless}\tdevice`, '1806aaaa\toffline'], wireless],
    [[`${wireless}\tdevice`, '1806aaaa\tdevice'], '1806aaaa'],
    [[], '1806aaaa'],
  ]) {
    env.IRISFIT_TEST_ADB_DEVICES = [...otherDevices, ...projectDevices].join('\n');
    const state = adb('device-adb', 'get-state');
    assert.equal(state.status, 0, state.stderr);
    assert.deepEqual(state.stdout.trimEnd().split('\n'), ['-s', expected, 'get-state']);
    const runAndroid = spawnSync('sh', ['-c', androidCommand], { cwd: root, env, encoding: 'utf8' });
    assert.equal(runAndroid.status, 0, runAndroid.stderr);
    assert.deepEqual(runAndroid.stdout.trimEnd().split('\n'), ['run:android', '--device', expected]);
  }
});

test('device wrapper falls back to repo Expo and ANDROID_HOME adb and pins ANDROID_SERIAL', t => {
  const workspace = mkdtempSync(path.join(tmpdir(), 'irisfit-wrapper-'));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  const toolBin = path.join(workspace, 'tool-bin');
  const sdkRoot = path.join(workspace, 'sdk');
  const scriptsDir = path.join(workspace, 'scripts');
  const localBin = path.join(workspace, 'node_modules/.bin');
  mkdirSync(toolBin, { recursive: true });
  mkdirSync(path.join(sdkRoot, 'platform-tools'), { recursive: true });
  mkdirSync(scriptsDir, { recursive: true });
  mkdirSync(localBin, { recursive: true });

  const dirnamePath = spawnSync('/bin/sh', ['-c', 'command -v dirname'], { encoding: 'utf8' }).stdout.trim();
  assert.ok(dirnamePath, 'expected dirname binary on host');
  symlinkSync(dirnamePath, path.join(toolBin, 'dirname'));
  copyFileSync(path.join(root, 'scripts/device-adb.sh'), path.join(scriptsDir, 'device-adb.sh'));
  writeFileSync(path.join(sdkRoot, 'platform-tools/adb'), '#!/bin/sh\nprintf "serial=%s\\n" "$ANDROID_SERIAL"\nprintf "%s\\n" "$@"\n', { mode: 0o700 });
  writeFileSync(path.join(localBin, 'expo'), '#!/bin/sh\nprintf "serial=%s\\n" "$ANDROID_SERIAL"\nprintf "%s\\n" "$@"\n', { mode: 0o700 });

  const envWithSdk = { PATH: toolBin, ANDROID_HOME: sdkRoot, ANDROID_SERIAL: 'other-device' };
  const adbFallback = spawnSync('/bin/sh', [path.join(scriptsDir, 'device-adb.sh'), 'reverse', 'tcp:8787', 'tcp:8787'], {
    cwd: workspace,
    env: envWithSdk,
    encoding: 'utf8',
  });
  assert.equal(adbFallback.status, 0, adbFallback.stderr);
  assert.deepEqual(adbFallback.stdout.trimEnd().split('\n'), [
    'serial=1806aaaa', '-s', '1806aaaa', 'reverse', 'tcp:8787', 'tcp:8787',
  ]);

  const expoFallback = spawnSync('/bin/sh', [path.join(scriptsDir, 'device-adb.sh'), 'run-expo', '--variant', 'release'], {
    cwd: workspace,
    env: envWithSdk,
    encoding: 'utf8',
  });
  assert.equal(expoFallback.status, 0, expoFallback.stderr);
  assert.deepEqual(expoFallback.stdout.trimEnd().split('\n'), [
    'serial=1806aaaa', 'run:android', '--device', '1806aaaa', '--variant', 'release',
  ]);

  const missingAdb = spawnSync('/bin/sh', [path.join(scriptsDir, 'device-adb.sh'), 'get-state'], {
    cwd: workspace,
    env: { PATH: toolBin, ANDROID_SERIAL: 'other-device' },
    encoding: 'utf8',
  });
  assert.equal(missingAdb.status, 127);
  assert.equal(missingAdb.stdout, '');
});
