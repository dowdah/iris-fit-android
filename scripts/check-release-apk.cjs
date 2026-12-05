const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { requireReleaseBackendEndpoint } = require('../shared/backendConfig.ts');

const configuredBackend = process.env.EXPO_PUBLIC_IRIS_FIT_BACKEND_URL;
requireReleaseBackendEndpoint(configuredBackend);

const root = path.resolve(__dirname, '..');
const apk = path.resolve(process.argv[2] ?? path.join(root, 'android/app/build/outputs/apk/release/app-release.apk'));
const entries = execFileSync('unzip', ['-Z1', apk], { encoding: 'utf8' }).trimEnd().split('\n');
const abis = entries.flatMap(entry => /^lib\/([^/]+)\/[^/]+\.so$/.exec(entry)?.[1] ?? []);
assert.deepEqual([...new Set(abis)], ['arm64-v8a'], 'Release APK must contain ARM64 libraries only');
assert.ok(entries.includes('assets/index.android.bundle'), 'Release APK must bundle JavaScript for offline launch');
const bundle = execFileSync('unzip', ['-p', apk, 'assets/index.android.bundle'], { maxBuffer: 32 * 1024 * 1024 });
assert.ok(bundleContainsBackend(bundle, configuredBackend), 'Release APK must bundle the configured HTTPS backend origin');
assert.ok(!entries.some(entry => entry.startsWith('assets/irisfit/fixtures/')),
  'Release APK must omit the debug fixtures');

const model = 'assets/irisfit/face_landmarker.task';
assert.ok(entries.includes(model), 'Release APK must include the face model');
const bundledModel = execFileSync('unzip', ['-p', apk, model], { maxBuffer: 16 * 1024 * 1024 });
const sourceModel = readFileSync(path.join(root, 'modules/iris-fit/android/src/main', model));
assert.ok(bundledModel.equals(sourceModel), 'Release APK model must match the checked-in model');
console.log('Checked ARM64 Release APK');

function bundleContainsBackend(bundle, backend) {
  const compilerPackage = require.resolve('hermes-compiler/package.json', {
    paths: [path.dirname(require.resolve('react-native/package.json'))],
  });
  const platform = process.platform === 'darwin' ? 'osx-bin' : 'linux64-bin';
  const compiler = path.join(path.dirname(compilerPackage), 'hermesc', platform, 'hermesc');
  const temporary = mkdtempSync(path.join(tmpdir(), 'irisfit-bundle-'));
  try {
    const file = path.join(temporary, 'index.android.hbc');
    writeFileSync(file, bundle);
    const dump = execFileSync(compiler, ['-b', '-dump-bytecode', '-pretty-disassemble=0', file], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    // Hermes stores overlapping strings together. Match the full string-table entry.
    const strings = dump.split('Global String Table:\n')[1]?.split('\n\n')[0] ?? '';
    return strings.split('\n').some(line => /^s[0-9]+\[ASCII, [^\]]+\]: (.*)$/u.exec(line)?.[1] === backend);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}
