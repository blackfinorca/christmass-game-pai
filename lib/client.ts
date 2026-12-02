'use client';

/** Player identity lives in the browser. No login in v1. */

export interface Player {
  name: string;
  marketId: string;
}

const KEY = 'deep-tier.player';

export function loadPlayer(): Player | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Player;
    return p && typeof p.name === 'string' && typeof p.marketId === 'string' ? p : null;
  } catch {
    return null;
  }
}

export function savePlayer(p: Player) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // Private window or storage blocked. The round still works for this session.
  }
}

export function clearPlayer() {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
    cache: 'no-store',
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    const err = new Error(body.error ?? `Request failed (${res.status})`) as Error & {
      status: number;
      body: unknown;
    };
    err.status = res.status;
    err.body = body;
    throw err;
  }
  return body;
}
