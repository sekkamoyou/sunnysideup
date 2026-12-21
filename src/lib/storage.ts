// SPDX-License-Identifier: MPL-2.0
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function safeGet(run: () => StorageLike): StorageLike | null {
  try {
    return run();
  } catch {
    return null;
  }
}

export function getLocalStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  return safeGet(() => window.localStorage);
}

export function getSessionStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  return safeGet(() => window.sessionStorage);
}
