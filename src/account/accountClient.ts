export type AccountUser = { id: string; username: string };

export type AccountResult =
  | 'ok'
  | 'invalid-credentials'
  | 'username-taken'
  | 'invalid-input'
  | 'unavailable'
  | 'busy';

type AccountFailure = Exclude<AccountResult, 'ok'>;
type AccountSession = { accessToken: string; user: AccountUser; expiresAt: number };

export type StoredAccountSession = {
  endpoint: string;
  accessToken: string;
  expiresAt: number;
};

const REQUEST_TIMEOUT_MS = 6500;

export function getAccountEndpoint(raw: string | undefined): string | null {
  const candidate = raw?.trim().replace(/\/+$/u, '');
  if (!candidate) return null;

  const local = /^http:\/\/127\.0\.0\.1:(\d{1,5})$/u.exec(candidate);
  const secure = /^https:\/\/[a-z0-9.-]+(?::(\d{1,5}))?(?:\/[a-z0-9._~/-]*)?$/iu.exec(candidate);
  const port = local?.[1] ?? secure?.[1];
  if (port !== undefined && (Number(port) < 1 || Number(port) > 65_535)) return null;
  return local || secure ? candidate : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/u.test(value);
}

function validExpiry(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function parseUser(value: unknown): AccountUser | null {
  if (!isRecord(value)) return null;
  const { id, username } = value;
  return typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(id)
    && typeof username === 'string' && /^[a-z0-9][a-z0-9._-]{2,23}$/u.test(username)
    ? { id, username }
    : null;
}

export function parseStoredAccountSession(raw: string | null, endpoint: string): StoredAccountSession | null {
  try {
    const data: unknown = raw === null ? null : JSON.parse(raw);
    return isRecord(data) && data.endpoint === endpoint && validToken(data.accessToken) && validExpiry(data.expiresAt)
      ? { endpoint, accessToken: data.accessToken, expiresAt: data.expiresAt }
      : null;
  } catch {
    return null;
  }
}

export function createAccountClient(endpoint: string) {
  async function request(path: string, init: RequestInit) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(endpoint + path, { ...init, signal: controller.signal, redirect: 'error' });
      const json: unknown = response.status === 204 ? null : await response.json();
      return { code: response.status, json };
    } catch {
      return { code: 0, json: null };
    } finally {
      clearTimeout(timeout);
    }
  }

  return {
    async authenticate(username: string, password: string, register: boolean): Promise<
      { status: 'ok'; session: AccountSession } | { status: AccountFailure }
    > {
      const { code, json } = await request(register ? '/v1/accounts' : '/v1/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      if (code === 400 || code === 413 || code === 415) return { status: 'invalid-input' };
      if (code === 401 && !register) return { status: 'invalid-credentials' };
      if (code === 409 && register) return { status: 'username-taken' };
      if (code === 429) return { status: 'busy' };
      if (code !== (register ? 201 : 200) || !isRecord(json)) return { status: 'unavailable' };

      const user = parseUser(json.user);
      if (!user || !validToken(json.accessToken) || !validExpiry(json.expiresAt)) {
        return { status: 'unavailable' };
      }
      return { status: 'ok', session: { user, accessToken: json.accessToken, expiresAt: json.expiresAt } };
    },
    async restore(accessToken: string): Promise<
      { status: 'ok'; user: AccountUser; expiresAt: number } | { status: 'invalid-session' | 'unavailable' }
    > {
      const { code, json } = await request('/v1/session', {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + accessToken },
      });
      if (code === 401) return { status: 'invalid-session' };
      if (code !== 200 || !isRecord(json) || !validExpiry(json.expiresAt)) return { status: 'unavailable' };

      const user = parseUser(json.user);
      return user ? { status: 'ok', user, expiresAt: json.expiresAt } : { status: 'unavailable' };
    },
    async revoke(accessToken: string): Promise<boolean> {
      const { code } = await request('/v1/session', {
        method: 'DELETE',
        headers: { Authorization: 'Bearer ' + accessToken },
      });
      return code === 204 || code === 401;
    },
  };
}
