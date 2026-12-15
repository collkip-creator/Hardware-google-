import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export interface AppDeployUser {
  userId: string;
  email: string;
  emailVerified?: boolean;
  name?: string;
}

export interface RouteContext {
  body: unknown;
  params: Record<string, string>;
  query: Record<string, unknown>;
  user?: AppDeployUser;
  event?: {
    headers?: Record<string, string | string[] | undefined>;
    requestContext?: {
      http?: { sourceIp?: string };
      identity?: { sourceIp?: string };
    };
  };
}

export interface SdkResponse {
  __appdeployResponse: true;
  status: number;
  body: unknown;
}

export type RouteHandler = (
  ctx: RouteContext
) => Promise<SdkResponse | unknown> | SdkResponse | unknown;
export type RouteMap = Record<string, RouteHandler[]>;

export function router(routes: RouteMap): RouteMap {
  return routes;
}

export function json(body: unknown, status = 200): SdkResponse {
  return { __appdeployResponse: true, status, body };
}

export function error(message: string, status = 400): SdkResponse {
  return { __appdeployResponse: true, status, body: { error: message } };
}

export function requireAuth(): RouteHandler {
  return async (ctx: RouteContext) => {
    if (!ctx.user || !ctx.user.userId) {
      return error('Authentication required. Please sign in.', 401);
    }
    return undefined;
  };
}

export function requireAdminEmailAllowlist(emails: string[]): RouteHandler {
  const allowed = new Set(emails.map((e) => e.trim().toLowerCase()));
  return async (ctx: RouteContext) => {
    const email = (ctx.user?.email || '').trim().toLowerCase();
    if (!email || ctx.user?.emailVerified !== true || !allowed.has(email)) {
      return error('Forbidden: administrator access required.', 403);
    }
    return undefined;
  };
}

function loadProjectId(): string {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as {
    projectId: string;
  };
  return raw.projectId;
}

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: loadProjectId() });

const adminAuth = getAuth(adminApp);

// Verifying a Firebase ID token with verifyIdToken(token) needs no IAM role
// and works on both Starter Tier and user-owned projects.
export async function verifyFirebaseIdToken(
  token: string
): Promise<AppDeployUser | null> {
  if (!token) return null;
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    return {
      userId: decoded.uid,
      email: decoded.email || '',
      emailVerified: decoded.email_verified === true,
      name: decoded.name || decoded.email || 'User',
    };
  } catch {
    return null;
  }
}

const DATA_FILE = path.resolve(process.cwd(), '.local-db.json');

function loadStore(): Map<string, Record<string, unknown>[]> {
  const map = new Map<string, Record<string, unknown>[]>();
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8')) as Record<
        string,
        Record<string, unknown>[]
      >;
      for (const [k, v] of Object.entries(raw)) {
        if (Array.isArray(v)) map.set(k, v);
      }
    }
  } catch {
    // Start with empty in-memory store if disk state cannot be read
  }
  return map;
}

const tables = loadStore();

function persistStore() {
  try {
    const obj: Record<string, Record<string, unknown>[]> = {};
    for (const [k, v] of tables.entries()) {
      obj[k] = v;
    }
    fs.writeFileSync(DATA_FILE, JSON.stringify(obj), 'utf-8');
  } catch {
    // Ephemeral in-memory fallback if write fails
  }
}

function getTable(name: string): Record<string, unknown>[] {
  let rows = tables.get(name);
  if (!rows) {
    rows = [];
    tables.set(name, rows);
  }
  return rows;
}

export const db = {
  async list<T = Record<string, unknown>>(
    tableName: string,
    opts?: { limit?: number }
  ): Promise<{ items: T[] }> {
    const rows = getTable(tableName);
    const limit = opts?.limit && opts.limit > 0 ? opts.limit : rows.length;
    return {
      items: rows.slice(0, limit).map((r) => structuredClone(r)) as T[],
    };
  },

  async add(
    tableName: string,
    records: Record<string, unknown>[]
  ): Promise<string[]> {
    const rows = getTable(tableName);
    const ids: string[] = [];
    for (const rec of records) {
      const id =
        typeof rec.id === 'string' && rec.id.trim()
          ? rec.id
          : crypto.randomUUID();
      rows.push({ ...structuredClone(rec), id });
      ids.push(id);
    }
    persistStore();
    return ids;
  },

  async update(
    tableName: string,
    updates: Array<{ id: string; record: Record<string, unknown> }>
  ): Promise<boolean[]> {
    const rows = getTable(tableName);
    const results: boolean[] = [];
    for (const item of updates) {
      const idx = rows.findIndex((r) => r.id === item.id);
      if (idx === -1) {
        results.push(false);
      } else {
        rows[idx] = { ...structuredClone(item.record), id: item.id };
        results.push(true);
      }
    }
    persistStore();
    return results;
  },

  async delete(tableName: string, ids: string[]): Promise<boolean[]> {
    const rows = getTable(tableName);
    const idSet = new Set(ids);
    const results = ids.map((id) => rows.some((r) => r.id === id));
    tables.set(
      tableName,
      rows.filter((r) => !idSet.has(String(r.id)))
    );
    persistStore();
    return results;
  },

  tx: {
    async update(
      tableName: string,
      updates: Array<{
        id: string;
        record: Record<string, unknown>;
        if?: Record<string, unknown>;
      }>,
      opts?: { patch?: boolean }
    ): Promise<boolean[]> {
      const rows = getTable(tableName);
      const results: boolean[] = [];
      for (const item of updates) {
        const idx = rows.findIndex((r) => r.id === item.id);
        if (idx === -1) {
          results.push(false);
          continue;
        }
        const current = rows[idx];
        if (item.if) {
          const matches = Object.entries(item.if).every(
            ([k, v]) => current[k] === v
          );
          if (!matches) {
            results.push(false);
            continue;
          }
        }
        rows[idx] = opts?.patch
          ? { ...current, ...structuredClone(item.record), id: item.id }
          : { ...structuredClone(item.record), id: item.id };
        results.push(true);
      }
      persistStore();
      return results;
    },
  },
};

export const ws = {
  async send(_connectionIds: string[], _payload: unknown): Promise<void> {
    // WebSocket broadcast no-op in container runtime
  },
};
