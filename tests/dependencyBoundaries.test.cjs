const assert = require('node:assert/strict');
const { existsSync, readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const src = path.join(root, 'src');
const native = path.join(root, 'modules/iris-fit/android/src/main/java/expo/modules/irisfit');

function sourceImports(file) {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  return source.statements
    .filter(statement => ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement))
    .map(statement => statement.moduleSpecifier?.text)
    .filter(Boolean);
}

function visitImports(entry, check, visited = new Set()) {
  if (visited.has(entry)) return;
  visited.add(entry);
  check(entry);
  for (const specifier of sourceImports(entry)) {
    if (!specifier.startsWith('.')) continue;
    const target = path.resolve(path.dirname(entry), specifier);
    const resolved = [target + '.ts', target + '.tsx', path.join(target, 'index.ts'), path.join(target, 'index.tsx')]
      .find(existsSync);
    if (resolved) visitImports(resolved, check, visited);
  }
}

test('navigation rules do not depend on application screens or UI components', () => {
  visitImports(path.join(src, 'navigation.ts'), file => {
    const relative = path.relative(root, file);
    assert.doesNotMatch(relative, /^(?:App\.tsx$|src\/(?:components|screens)\/)/);
  });
});

test('catalog modules do not depend on the cart implementation', () => {
  const catalog = path.join(src, 'catalog');
  const visited = new Set();
  for (const file of readdirSync(catalog).filter(file => /\.tsx?$/.test(file))) {
    visitImports(path.join(catalog, file), dependency => {
      assert.doesNotMatch(path.relative(src, dependency), /^cart\//);
    }, visited);
  }
});

test('the native texture verification entry point works independently of the photo session', () => {
  const bridge = readFileSync(path.join(native, 'IrisFitModule.kt'), 'utf8');
  const verify = bridge.match(/AsyncFunction\("verifyLensTexture"\)([\s\S]*?)(?=\n    AsyncFunction)/)?.[1];
  assert.ok(verify, 'Expo texture verification entry point is missing');
  assert.match(verify, /LensTextureStore\(context\.filesDir\)\.verify\(fileUri, expectedSha256\)/);
  const textureStore = readFileSync(path.join(native, 'LensTextureStore.kt'), 'utf8');
  assert.doesNotMatch(verify + textureStore, /\b(?:TryOnRenderer|PhotoPreviewCache|renderer|cacheDir)\b/);
});
