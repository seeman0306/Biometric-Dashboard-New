import { useState } from 'react';
import type { UserRoleRecord } from '../types/attendance';

const CURRENT_USER_STORAGE_KEY = 'biometric_current_user';
const TAB_STORAGE_PREFIX = 'biometric_active_tab_';

export function readPersistedUser(): UserRoleRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CURRENT_USER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserRoleRecord>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.email !== 'string' ||
      typeof parsed.access_level !== 'number'
    ) {
      return null;
    }
    return parsed as UserRoleRecord;
  } catch {
    return null;
  }
}

export function savePersistedUser(user: UserRoleRecord): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CURRENT_USER_STORAGE_KEY, JSON.stringify(user));
  } catch {
    // Ignore storage write failures
  }
}

export function clearPersistedTabs(): void {
  if (typeof window === 'undefined') return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(TAB_STORAGE_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage failures
  }
}

export function clearPersistedSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(CURRENT_USER_STORAGE_KEY);
  } catch {
    // Ignore storage failures
  }
  clearPersistedTabs();
}

export function usePersistedTab<T extends string>(
  scopeKey: string,
  validTabs: readonly T[],
  fallbackTab: T
): [T, (next: T) => void] {
  const fullKey = `${TAB_STORAGE_PREFIX}${scopeKey}`;
  const [tab, setTab] = useState<T>(() => {
    if (typeof window === 'undefined') return fallbackTab;
    try {
      const saved = window.localStorage.getItem(fullKey) as T | null;
      return saved && validTabs.includes(saved) ? saved : fallbackTab;
    } catch {
      return fallbackTab;
    }
  });

  const setPersistedTab = (next: T) => {
    setTab(next);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(fullKey, next);
      } catch {
        // Ignore storage write failures
      }
    }
  };

  return [tab, setPersistedTab];
}
