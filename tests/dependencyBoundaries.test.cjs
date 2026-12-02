const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const src = path.join(root, 'src');
const native = path.join(root, 'modules/iris-fit/android/src/main/java/expo/modules/irisfit');
const config = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile);
assert.ifError(config.error);
const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
const resolutionCache = ts.createModuleResolutionCache(root, file => file, options);

function projectPath(file) {
  return path.relative(root, file).split(path.sep).join('/');
}

function sourceImports(file) {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const imports = new Set();
  function add(literal) {
    if (literal && ts.isStringLiteralLike(literal)) imports.add(literal.text);
  }
  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      add(node.moduleSpecifier);
    } else if (ts.isExternalModuleReference(node)) {
      add(node.expression);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      add(node.argument.literal);
    } else if (ts.isCallExpression(node)
      && (node.expression.kind === ts.SyntaxKind.ImportKeyword
        || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      add(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return imports;
}

function visitImports(entry, check, visited = new Set()) {
  if (visited.has(entry)) return;
  visited.add(entry);
  check(entry);
  for (const specifier of sourceImports(entry)) {
    const { resolvedModule } = ts.resolveModuleName(specifier, entry, options, ts.sys, resolutionCache);
    if (!resolvedModule || resolvedModule.isExternalLibraryImport) continue;
    const target = resolvedModule.resolvedFileName;
    if (projectPath(target).startsWith('../')) continue;
    visitImports(target, check, visited);
  }
}

test('navigation rules do not depend on application screens or UI components', () => {
  visitImports(path.join(src, 'navigation.ts'), file => {
    assert.doesNotMatch(projectPath(file), /^(?:App\.tsx$|src\/(?:components|screens)\/)/);
  });
});

test('catalog modules do not depend on the cart implementation', () => {
  const catalog = path.join(src, 'catalog');
  const visited = new Set();
  for (const file of readdirSync(catalog).filter(file => /\.tsx?$/.test(file))) {
    visitImports(path.join(catalog, file), dependency => {
      assert.doesNotMatch(projectPath(dependency), /^src\/cart\//);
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
