const { existsSync } = require('node:fs');
const { registerHooks } = require('node:module');
const { fileURLToPath, pathToFileURL } = require('node:url');

const sourceRoot = new URL('../src/', pathToFileURL(__filename)).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL?.startsWith(sourceRoot)) {
      const file = new URL(specifier + '.ts', context.parentURL);
      if (file.href.startsWith(sourceRoot) && existsSync(fileURLToPath(file))) {
        return { ...nextResolve(file.href, context), format: 'module-typescript' };
      }
    }
    return nextResolve(specifier, context);
  },
});
