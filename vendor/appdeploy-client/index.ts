const SIGNED_OUT_KEY = 'hrms_local_signed_out';

export interface LocalUser {
  userId: string;
  email: string;
  name: string;
}

const DEFAULT_USER: LocalUser = {
  userId: 'collkip_owner',
  email: 'collkip@gmail.com',
  name: 'Collkip Hardware Owner',
};

function isSignedOut(): boolean {
  try {
    return window.localStorage.getItem(SIGNED_OUT_KEY) === '1';
  } catch {
    return false;
  }
}

export const auth = {
  async getUser(): Promise<LocalUser | null> {
    if (isSignedOut()) return null;
    return DEFAULT_USER;
  },

  async signInWithRedirect(): Promise<void> {
    try {
      window.localStorage.removeItem(SIGNED_OUT_KEY);
    } catch {
      // Ignore storage errors
    }
    window.location.reload();
  },

  async signOut(): Promise<void> {
    try {
      window.localStorage.setItem(SIGNED_OUT_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  },
};

async function request<T = any>(
  method: string,
  url: string,
  body?: unknown
): Promise<{ data: T }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-local-auth': isSignedOut() ? 'signed-out' : 'signed-in',
  };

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
