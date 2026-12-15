import { getApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type Auth,
  type User,
} from 'firebase/auth';

export interface LocalUser {
  userId: string;
  email: string;
  name: string;
  emailVerified?: boolean;
}

type ApiTransport = (
  method: string,
  url: string,
  body?: unknown
) => Promise<{ data: any }>;

let registeredTransport: ApiTransport | null = null;

export function registerApiHandler(handler: ApiTransport): void {
  registeredTransport = handler;
}

function getFirebaseAuth(): Auth {
  if (!getApps().length) {
    throw new Error('Firebase app has not been initialized yet.');
  }
  return getAuth(getApp());
}

function toLocalUser(user: User | null): LocalUser | null {
  if (!user) return null;
  return {
    userId: user.uid,
    email: user.email || '',
    name: user.displayName || user.email || 'User',
    emailVerified: user.emailVerified,
  };
}

let authReadyPromise: Promise<User | null> | null = null;

function waitForInitialAuth(): Promise<User | null> {
  if (!authReadyPromise) {
    const firebaseAuth = getFirebaseAuth();
    authReadyPromise = new Promise<User | null>((resolve) => {
      let resolved = false;
      const unsub = onAuthStateChanged(firebaseAuth, (user) => {
        if (!resolved) {
          resolved = true;
          unsub();
          resolve(user);
        }
      });
    });
  }
  return authReadyPromise;
}

export const auth = {
  async getUser(): Promise<LocalUser | null> {
    const firebaseAuth = getFirebaseAuth();
    if (firebaseAuth.currentUser) {
      return toLocalUser(firebaseAuth.currentUser);
    }
    const user = await waitForInitialAuth();
    return toLocalUser(user);
  },

  onAuthChange(callback: (user: LocalUser | null) => void): () => void {
    const firebaseAuth = getFirebaseAuth();
    return onAuthStateChanged(firebaseAuth, (user) => {
      callback(toLocalUser(user));
    });
  },

  async signInWithRedirect(): Promise<LocalUser | null> {
    const firebaseAuth = getFirebaseAuth();
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const credential = await signInWithPopup(firebaseAuth, provider);
    return toLocalUser(credential.user);
  },

  async signOut(): Promise<void> {
    const firebaseAuth = getFirebaseAuth();
    await firebaseSignOut(firebaseAuth);
  },

  async getDesktopConnectPayload(): Promise<{
    refreshToken: string;
    uid: string;
    email: string;
    name: string;
  }> {
    const firebaseAuth = getFirebaseAuth();
    const currentUser = firebaseAuth.currentUser || (await waitForInitialAuth());
    if (!currentUser) {
      throw new Error('Sign in with your Google account first.');
    }
    if (!currentUser.emailVerified) {
      throw new Error('A verified Google email address is required.');
    }
    if (!currentUser.refreshToken) {
      throw new Error('Could not read a cloud refresh token for this session. Sign out and sign in again.');
    }
    return {
      refreshToken: currentUser.refreshToken,
      uid: currentUser.uid,
      email: currentUser.email || '',
      name: currentUser.displayName || currentUser.email || 'User',
    };
  },
};

async function request<T = any>(
  method: string,
  url: string,
  body?: unknown
): Promise<{ data: T }> {
  if (registeredTransport) {
    await waitForInitialAuth();
    return registeredTransport(method, url, body) as Promise<{ data: T }>;
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  const firebaseAuth = getFirebaseAuth();
  const currentUser = firebaseAuth.currentUser || (await waitForInitialAuth());
  if (currentUser) {
    const idToken = await currentUser.getIdToken();
    headers.Authorization = `Bearer ${idToken}`;
  }

  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { error: text || res.statusText };
  }

  if (!res.ok) {
    const err = new Error(parsed?.error || `Request failed (${res.status})`) as Error & {
      response?: { status: number; data: any };
    };
    err.response = { status: res.status, data: parsed };
    throw err;
  }

  return { data: parsed as T };
}

export const api = {
  get: <T = any>(url: string) => request<T>('GET', url),
  post: <T = any>(url: string, body?: unknown) => request<T>('POST', url, body),
  put: <T = any>(url: string, body?: unknown) => request<T>('PUT', url, body),
  patch: <T = any>(url: string, body?: unknown) => request<T>('PATCH', url, body),
  delete: <T = any>(url: string) => request<T>('DELETE', url),
};
