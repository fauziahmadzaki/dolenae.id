import { create } from "zustand";
import type { AuthSession, AuthTokenResponse, AuthUser } from "../types";
import { isJwtTokenExpired } from "../utils/login-flow";

/**
 * Browser key where the session is persisted. "Ingat saya" chooses between
 * localStorage (persist across restarts) and sessionStorage (per tab).
 */
export const SESSION_KEY = "dolenae.auth.session";
export const PENDING_SESSION_KEY = "dolenae.auth.session.pending";
export const SESSION_LOCK_NAME = "dolenae.auth.session";
export const PERSISTENT_LOGOUT_WARNING =
  "Sesi di halaman ini dihentikan, tetapi penyimpanan browser gagal dibersihkan. Hapus data situs di browser Anda.";

export type SessionStorageKind = "sessionStorage" | "localStorage";

let sessionEpoch = 0;

export type StorageInspectResult =
  | { status: "available"; storage: Storage }
  | { status: "missing" }
  | { status: "blocked" };

export function inspectStorageSafe(
  kind: SessionStorageKind,
): StorageInspectResult {
  if (typeof window === "undefined") return { status: "missing" };
  try {
    const storage = window[kind];
    return storage ? { status: "available", storage } : { status: "missing" };
  } catch {
    return { status: "blocked" };
  }
}

export function getStorageSafe(
  kind: SessionStorageKind,
): Storage | null {
  const result = inspectStorageSafe(kind);
  return result.status === "available" ? result.storage : null;
}

export function readStoredSessionToken(raw: string): string | null {
  try {
    const parsed = JSON.parse(raw) as { token?: unknown } | null;
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof parsed.token === "string" &&
      parsed.token.trim().length > 0
    ) {
      return parsed.token.trim();
    }
  } catch {
    // Abaikan JSON rusak.
  }
  return null;
}

export function getWebLocksSafe(): LockManager | null {
  try {
    const nav =
      typeof window !== "undefined"
        ? (window as { navigator?: Navigator }).navigator
        : typeof navigator !== "undefined"
          ? navigator
          : undefined;
    const locks = nav?.locks;
    if (locks && typeof locks.request === "function") {
      return locks;
    }
    return null;
  } catch {
    return null;
  }
}

async function withSessionLock<T>(
  locks: LockManager,
  fn: () => T | Promise<T>,
): Promise<T> {
  return locks.request(
    SESSION_LOCK_NAME,
    { mode: "exclusive" },
    async () => await fn(),
  );
}

export function isValidCachedAuthUser(value: unknown): value is AuthUser {
  if (!value || typeof value !== "object") return false;
  const u = value as Record<string, unknown>;
  return (
    typeof u.id === "string" &&
    u.id.trim().length > 0 &&
    typeof u.name === "string" &&
    u.name.trim().length > 0 &&
    typeof u.email === "string" &&
    u.email.trim().length > 0 &&
    typeof u.role === "string" &&
    u.role.trim().length > 0
  );
}

function parseValidSession(raw: string): AuthSession | null {
  try {
    const parsed = JSON.parse(raw) as Partial<AuthSession> | null;
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof parsed.token === "string" &&
      parsed.token.trim().length > 0 &&
      isValidCachedAuthUser(parsed.user) &&
      !isJwtTokenExpired(parsed.token)
    ) {
      return parsed as AuthSession;
    }
  } catch {
    // Abaikan JSON rusak.
  }
  return null;
}

function inspectStoredSession(): {
  found: { session: AuthSession; storageKind: SessionStorageKind } | null;
  expiredLocalRaw: string | null;
} {
  if (typeof window === "undefined") {
    return { found: null, expiredLocalRaw: null };
  }
  let expiredLocalRaw: string | null = null;
  for (const kind of ["sessionStorage", "localStorage"] as const) {
    const storage = getStorageSafe(kind);
    if (!storage) continue;
    let raw: string | null = null;
    try {
      raw = storage.getItem(SESSION_KEY);
    } catch {
      continue;
    }
    if (!raw) continue;
    const session = parseValidSession(raw);
    if (session) {
      return { found: { session, storageKind: kind }, expiredLocalRaw };
    }
    if (kind === "sessionStorage") {
      try {
        storage.removeItem(SESSION_KEY);
      } catch {
        // Abaikan error pembersihan sessionStorage tab-privat.
      }
    } else {
      // Jangan pernah menghapus localStorage tanpa Web Lock; jadwalkan pembersihan terkunci saat hydrate.
      expiredLocalRaw = raw;
    }
  }
  return { found: null, expiredLocalRaw };
}

export function readSession(): AuthSession | null {
  return inspectStoredSession().found?.session ?? null;
}

function inspectOtherCleanup(
  other: Storage,
  maxAttempts = 3,
): "cleared" | "present" | "unknown" {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const remainingRaw = other.getItem(SESSION_KEY);
      if (remainingRaw === null || parseValidSession(remainingRaw) === null) {
        return "cleared";
      }
      return "present";
    } catch {
      // Coba ulang secara terbatas bila pembacaan verifikasi gagal sementara.
    }
  }
  return "unknown";
}

function restoreOtherIfEmpty(other: Storage, previousRaw: string): void {
  try {
    const currentRaw = other.getItem(SESSION_KEY);
    if (currentRaw === null) {
      other.setItem(SESSION_KEY, previousRaw);
    }
  } catch {
    // Abaikan bila storage tetap menolak baca/tulis saat pemulihan.
  }
}

function writeSessionLocked(serialized: string, remember: boolean): void {
  const targetKind: SessionStorageKind = remember
    ? "localStorage"
    : "sessionStorage";
  const otherKind: SessionStorageKind = remember
    ? "sessionStorage"
    : "localStorage";

  const target = getStorageSafe(targetKind);
  if (!target) {
    throw new Error("Browser storage unavailable");
  }

  const other = getStorageSafe(otherKind);
  let otherRaw: string | null = null;
  if (other !== null) {
    try {
      otherRaw = other.getItem(SESSION_KEY);
    } catch {
      throw new Error("Failed to inspect previous browser session");
    }
  }
  const hasActiveOtherSession =
    otherRaw !== null && parseValidSession(otherRaw) !== null;

  try {
    void target.getItem(SESSION_KEY);
  } catch {
    throw new Error("Failed to snapshot target browser storage");
  }

  if (!hasActiveOtherSession) {
    target.setItem(SESSION_KEY, serialized);
    try {
      target.removeItem(PENDING_SESSION_KEY);
    } catch {
      // Abaikan error pembersihan key pending.
    }
    return;
  }

  target.setItem(PENDING_SESSION_KEY, serialized);

  let currentOtherRaw: string | null = null;
  let recheckThrew = false;
  try {
    currentOtherRaw = other!.getItem(SESSION_KEY);
  } catch {
    recheckThrew = true;
  }
  if (recheckThrew || currentOtherRaw !== otherRaw) {
    try {
      target.removeItem(PENDING_SESSION_KEY);
    } catch {
      // Abaikan error hapus key pending.
    }
    throw new Error("Failed to clear previous browser session");
  }

  let removeThrew = false;
  try {
    other!.removeItem(SESSION_KEY);
  } catch {
    removeThrew = true;
  }
  const cleanupState = inspectOtherCleanup(other!);

  if (!removeThrew && cleanupState === "cleared") {
    try {
      target.removeItem(PENDING_SESSION_KEY);
    } catch {
      // Abaikan error pembersihan key pending sebelum aktivasi.
    }
    try {
      target.setItem(SESSION_KEY, serialized);
    } catch (error) {
      restoreOtherIfEmpty(other!, otherRaw!);
      try {
        target.removeItem(PENDING_SESSION_KEY);
      } catch {
        // Abaikan error pembersihan key pending.
      }
      throw error;
    }
    return;
  }

  try {
    target.removeItem(PENDING_SESSION_KEY);
  } catch {
    // Abaikan error hapus key pending; hidrasi tetap mengabaikannya.
  }
  if (cleanupState === "cleared" || cleanupState === "unknown") {
    restoreOtherIfEmpty(other!, otherRaw!);
  }
  throw new Error(
    cleanupState === "unknown"
      ? "Failed to verify previous browser session cleanup"
      : "Failed to clear previous browser session",
  );
}

function clearSessionStorageKeys(): boolean {
  const session = getStorageSafe("sessionStorage");
  if (!session) return false;
  let cleared = false;
  try {
    session.removeItem(SESSION_KEY);
    cleared = true;
  } catch {
    cleared = false;
  }
  try {
    session.removeItem(PENDING_SESSION_KEY);
  } catch {
    // Abaikan error pembersihan key pending.
  }
  return cleared;
}

export async function clearStoredSession(
  onLockAcquired?: () => void,
): Promise<boolean> {
  if (typeof window === "undefined") return true;
  let sessionCleared = clearSessionStorageKeys();

  let localCleared = false;
  const locks = getWebLocksSafe();
  if (locks !== null) {
    try {
      localCleared = await withSessionLock(locks, () => {
        onLockAcquired?.();
        sessionCleared = clearSessionStorageKeys();
        const local = getStorageSafe("localStorage");
        if (!local) return false;
        let cleared = false;
        try {
          local.removeItem(SESSION_KEY);
          cleared = true;
        } catch {
          cleared = false;
        }
        try {
          local.removeItem(PENDING_SESSION_KEY);
        } catch {
          // Abaikan error pembersihan key pending.
        }
        return cleared;
      });
    } catch {
      localCleared = false;
    }
  } else {
    const local = getStorageSafe("localStorage");
    if (local) {
      try {
        localCleared = local.getItem(SESSION_KEY) === null;
      } catch {
        localCleared = false;
      }
    }
  }

  return localCleared && sessionCleared;
}

interface AuthStoreState {
  token: string | null;
  user: AuthUser | null;
  storageKind: SessionStorageKind | null;
  /** True once the store has read the persisted session (browser only). */
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setSession: (
    response: AuthTokenResponse,
    remember?: boolean,
    options?: { shouldCommit?: () => boolean },
  ) => Promise<void>;
  updateUser: (
    user: AuthUser,
    options?: { expectedToken?: string },
  ) => Promise<boolean>;
  invalidateSession: (
    failedToken: string,
  ) => Promise<{ invalidated: boolean; storageCleared: boolean }>;
  clearSession: () => Promise<boolean>;
}

export const useAuthStore = create<AuthStoreState>((set, get) => ({
  token: null,
  user: null,
  storageKind: null,
  hydrated: false,

  hydrate: async () => {
    let found: { session: AuthSession; storageKind: SessionStorageKind } | null =
      null;
    let expiredLocalRaw: string | null = null;
    try {
      const inspected = inspectStoredSession();
      found = inspected.found;
      expiredLocalRaw = inspected.expiredLocalRaw;
    } catch {
      found = null;
      expiredLocalRaw = null;
    }

    if (!get().token) {
      if (found) {
        sessionEpoch += 1;
        set({
          token: found.session.token,
          user: found.session.user,
          storageKind: found.storageKind,
          hydrated: true,
        });
      } else {
        set({
          token: null,
          user: null,
          storageKind: null,
          hydrated: true,
        });
      }
    } else if (!get().hydrated) {
      set({ hydrated: true });
    }

    if (expiredLocalRaw !== null) {
      const locks = getWebLocksSafe();
      if (locks !== null) {
        const expectedExpiredRaw = expiredLocalRaw;
        try {
          await withSessionLock(locks, () => {
            const local = getStorageSafe("localStorage");
            if (!local) return;
            try {
              const currentRaw = local.getItem(SESSION_KEY);
              if (
                currentRaw === expectedExpiredRaw &&
                parseValidSession(currentRaw) === null
              ) {
                local.removeItem(SESSION_KEY);
              }
            } catch {
              // Abaikan error pembersihan localStorage saat hidrasi.
            }
          });
        } catch {
          // Jangan reject bila pembersihan terkunci gagal.
        }
      }
    }
  },

  setSession: async (response, remember = true, options) => {
    const serialized = JSON.stringify({
      token: response.token,
      user: response.user,
    });
    if (!parseValidSession(serialized)) {
      throw new Error("Invalid session payload");
    }
    if (typeof window === "undefined") return;

    const locks = getWebLocksSafe();
    if (locks === null) {
      if (remember) {
        throw new Error("Cross-tab session lock unavailable");
      }
      const localCheck = inspectStorageSafe("localStorage");
      if (localCheck.status === "blocked") {
        throw new Error("Cross-tab session lock unavailable");
      }
      if (localCheck.status === "available") {
        let localRaw: string | null = null;
        try {
          localRaw = localCheck.storage.getItem(SESSION_KEY);
        } catch {
          throw new Error("Cross-tab session lock unavailable");
        }
        if (localRaw !== null && parseValidSession(localRaw) !== null) {
          throw new Error("Cross-tab session lock unavailable");
        }
      }
      if (options?.shouldCommit?.() === false) return;
      const sessionStore = getStorageSafe("sessionStorage");
      if (!sessionStore) {
        throw new Error("Browser storage unavailable");
      }
      sessionStore.setItem(SESSION_KEY, serialized);
      try {
        sessionStore.removeItem(PENDING_SESSION_KEY);
      } catch {
        // Abaikan error pembersihan key pending.
      }
      sessionEpoch += 1;
      set({
        token: response.token,
        user: response.user,
        storageKind: "sessionStorage",
        hydrated: true,
      });
      return;
    }

    const targetKind: SessionStorageKind = remember
      ? "localStorage"
      : "sessionStorage";

    await withSessionLock(locks, () => {
      if (options?.shouldCommit?.() === false) return;
      writeSessionLocked(serialized, remember);
      sessionEpoch += 1;
      set({
        token: response.token,
        user: response.user,
        storageKind: targetKind,
        hydrated: true,
      });
    });
  },

  updateUser: async (user, options) => {
    if (!isValidCachedAuthUser(user)) return false;
    let expectedToken: string;
    if (options?.expectedToken !== undefined) {
      if (
        options.expectedToken.trim().length === 0 ||
        get().token !== options.expectedToken
      ) {
        return false;
      }
      expectedToken = options.expectedToken;
    } else {
      const currentToken = get().token;
      if (!currentToken) return false;
      expectedToken = currentToken;
    }
    const expectedEpoch = sessionEpoch;
    const isStillCurrent = () =>
      sessionEpoch === expectedEpoch && get().token === expectedToken;

    if (typeof window === "undefined") {
      if (!isStillCurrent()) return false;
      set({ user });
      return true;
    }

    const serialized = JSON.stringify({ token: expectedToken, user });
    if (parseValidSession(serialized) === null) return false;

    let targetKind = get().storageKind;
    if (targetKind === null) {
      const sessionStore = getStorageSafe("sessionStorage");
      if (sessionStore) {
        try {
          const sessionRaw = sessionStore.getItem(SESSION_KEY);
          const sessionParsed = sessionRaw
            ? parseValidSession(sessionRaw)
            : null;
          if (sessionParsed?.token === expectedToken) {
            targetKind = "sessionStorage";
          } else {
            const localStore = getStorageSafe("localStorage");
            if (localStore) {
              try {
                const localRaw = localStore.getItem(SESSION_KEY);
                const localParsed = localRaw
                  ? parseValidSession(localRaw)
                  : null;
                if (localParsed?.token === expectedToken) {
                  targetKind = "localStorage";
                }
              } catch {
                // Abaikan error baca localStorage.
              }
            }
          }
        } catch {
          // Jangan promosikan ke localStorage saat baca sessionStorage gagal.
          targetKind = null;
        }
      }
    }

    if (targetKind === "localStorage") {
      const locks = getWebLocksSafe();
      if (locks === null) {
        const local = getStorageSafe("localStorage");
        if (!local) return false;
        let localRaw: string | null = null;
        try {
          localRaw = local.getItem(SESSION_KEY);
        } catch {
          return false;
        }
        if (
          localRaw === null ||
          parseValidSession(localRaw)?.token !== expectedToken
        ) {
          return false;
        }
        if (!isStillCurrent()) return false;
        set(
          get().storageKind === null
            ? { user, storageKind: "localStorage" }
            : { user },
        );
        return true;
      }

      return await withSessionLock(locks, () => {
        if (!isStillCurrent()) return false;
        const local = getStorageSafe("localStorage");
        if (!local) return false;
        let localRaw: string | null = null;
        try {
          localRaw = local.getItem(SESSION_KEY);
        } catch {
          return false;
        }
        if (
          localRaw === null ||
          parseValidSession(localRaw)?.token !== expectedToken
        ) {
          return false;
        }
        try {
          local.setItem(SESSION_KEY, serialized);
        } catch {
          // Abaikan error tulis tanpa memindahkan token ke storage lain.
        }
        if (!isStillCurrent()) return false;
        set(
          get().storageKind === null
            ? { user, storageKind: "localStorage" }
            : { user },
        );
        return true;
      });
    }

    if (targetKind === "sessionStorage") {
      const applySessionStorageUpdate = (): boolean => {
        if (!isStillCurrent()) return false;
        const sessionStore = getStorageSafe("sessionStorage");
        if (sessionStore) {
          let skipUpdate = false;
          try {
            const sessionRaw = sessionStore.getItem(SESSION_KEY);
            if (sessionRaw !== null) {
              const parsed = parseValidSession(sessionRaw);
              if (parsed !== null && parsed.token !== expectedToken) {
                skipUpdate = true;
              }
            }
          } catch {
            // Tetap lanjutkan pembaruan memori bila getItem gagal.
          }
          if (skipUpdate) return false;
          try {
            sessionStore.setItem(SESSION_KEY, serialized);
          } catch {
            // Tetap perbarui state memori tanpa memindahkan token ke localStorage.
          }
        }
        if (!isStillCurrent()) return false;
        set(
          get().storageKind === null
            ? { user, storageKind: "sessionStorage" }
            : { user },
        );
        return true;
      };

      const locks = getWebLocksSafe();
      if (locks !== null) {
        return await withSessionLock(locks, applySessionStorageUpdate);
      }
      return applySessionStorageUpdate();
    }

    if (!isStillCurrent()) return false;
    set({ user });
    return true;
  },

  invalidateSession: async (failedToken) => {
    const normalizedToken = failedToken.trim();
    if (!normalizedToken) {
      return { invalidated: false, storageCleared: true };
    }

    if (typeof window === "undefined") {
      const memoryMatches = get().token === normalizedToken;
      if (memoryMatches) {
        sessionEpoch += 1;
        set({ token: null, user: null, storageKind: null });
      }
      return { invalidated: memoryMatches, storageCleared: true };
    }

    const clearMatchingStorage = (
      kind: SessionStorageKind,
      isExpectedOrigin: boolean,
    ): { matched: boolean; cleared: boolean } => {
      const check = inspectStorageSafe(kind);
      if (check.status !== "available") {
        return { matched: false, cleared: !isExpectedOrigin };
      }
      let raw: string | null = null;
      try {
        raw = check.storage.getItem(SESSION_KEY);
      } catch {
        return { matched: false, cleared: !isExpectedOrigin };
      }
      if (raw === null) {
        return { matched: false, cleared: true };
      }
      if (readStoredSessionToken(raw) !== normalizedToken) {
        return { matched: false, cleared: true };
      }
      let cleared = false;
      try {
        check.storage.removeItem(SESSION_KEY);
        cleared = true;
      } catch {
        cleared = false;
      }
      try {
        check.storage.removeItem(PENDING_SESSION_KEY);
      } catch {
        // Abaikan error pembersihan key pending.
      }
      return { matched: true, cleared };
    };

    const locks = getWebLocksSafe();
    if (locks === null) {
      const memoryMatches = get().token === normalizedToken;
      const memoryStorageKind = get().storageKind;
      const sessionRes = clearMatchingStorage(
        "sessionStorage",
        memoryMatches && memoryStorageKind !== "localStorage",
      );

      let localMatched = false;
      let localCleared = true;
      const localCheck = inspectStorageSafe("localStorage");
      if (localCheck.status !== "available") {
        localCleared = !(memoryMatches && memoryStorageKind !== "sessionStorage");
      } else {
        try {
          const localRaw = localCheck.storage.getItem(SESSION_KEY);
          if (localRaw !== null && readStoredSessionToken(localRaw) === normalizedToken) {
            localMatched = true;
            localCleared = false;
          }
        } catch {
          localCleared = !(memoryMatches && memoryStorageKind !== "sessionStorage");
        }
      }

      if (memoryMatches) {
        sessionEpoch += 1;
        set({ token: null, user: null, storageKind: null });
      }

      return {
        invalidated: memoryMatches || sessionRes.matched || localMatched,
        storageCleared: sessionRes.cleared && localCleared,
      };
    }

    try {
      return await withSessionLock(locks, () => {
        const memoryMatches = get().token === normalizedToken;
        const memoryStorageKind = get().storageKind;
        const sessionRes = clearMatchingStorage(
          "sessionStorage",
          memoryMatches && memoryStorageKind !== "localStorage",
        );
        const localRes = clearMatchingStorage(
          "localStorage",
          memoryMatches && memoryStorageKind !== "sessionStorage",
        );
        if (memoryMatches) {
          sessionEpoch += 1;
          set({ token: null, user: null, storageKind: null });
        }
        return {
          invalidated: memoryMatches || sessionRes.matched || localRes.matched,
          storageCleared: sessionRes.cleared && localRes.cleared,
        };
      });
    } catch {
      const memoryMatches = get().token === normalizedToken;
      if (memoryMatches) {
        sessionEpoch += 1;
        set({ token: null, user: null, storageKind: null });
      }
      return { invalidated: memoryMatches, storageCleared: !memoryMatches };
    }
  },

  clearSession: async () => {
    const clearMemory = () => {
      sessionEpoch += 1;
      set({ token: null, user: null, storageKind: null });
    };
    clearMemory();
    return clearStoredSession(clearMemory);
  },
}));
