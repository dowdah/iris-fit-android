import { isValidAccountPassword, isValidAccountUsername } from '../../shared/accountRules.ts';
import { replyJson } from '../http.mjs';

const BODY_LIMIT_BYTES = 4096;

async function readCredentials(request) {
  if (Number(request.headers['content-length']) > BODY_LIMIT_BYTES) {
    request.resume();
    return { error: 413 };
  }
  if (!/^application\/json(?:\s*;|$)/iu.test(request.headers['content-type'] ?? '')) {
    request.resume();
    return { error: 415 };
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    total += chunk.length;
    if (total > BODY_LIMIT_BYTES) {
      request.resume();
      return { error: 413 };
    }
    chunks.push(chunk);
  }

  try {
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
    if (typeof value?.username === 'string' && isValidAccountUsername(value.username)
      && typeof value?.password === 'string' && isValidAccountPassword(value.password)) {
      return { username: value.username, password: value.password };
    }
  } catch {
    // Invalid input receives the same response as missing credential fields.
  }
  return { error: 400 };
}

const authenticationErrors = { busy: 429, 'username-taken': 409, 'invalid-credentials': 401 };

export async function handleAccountRequest(request, response, pathname, account) {
  if (request.method === 'POST' && (pathname === '/api/v1/accounts' || pathname === '/api/v1/sessions')) {
    const credentials = await readCredentials(request);
    if (credentials.error) {
      replyJson(response, credentials.error, { error: 'invalid-input' });
      return true;
    }
    const creating = pathname === '/api/v1/accounts';
    const result = await account.authenticate(credentials, creating);
    if (result.error) {
      if (result.retryAfter) response.setHeader('Retry-After', result.retryAfter);
      replyJson(response, authenticationErrors[result.error], { error: result.error });
    } else {
      replyJson(response, creating ? 201 : 200, result.session);
    }
    return true;
  }

  if (pathname !== '/api/v1/sessions/current' || (request.method !== 'GET' && request.method !== 'DELETE')) {
    return false;
  }
  request.resume();
  const accessToken = /^Bearer ([A-Za-z0-9_-]{43})$/u.exec(request.headers.authorization ?? '')?.[1];
  if (!accessToken) replyJson(response, 401, { error: 'invalid-session' });
  else if (request.method === 'DELETE') {
    account.revoke(accessToken);
    replyJson(response, 204);
  } else {
    const session = account.restore(accessToken);
    if (session) replyJson(response, 200, session);
    else replyJson(response, 401, { error: 'invalid-session' });
  }
  return true;
}
