import { getSupabase } from './supabase';

/**
 * One-time global force-reset marker.
 * Bump `v1` -> `v2` (etc.) whenever you need every device to automatically
 * sign out and wipe all local/cached state on next launch.
 */
export const RESET_VERSION = 'luma-clean-reset-v1';
const RESET_STORAGE_KEY = 'luma_reset_version';

const KNOWN_INDEXED_DB_NAMES = ['luma_offline_db', 'luma_offline_db_guest'];

function deleteIndexedDbByName(name: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Runs at the very top of app startup (before routes mount or any auth/state reads).
 * Returns `true` if a clean reset was just performed so the app can land straight on Login/Signup.
 */
export async function runGlobalForceResetIfNeeded(): Promise<boolean> {
  let storedVersion: string | null = null;
  try {
    storedVersion = localStorage.getItem(RESET_STORAGE_KEY);
  } catch {
    return false;
  }

  if (storedVersion === RESET_VERSION) {
    return false;
  }

  // 1. Wipe ALL localStorage & sessionStorage immediately
  try {
    localStorage.clear();
  } catch {
    // ignore
  }
  try {
    sessionStorage.clear();
  } catch {
    // ignore
  }

  // 2. Delete all IndexedDB databases (dynamic enumeration + explicit known names)
  try {
    if (typeof indexedDB !== 'undefined') {
      const dbNames = new Set<string>(KNOWN_INDEXED_DB_NAMES);
      if (typeof indexedDB.databases === 'function') {
        const listed = await indexedDB.databases().catch(() => []);
        for (const entry of listed) {
          if (entry?.name) dbNames.add(entry.name);
        }
      }
      await Promise.all(Array.from(dbNames).map(deleteIndexedDbByName));
    }
  } catch {
    // ignore
  }

  // 3. Clear all Cache Storage entries (SW / runtime asset caches)
  try {
    if (typeof caches !== 'undefined' && typeof caches.keys === 'function') {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key).catch(() => false)));
    }
  } catch {
    // ignore
  }

  // 4. Clear any local Supabase Auth session cleanly
  try {
    const sb = getSupabase();
    if (sb) {
      await sb.auth.signOut({ scope: 'local' }).catch(() => {});
    }
  } catch {
    // ignore
  }

  // 5. Write the reset version marker LAST so this wipe runs strictly once per version bump
  try {
    localStorage.setItem(RESET_STORAGE_KEY, RESET_VERSION);
  } catch {
    // ignore
  }

  return true;
}
