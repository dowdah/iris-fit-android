import { getBackendEndpoint } from '../shared/backendConfig.ts';

export const backendEndpoint = getBackendEndpoint(process.env.EXPO_PUBLIC_IRIS_FIT_BACKEND_URL);
