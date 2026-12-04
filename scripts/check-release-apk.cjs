const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const apk = path.resolve(process.argv[2] ?? path.join(root, 'android/app/build/outputs/apk/release/app-release.apk'));
const entries = execFileSync('unzip', ['-Z1', apk], { encoding: 'utf8' }).trimEnd().split('\n');
const abis = entries.flatMap(entry => /^lib\/([^/]+)\/[^/]+\.so$/.exec(entry)?.[1] ?? []);
assert.deepEqual([...new Set(abis)], ['arm64-v8a'], 'Release APK must contain ARM64 libraries only');
assert.ok(entries.includes('assets/index.android.bundle'), 'Release APK must bundle JavaScript for offline launch');
const bundle = execFileSync('unzip', ['-p', apk, 'assets/index.android.bundle'], { maxBuffer: 32 * 1024 * 1024 });
assert.ok(bundle.length > 0, 'Release APK JavaScript bundle must not be empty');
assert.ok(!entries.some(entry => entry.startsWith('assets/irisfit/fixtures/')),
  'Release APK must omit the debug fixtures');

const model = 'assets/irisfit/face_landmarker.task';
assert.ok(entries.includes(model), 'Release APK must include the face model');
const bundledModel = execFileSync('unzip', ['-p', apk, model], { maxBuffer: 16 * 1024 * 1024 });
const sourceModel = readFileSync(path.join(root, 'modules/iris-fit/android/src/main', model));
assert.ok(bundledModel.equals(sourceModel), 'Release APK model must match the checked-in model');
console.log('Checked ARM64 Release APK');
