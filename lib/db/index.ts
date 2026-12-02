import type { Store } from './types';
import { FileStore } from './file';

let instance: Store | null = null;
let ready: Promise<Store> | null = null;

async function build(): Promise<Store> {
  if (process.env.DATABASE_URL) {
    const { NeonStore } = await import('./neon');
    const store = new NeonStore();
    await store.init();
    return store;
  }
  const store = new FileStore();
  await store.init();
  return store;
}

/** The single store for the process. Neon when DATABASE_URL is set, file otherwise. */
export function getStore(): Promise<Store> {
  if (instance) return Promise.resolve(instance);
  if (!ready) {
    ready = build().then((s) => {
      instance = s;
      return s;
    });
  }
  return ready;
}

export type { Store } from './types';
