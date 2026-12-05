const { requireReleaseBackendEndpoint } = require('../shared/backendConfig.ts');

try {
  requireReleaseBackendEndpoint(process.env.EXPO_PUBLIC_IRIS_FIT_BACKEND_URL);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
