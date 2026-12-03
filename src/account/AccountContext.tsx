import {
  createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';

import {
  createAccountClient,
  getAccountEndpoint,
  parseStoredAccountSession,
  type AccountResult,
  type AccountUser,
  type StoredAccountSession,
} from './accountClient';
import { isValidAccountPassword, isValidAccountUsername, normaliseAccountUsername } from './accountRules';

export type { AccountResult, AccountUser } from './accountClient';
export {
  ACCOUNT_PASSWORD_MAX_LENGTH, ACCOUNT_USERNAME_MAX_LENGTH, isValidAccountPassword, isValidAccountUsername,
} from './accountRules';

type AccountIdentity =
  | { status: 'loading' | 'guest'; user: null; restorePending: boolean }
  | { status: 'signed-in'; user: AccountUser; expiresAt: number; restorePending: false };

type AccountContextValue = AccountIdentity & {
  configured: boolean;
  busy: boolean;
  retrySession: () => Promise<void>;
  signIn: (username: string, password: string) => Promise<AccountResult>;
  register: (username: string, password: string) => Promise<AccountResult>;
  signOut: () => Promise<boolean>;
};

const SESSION_KEY = 'irisfit.account.session.v1';
const STORE_OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const endpoint = getAccountEndpoint(process.env.EXPO_PUBLIC_IRIS_FIT_ACCOUNT_URL);
const client = endpoint ? createAccountClient(endpoint) : null;
const GUEST = { status: 'guest', user: null, restorePending: false } as const;
const SESSION_UNAVAILABLE = { ...GUEST, restorePending: true } as const;
const AccountContext = createContext<AccountContextValue | null>(null);

export function AccountProvider({ children }: { children: ReactNode }) {
  const [identity, setIdentity] = useState<AccountIdentity>(endpoint ? { ...GUEST, status: 'loading' } : GUEST);
  const [busy, setBusy] = useState(false);
  const operation = useRef(false);
  const liveSession = useRef<StoredAccountSession | null>(null);

  const retrySession = useCallback(async () => {
    if (!client || !endpoint || operation.current || liveSession.current) return;
    operation.current = true;
    setBusy(true);
    try {
      const raw = await SecureStore.getItemAsync(SESSION_KEY, STORE_OPTIONS);
      const session = parseStoredAccountSession(raw, endpoint);
      if (!session || session.expiresAt <= Date.now()) {
        if (raw !== null) await SecureStore.deleteItemAsync(SESSION_KEY, STORE_OPTIONS);
        setIdentity(GUEST);
        return;
      }

      const result = await client.restore(session.accessToken);
      if (result.status === 'ok' && result.expiresAt > Date.now()) {
        liveSession.current = { ...session, expiresAt: result.expiresAt };
        setIdentity({ status: 'signed-in', user: result.user, expiresAt: result.expiresAt, restorePending: false });
      } else if (result.status === 'unavailable') {
        setIdentity(SESSION_UNAVAILABLE);
      } else {
        await SecureStore.deleteItemAsync(SESSION_KEY, STORE_OPTIONS);
        setIdentity(GUEST);
      }
    } catch {
      setIdentity(SESSION_UNAVAILABLE);
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void retrySession();
  }, [retrySession]);

  useEffect(() => {
    if (identity.status !== 'signed-in') return;

    function expireIfDue() {
      const session = liveSession.current;
      if (!session || session.expiresAt > Date.now()) return;
      liveSession.current = null;
      setIdentity(GUEST);
      void retrySession();
    }

    const timer = setTimeout(expireIfDue, Math.min(2_147_483_647, Math.max(0, identity.expiresAt - Date.now())));
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') expireIfDue();
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [identity, retrySession]);

  const authenticate = useCallback(async (
    username: string,
    password: string,
    register: boolean,
  ): Promise<AccountResult> => {
    if (!client || !endpoint) return 'unavailable';
    if (operation.current || liveSession.current) return 'busy';
    if (!isValidAccountUsername(username) || !isValidAccountPassword(password)) return 'invalid-input';
    operation.current = true;
    setBusy(true);
    try {
      const result = await client.authenticate(normaliseAccountUsername(username), password, register);
      if (result.status !== 'ok') return result.status;

      const { accessToken, user, expiresAt } = result.session;
      if (expiresAt <= Date.now()) {
        void client.revoke(accessToken);
        return 'unavailable';
      }
      const session = { endpoint, accessToken, expiresAt };
      try {
        await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session), STORE_OPTIONS);
      } catch {
        void client.revoke(accessToken);
        return 'unavailable';
      }
      liveSession.current = session;
      setIdentity({ status: 'signed-in', user, expiresAt, restorePending: false });
      return 'ok';
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }, []);

  const signIn = useCallback((username: string, password: string) => authenticate(username, password, false), [authenticate]);
  const register = useCallback((username: string, password: string) => authenticate(username, password, true), [authenticate]);

  const signOut = useCallback(async () => {
    if (!client || !endpoint || operation.current) return false;

    operation.current = true;
    setBusy(true);
    try {
      const session = liveSession.current ?? parseStoredAccountSession(
        await SecureStore.getItemAsync(SESSION_KEY, STORE_OPTIONS).catch(() => null),
        endpoint,
      );
      await SecureStore.deleteItemAsync(SESSION_KEY, STORE_OPTIONS);
      liveSession.current = null;
      setIdentity(GUEST);
      if (session) void client.revoke(session.accessToken);
      return true;
    } catch {
      return false;
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }, []);

  return (
    <AccountContext.Provider value={{
      ...identity, configured: endpoint !== null, busy, retrySession, signIn, register, signOut,
    }}>
      {children}
    </AccountContext.Provider>
  );
}

export function useAccount(): AccountContextValue {
  const context = useContext(AccountContext);
  if (!context) throw new Error('useAccount must be used within an AccountProvider');
  return context;
}
