const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// Node 24's worker_threads file-descriptor tracking races with concurrent
// fs.readFileSync in Metro transform workers during release bundling (EBADF).
// Use child-process workers instead.
config.transformer.unstable_workerThreads = false;

module.exports = config;
