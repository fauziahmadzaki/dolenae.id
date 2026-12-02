import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MutationObserver,
  QueryClient,
  QueryObserver,
} from "@tanstack/react-query";
import { createApi } from "../src/lib/api/core";
import { ApiError } from "../src/lib/api/types";
import { parseGoogleIdToken } from "../src/features/auth/types/login-schema";
import {
  canHandleGisCallback,
  createLoginSubmissionGuard,
  getUserInitials,
  isJwtTokenExpired,
  resolveGisStatusOnError,
  resolveGisStatusOnLoad,
  resolveGisStatusOnMount,
  resolveHeaderPrimaryCta,
  resolvePostLoginRedirect,
  runGuardedLogin,
  runUnauthorizedSessionCleanup,
  type GuardedActionResult,
} from "../src/features/auth/utils/login-flow";
import {
  buildScopedQueryKey,
  extractUnauthorizedToken,
  getSessionScopeId,
  removeScopedSessionQueries,
  withBoundRequestToken,
  type TokenBoundVariables,
} from "../src/features/auth/utils/session-query";
import {
  isValidCachedAuthUser,
  PENDING_SESSION_KEY,
  readSession,
  SESSION_KEY,
  SESSION_LOCK_NAME,
  useAuthStore,
} from "../src/features/auth/hooks/auth-store";
import type { AuthUser } from "../src/features/auth/types";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("login submission mutex & error handling", () => {
  it("blocks concurrent Google callback while email login is in-flight without releasing email lock", async () => {
    const guard = createLoginSubmissionGuard();
    const emailDeferred = deferred<GuardedActionResult<{ user: string }>>();
    const sessions: string[] = [];
    const committed: string[] = [];
    const failures: string[] = [];
    const submittingStates: boolean[] = [];
    let googleActionCalled = false;

    const emailPromise = runGuardedLogin({
      guard,
      setSubmitting: (active) => submittingStates.push(active),
      action: () => emailDeferred.promise,
      persistSession: (data) => sessions.push(`email:${data.user}`),
      onCommitted: (data) => committed.push(`email:${data.user}`),
      onFailure: (msg) => failures.push(msg),
    });

    assert.equal(guard.isLocked(), true);

    const googleRan = await runGuardedLogin({
      guard,
      setSubmitting: (active) => submittingStates.push(active),
      action: async () => {
        googleActionCalled = true;
        return { ok: true, data: { user: "google-user" } };
      },
      persistSession: (data) => sessions.push(`google:${data.user}`),
      onCommitted: (data) => committed.push(`google:${data.user}`),
      onFailure: (msg) => failures.push(msg),
    });

    assert.equal(googleRan, false);
    assert.equal(googleActionCalled, false);
    assert.equal(guard.isLocked(), true);

    emailDeferred.resolve({ ok: true, data: { user: "email-user" } });
    const emailRan = await emailPromise;

    assert.equal(emailRan, true);
    assert.deepEqual(sessions, ["email:email-user"]);
    assert.deepEqual(committed, ["email:email-user"]);
    assert.deepEqual(failures, []);
    assert.equal(guard.isCompleted(), true);
    assert.deepEqual(submittingStates, [true]);
  });

  it("blocks concurrent email submit while Google login is in-flight", async () => {
    const guard = createLoginSubmissionGuard();
    const googleDeferred = deferred<GuardedActionResult<{ user: string }>>();
    const sessions: string[] = [];
    let emailActionCalled = false;

    const googlePromise = runGuardedLogin({
      guard,
      action: () => googleDeferred.promise,
      persistSession: (data) => sessions.push(`google:${data.user}`),
      onFailure: () => {},
    });

    const emailRan = await runGuardedLogin({
      guard,
      action: async () => {
        emailActionCalled = true;
        return { ok: true, data: { user: "email-user" } };
      },
      persistSession: (data) => sessions.push(`email:${data.user}`),
      onFailure: () => {},
    });

    assert.equal(emailRan, false);
    assert.equal(emailActionCalled, false);

    googleDeferred.resolve({ ok: true, data: { user: "google-user" } });
    assert.equal(await googlePromise, true);
    assert.deepEqual(sessions, ["google:google-user"]);
  });

  it("prevents a second attempt from overwriting session or redirecting after completion", async () => {
    const guard = createLoginSubmissionGuard();
    const sessions: string[] = [];
    const committed: string[] = [];

    const first = await runGuardedLogin({
      guard,
      action: async () => ({ ok: true, data: { user: "first" } }),
      persistSession: (data) => sessions.push(data.user),
      onCommitted: (data) => committed.push(data.user),
      onFailure: () => {},
    });

    const second = await runGuardedLogin({
      guard,
      action: async () => ({ ok: true, data: { user: "second" } }),
      persistSession: (data) => sessions.push(data.user),
      onCommitted: (data) => committed.push(data.user),
      onFailure: () => {},
    });

    assert.equal(first, true);
    assert.equal(second, false);
    assert.deepEqual(sessions, ["first"]);
    assert.deepEqual(committed, ["first"]);
  });

  it("releases lock and surfaces error on API failure or transport exception, allowing retry", async () => {
    const guard = createLoginSubmissionGuard();
    const failures: string[] = [];
    const sessions: string[] = [];
    const submittingStates: boolean[] = [];

    const transportFailed = await runGuardedLogin({
      guard,
      setSubmitting: (active) => submittingStates.push(active),
      action: async () => {
        throw new Error("Network down");
      },
      persistSession: () => sessions.push("unexpected"),
      onFailure: (msg) => failures.push(msg),
    });

    assert.equal(transportFailed, false);
    assert.equal(guard.isLocked(), false);
    assert.equal(failures.length, 1);
    assert.equal(failures[0], "Gagal terhubung ke server. Silakan coba lagi.");
    assert.deepEqual(submittingStates, [true, false]);

    const apiFailed = await runGuardedLogin({
      guard,
      setSubmitting: (active) => submittingStates.push(active),
      action: async () => ({ ok: false, message: "Email atau kata sandi salah" }),
      persistSession: () => sessions.push("unexpected"),
      onFailure: (msg) => failures.push(msg),
    });

    assert.equal(apiFailed, false);
    assert.equal(guard.isLocked(), false);
    assert.equal(failures[1], "Email atau kata sandi salah");

    const retried = await runGuardedLogin({
      guard,
      setSubmitting: (active) => submittingStates.push(active),
      action: async () => ({ ok: true, data: { user: "retried-ok" } }),
      persistSession: (data) => sessions.push(data.user),
      onFailure: (msg) => failures.push(msg),
    });

    assert.equal(retried, true);
    assert.deepEqual(sessions, ["retried-ok"]);
    assert.equal(guard.isCompleted(), true);
  });

  it("ignores late resolve/reject after unmount (guard.dispose) and blocks new attempts", async () => {
    const guard = createLoginSubmissionGuard();
    const pendingResolve = deferred<GuardedActionResult<{ user: string }>>();
    const sessions: string[] = [];
    const committed: string[] = [];
    const failures: string[] = [];
    const submittingStates: boolean[] = [];

    const inFlightResolve = runGuardedLogin({
      guard,
      setSubmitting: (active) => submittingStates.push(active),
      action: () => pendingResolve.promise,
      persistSession: (data) => sessions.push(data.user),
      onCommitted: (data) => committed.push(data.user),
      onFailure: (msg) => failures.push(msg),
    });

    guard.dispose();
    assert.equal(guard.isDisposed(), true);
    assert.equal(guard.isLocked(), true);

    pendingResolve.resolve({ ok: true, data: { user: "stale-user" } });
    assert.equal(await inFlightResolve, false);
    assert.deepEqual(sessions, []);
    assert.deepEqual(committed, []);
    assert.deepEqual(failures, []);
    assert.deepEqual(submittingStates, [true]);

    const guard2 = createLoginSubmissionGuard();
    const pendingReject = deferred<GuardedActionResult<{ user: string }>>();
    const rejectSessions: string[] = [];
    const rejectFailures: string[] = [];
    const inFlightReject = runGuardedLogin({
      guard: guard2,
      action: () => pendingReject.promise,
      persistSession: () => rejectSessions.push("unexpected"),
      onFailure: (msg) => rejectFailures.push(msg),
    });
    guard2.dispose();
    pendingReject.reject(new Error("late failure"));
    assert.equal(await inFlightReject, false);
    assert.deepEqual(rejectSessions, []);
    assert.deepEqual(rejectFailures, []);

    let calledAfterDispose = false;
    const afterDisposeSessions: string[] = [];
    const afterDisposeFailures: string[] = [];
    const afterDispose = await runGuardedLogin({
      guard,
      action: async () => {
        calledAfterDispose = true;
        return { ok: true, data: { user: "blocked" } };
      },
      persistSession: () => afterDisposeSessions.push("unexpected"),
      onFailure: () => afterDisposeFailures.push("unexpected"),
    });
    assert.equal(afterDispose, false);
    assert.equal(calledAfterDispose, false);
    assert.deepEqual(afterDisposeSessions, []);
    assert.deepEqual(afterDisposeFailures, []);
  });

  it("keeps lock during persistSession, releases lock on storage error, and allows retry", async () => {
    const guard = createLoginSubmissionGuard();
    const sessions: string[] = [];
    const committed: string[] = [];
    const failures: string[] = [];
    const submittingStates: boolean[] = [];
    let lockedDuringPersist = false;
    let concurrentDuringPersistBlocked = false;

    const failedPersist = await runGuardedLogin({
      guard,
      setSubmitting: (active) => submittingStates.push(active),
      action: async () => ({ ok: true, data: { user: "quota-user" } }),
      persistSession: () => {
        lockedDuringPersist = guard.isLocked();
        concurrentDuringPersistBlocked = !guard.tryAcquire();
        throw new Error("QuotaExceededError");
      },
      onCommitted: (data) => committed.push(data.user),
      onFailure: (msg) => failures.push(msg),
    });

    assert.equal(failedPersist, false);
    assert.equal(lockedDuringPersist, true);
    assert.equal(concurrentDuringPersistBlocked, true);
    assert.deepEqual(committed, []);
    assert.equal(failures.length, 1);
    assert.equal(
      failures[0],
      "Gagal menyimpan sesi masuk di browser. Periksa ruang penyimpanan browser lalu coba lagi.",
    );
    assert.equal(guard.isCompleted(), false);
    assert.equal(guard.isLocked(), false);
    assert.deepEqual(submittingStates, [true, false]);

    const retrySessions: string[] = [];
    const retryCommitted: string[] = [];
    const retryFailures: string[] = [];
    const retried = await runGuardedLogin({
      guard,
      setSubmitting: (active) => submittingStates.push(active),
      action: async () => ({ ok: true, data: { user: "recovered-user" } }),
      persistSession: (data) => retrySessions.push(data.user),
      onCommitted: (data) => retryCommitted.push(data.user),
      onFailure: (msg) => retryFailures.push(msg),
    });

    assert.equal(retried, true);
    assert.deepEqual(retrySessions, ["recovered-user"]);
    assert.deepEqual(retryCommitted, ["recovered-user"]);
    assert.deepEqual(retryFailures, []);
    assert.equal(guard.isCompleted(), true);
  });
});

describe("parseGoogleIdToken", () => {
  it("rejects non-strings and blank strings, and trims valid tokens", () => {
    for (const invalid of [null, undefined, 123, {}, [], "", "   "]) {
      assert.equal(parseGoogleIdToken(invalid), null);
    }
    assert.equal(parseGoogleIdToken("  valid.jwt.token  "), "valid.jwt.token");
  });
});

describe("GIS fallback state & callback guard", () => {
  it("preserves failed state across remount and onLoad when GIS namespace is absent, and clears when ready", () => {
    const afterError = resolveGisStatusOnError();
    assert.equal(afterError, "failed");

    const remountWithoutGsi = resolveGisStatusOnMount(afterError, false);
    assert.equal(remountWithoutGsi, "failed");

    const onLoadWithoutGsi = resolveGisStatusOnLoad(false);
    assert.equal(onLoadWithoutGsi, "failed");

    const onLoadWithGsi = resolveGisStatusOnLoad(true);
    assert.equal(onLoadWithGsi, "ready");

    const remountWithGsi = resolveGisStatusOnMount(afterError, true);
    assert.equal(remountWithGsi, "ready");
  });

  it("allows GIS callback only when mounted and not disabled", () => {
    assert.equal(canHandleGisCallback({ mounted: true, disabled: false }), true);
    assert.equal(canHandleGisCallback({ mounted: false, disabled: false }), false);
    assert.equal(canHandleGisCallback({ mounted: true, disabled: true }), false);
    assert.equal(canHandleGisCallback({ mounted: false, disabled: true }), false);
  });
});

describe("post-login redirect & header auth helpers", () => {
  it("resolves post-login redirect by role", () => {
    assert.equal(resolvePostLoginRedirect("admin"), "/admin");
    assert.equal(resolvePostLoginRedirect("merchant"), "/merchant");
    assert.equal(resolvePostLoginRedirect("wisatawan"), "/destinations");
  });

  it("resolves header primary CTA by role", () => {
    assert.deepEqual(resolveHeaderPrimaryCta("admin"), {
      href: "/admin",
      label: "Dashboard",
    });
    assert.deepEqual(resolveHeaderPrimaryCta("merchant"), {
      href: "/merchant",
      label: "Dashboard",
    });
    assert.deepEqual(resolveHeaderPrimaryCta("wisatawan"), {
      href: "/destinations",
      label: "Jelajahi",
    });
  });

  it("formats user initials cleanly across single, multi-word, blank, and non-string names", () => {
    assert.equal(getUserInitials("Fauzi Ahmad Zaki"), "FZ");
    assert.equal(getUserInitials("Rani"), "RA");
    assert.equal(getUserInitials("   "), "U");
    assert.equal(getUserInitials(undefined), "U");
    assert.equal(getUserInitials(null), "U");
    assert.equal(getUserInitials(123), "U");
  });
});

function makeJwtWithExp(expSeconds: number): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ sub: "u-1", exp: expSeconds })).toString("base64url");
  return `${header}.${payload}.sig`;
}

function makeMockLockManager() {
  const queues = new Map<string, Promise<void>>();
  const activeCounts = new Map<string, number>();

  const request = (
    name: string,
    optionsOrCallback:
      | { mode?: "exclusive" | "shared" }
      | ((lock: { name: string; mode: string }) => unknown),
    maybeCallback?: (lock: { name: string; mode: string }) => unknown,
  ): Promise<unknown> => {
    const callback =
      typeof optionsOrCallback === "function" ? optionsOrCallback : maybeCallback!;
    const mode =
      typeof optionsOrCallback === "function"
        ? "exclusive"
        : (optionsOrCallback.mode ?? "exclusive");

    const prev = queues.get(name) ?? Promise.resolve();
    let releaseCurrent!: () => void;
    const currentDone = new Promise<void>((res) => {
      releaseCurrent = res;
    });
    queues.set(name, currentDone);

    return prev.then(async () => {
      activeCounts.set(name, (activeCounts.get(name) ?? 0) + 1);
      try {
        return await callback({ name, mode });
      } finally {
        activeCounts.set(name, (activeCounts.get(name) ?? 1) - 1);
        releaseCurrent();
      }
    });
  };

  return {
    request: request as unknown as LockManager["request"],
    query: async () => ({ held: [], pending: [] }),
    isHeld: (name = SESSION_LOCK_NAME) => (activeCounts.get(name) ?? 0) > 0,
  };
}

function makeFakeStorage(options?: {
  throwOnRemove?: boolean;
  silentNoopRemove?: boolean;
  throwOnSet?: boolean;
  throwOnSetKey?: string;
  throwOnGet?: boolean;
}) {
  const map = new Map<string, string>();
  return {
    map,
    options: options ?? {},
    getItem: (key: string) => {
      if (options?.throwOnGet) {
        throw new Error("SecurityError: getItem blocked");
      }
      return map.get(key) ?? null;
    },
    setItem: (key: string, value: string) => {
      if (options?.throwOnSet || options?.throwOnSetKey === key) {
        throw new Error("QuotaExceededError");
      }
      map.set(key, value);
    },
    removeItem: (key: string) => {
      if (options?.throwOnRemove) {
        throw new Error("SecurityError: storage blocked");
      }
      if (options?.silentNoopRemove) {
        return;
      }
      map.delete(key);
    },
  };
}

describe("JWT expiry & auth-store storage resilience", () => {
  it("detects expired, future, malformed, missing-exp, empty, and opaque tokens", () => {
    const nowMs = 1_700_000_000_000;
    const noExpJwt = `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from('{"sub":"u-1"}').toString("base64url")}.sig`;
    const nonNumExpJwt = `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from('{"exp":"9999999999"}').toString("base64url")}.sig`;

    assert.equal(isJwtTokenExpired("", nowMs), true);
    assert.equal(isJwtTokenExpired("   ", nowMs), true);
    assert.equal(isJwtTokenExpired("a.not-valid-base64!.c", nowMs), true);
    assert.equal(isJwtTokenExpired(".eyJleHAiOjk5OTk5OTk5OTl9.sig", nowMs), true);
    assert.equal(isJwtTokenExpired("hdr.eyJleHAiOjk5OTk5OTk5OTl9.", nowMs), true);
    assert.equal(isJwtTokenExpired(noExpJwt, nowMs), true);
    assert.equal(isJwtTokenExpired(nonNumExpJwt, nowMs), true);
    assert.equal(isJwtTokenExpired(makeJwtWithExp(1_699_999_999), nowMs), true);
    assert.equal(isJwtTokenExpired(makeJwtWithExp(1_700_000_000), nowMs), true);
    assert.equal(isJwtTokenExpired(makeJwtWithExp(1_700_000_060), nowMs), false);
    assert.equal(isJwtTokenExpired("opaque-test-token", nowMs), false);
  });

  it("readSession is pure on localStorage while hydrate cleans expired localStorage under Web Lock", async () => {
    const localStorage = makeFakeStorage();
    const sessionStorage = makeFakeStorage();
    const locks = makeMockLockManager();
    const expiredJwt = makeJwtWithExp(Math.floor(Date.now() / 1000) - 60);
    const sampleUser: AuthUser = {
      id: "u-1",
      name: "Sari",
      email: "sari@example.test",
      role: "wisatawan",
      provider: "google",
      avatarUrl: null,
      phone: null,
      city: null,
      bio: null,
      emailVerifiedAt: null,
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    };
    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ token: expiredJwt, user: sampleUser }),
    );

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      localStorage,
      sessionStorage,
      navigator: { locks },
    };
    useAuthStore.setState({ token: null, user: null, storageKind: null, hydrated: false });
    try {
      const session = readSession();
      assert.equal(session, null);
      // readSession must never call unlocked localStorage.removeItem
      assert.equal(localStorage.map.has(SESSION_KEY), true);

      await useAuthStore.getState().hydrate();
      assert.equal(useAuthStore.getState().hydrated, true);
      assert.equal(useAuthStore.getState().token, null);
      assert.equal(localStorage.map.has(SESSION_KEY), false);
    } finally {
      useAuthStore.setState({ token: null, user: null, storageKind: null, hydrated: false });
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });

  it("clearSession clears sessionStorage and in-memory state even if localStorage.removeItem throws", async () => {
    const localStorage = makeFakeStorage({ throwOnRemove: true });
    const sessionStorage = makeFakeStorage();
    const locks = makeMockLockManager();
    const sampleUser: AuthUser = {
      id: "u-2",
      name: "Budi",
      email: "budi@example.test",
      role: "wisatawan",
      provider: "local",
      avatarUrl: null,
      phone: null,
      city: null,
      bio: null,
      emailVerifiedAt: null,
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    };
    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ token: "opaque-token", user: sampleUser }),
    );
    useAuthStore.setState({
      token: "opaque-token",
      user: sampleUser,
      hydrated: true,
    });

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      localStorage,
      sessionStorage,
      navigator: { locks },
    };
    try {
      const cleared = await useAuthStore.getState().clearSession();
      assert.equal(cleared, false);
      assert.equal(sessionStorage.map.has(SESSION_KEY), false);
      assert.equal(useAuthStore.getState().token, null);
      assert.equal(useAuthStore.getState().user, null);
    } finally {
      useAuthStore.setState({ token: null, user: null, hydrated: false });
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });

  it("hydrate falls back to localStorage and sets hydrated=true when sessionStorage getter throws SecurityError", async () => {
    const localStorage = makeFakeStorage();
    const locks = makeMockLockManager();
    const validUser: AuthUser = {
      id: "u-3",
      name: "Dewi Lestari",
      email: "dewi@example.test",
      role: "wisatawan",
      provider: "google",
      avatarUrl: null,
      phone: null,
      city: null,
      bio: null,
      emailVerifiedAt: null,
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    };
    const futureJwt = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ token: futureJwt, user: validUser }),
    );

    const prevWindow = (globalThis as { window?: unknown }).window;
    const restrictedWindow = {
      localStorage,
      navigator: { locks },
      get sessionStorage() {
        throw new Error("SecurityError: sessionStorage getter blocked");
      },
    };
    (globalThis as { window?: unknown }).window = restrictedWindow;
    useAuthStore.setState({ token: null, user: null, hydrated: false });
    try {
      await useAuthStore.getState().hydrate();
      const state = useAuthStore.getState();
      assert.equal(state.hydrated, true);
      assert.equal(state.token, futureJwt);
      assert.equal(state.user?.name, "Dewi Lestari");
    } finally {
      useAuthStore.setState({ token: null, user: null, hydrated: false });
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }

    // Both getters throw -> hydrated still becomes true with null session
    (globalThis as { window?: unknown }).window = {
      get sessionStorage() {
        throw new Error("SecurityError");
      },
      get localStorage() {
        throw new Error("SecurityError");
      },
    };
    try {
      await useAuthStore.getState().hydrate();
      const state = useAuthStore.getState();
      assert.equal(state.hydrated, true);
      assert.equal(state.token, null);
      assert.equal(state.user, null);
    } finally {
      useAuthStore.setState({ token: null, user: null, hydrated: false });
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });

  it("readSession discards corrupted {} cached user objects and removes them", () => {
    assert.equal(isValidCachedAuthUser({}), false);
    assert.equal(isValidCachedAuthUser({ id: "1", name: "", email: "a@b.c", role: "wisatawan" }), false);

    const localStorage = makeFakeStorage();
    const sessionStorage = makeFakeStorage();
    const futureJwt = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ token: futureJwt, user: {} }),
    );

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      localStorage,
      sessionStorage,
    };
    try {
      assert.equal(readSession(), null);
      assert.equal(sessionStorage.map.has(SESSION_KEY), false);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });

  it("rolls back target and preserves old session when account switch fails to clear other storage", async () => {
    const locks = makeMockLockManager();
    const futureJwtA = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    const futureJwtB = makeJwtWithExp(Math.floor(Date.now() / 1000) + 7200);
    const userA: AuthUser = {
      id: "u-a",
      name: "Akun A",
      email: "a@example.test",
      role: "wisatawan",
      provider: "local",
      avatarUrl: null,
      phone: null,
      city: null,
      bio: null,
      emailVerifiedAt: null,
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    };
    const userB: AuthUser = {
      ...userA,
      id: "u-b",
      name: "Akun B",
      email: "b@example.test",
    };

    const prevWindow = (globalThis as { window?: unknown }).window;

    for (const mode of ["throwOnRemove", "silentNoopRemove"] as const) {
      const sessionStorage = makeFakeStorage({ [mode]: true });
      const localStorage = makeFakeStorage();
      sessionStorage.setItem(
        SESSION_KEY,
        JSON.stringify({ token: futureJwtA, user: userA }),
      );
      (globalThis as { window?: unknown }).window = {
        sessionStorage,
        localStorage,
        navigator: { locks },
      };
      useAuthStore.setState({
        token: futureJwtA,
        user: userA,
        storageKind: "sessionStorage",
        hydrated: true,
      });

      await assert.rejects(
        () => useAuthStore.getState().setSession({ token: futureJwtB, user: userB }, true),
        /Failed to clear previous browser session/,
      );
      assert.equal(localStorage.map.has(SESSION_KEY), false);
      assert.equal(readSession()?.user.id, "u-a");
      assert.equal(useAuthStore.getState().token, futureJwtA);
      assert.equal(useAuthStore.getState().user?.id, "u-a");
    }

    // QuotaExceededError on localStorage.setItem preserves sessionStorage A untouched
    const sessionQuota = makeFakeStorage();
    const localQuota = makeFakeStorage({ throwOnSet: true });
    sessionQuota.setItem(
      SESSION_KEY,
      JSON.stringify({ token: futureJwtA, user: userA }),
    );
    (globalThis as { window?: unknown }).window = {
      sessionStorage: sessionQuota,
      localStorage: localQuota,
      navigator: { locks },
    };
    useAuthStore.setState({
      token: futureJwtA,
      user: userA,
      storageKind: "sessionStorage",
      hydrated: true,
    });
    await assert.rejects(
      () => useAuthStore.getState().setSession({ token: futureJwtB, user: userB }, true),
      /QuotaExceededError/,
    );
    assert.equal(readSession()?.user.id, "u-a");

    // Reverse switch: localStorage A -> remember=false (sessionStorage B) when localStorage.removeItem throws
    const sessionRev = makeFakeStorage();
    const localRev = makeFakeStorage({ throwOnRemove: true });
    localRev.setItem(
      SESSION_KEY,
      JSON.stringify({ token: futureJwtA, user: userA }),
    );
    (globalThis as { window?: unknown }).window = {
      sessionStorage: sessionRev,
      localStorage: localRev,
      navigator: { locks },
    };
    useAuthStore.setState({
      token: futureJwtA,
      user: userA,
      storageKind: "localStorage",
      hydrated: true,
    });
    await assert.rejects(
      () => useAuthStore.getState().setSession({ token: futureJwtB, user: userB }, false),
      /Failed to clear previous browser session/,
    );
    assert.equal(sessionRev.map.has(SESSION_KEY), false);
    assert.equal(readSession()?.user.id, "u-a");

    useAuthStore.setState({
      token: null,
      user: null,
      storageKind: null,
      hydrated: false,
    });
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("updateUser never promotes a temporary sessionStorage session to localStorage when sessionStorage fails", async () => {
    const locks = makeMockLockManager();
    const futureJwt = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    const user: AuthUser = {
      id: "u-temp",
      name: "Temp User",
      email: "temp@example.test",
      role: "wisatawan",
      provider: "google",
      avatarUrl: null,
      phone: null,
      city: null,
      bio: null,
      emailVerifiedAt: null,
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    };
    const freshUser: AuthUser = { ...user, name: "Temp Updated" };

    const prevWindow = (globalThis as { window?: unknown }).window;

    // Case 1: setSession(..., false), then sessionStorage getItem/setItem throw during updateUser
    const session1 = makeFakeStorage();
    const local1 = makeFakeStorage();
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session1,
      localStorage: local1,
      navigator: { locks },
    };
    await useAuthStore.getState().setSession({ token: futureJwt, user }, false);
    session1.options.throwOnGet = true;
    session1.options.throwOnSet = true;
    await useAuthStore.getState().updateUser(freshUser);
    assert.equal(local1.map.has(SESSION_KEY), false);
    assert.equal(useAuthStore.getState().user?.name, "Temp Updated");

    // Case 2: hydrate() from sessionStorage, then sessionStorage blocked during updateUser
    const session2 = makeFakeStorage();
    const local2 = makeFakeStorage();
    session2.setItem(SESSION_KEY, JSON.stringify({ token: futureJwt, user }));
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session2,
      localStorage: local2,
      navigator: { locks },
    };
    useAuthStore.setState({
      token: null,
      user: null,
      storageKind: null,
      hydrated: false,
    });
    await useAuthStore.getState().hydrate();
    assert.equal(useAuthStore.getState().storageKind, "sessionStorage");
    (globalThis as { window?: unknown }).window = {
      get sessionStorage() {
        throw new Error("SecurityError: blocked");
      },
      localStorage: local2,
      navigator: { locks },
    };
    await useAuthStore.getState().updateUser(freshUser);
    assert.equal(local2.map.has(SESSION_KEY), false);
    assert.equal(useAuthStore.getState().user?.name, "Temp Updated");

    useAuthStore.setState({
      token: null,
      user: null,
      storageKind: null,
      hydrated: false,
    });
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("aborts account switch when other.getItem() or target.getItem() throws, while allowing blocked getter fallback", async () => {
    const locks = makeMockLockManager();
    const futureJwtA = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    const futureJwtB = makeJwtWithExp(Math.floor(Date.now() / 1000) + 7200);
    const futureJwtC = makeJwtWithExp(Math.floor(Date.now() / 1000) + 10800);
    const userA: AuthUser = {
      id: "u-a",
      name: "Akun A",
      email: "a@example.test",
      role: "wisatawan",
      provider: "local",
      avatarUrl: null,
      phone: null,
      city: null,
      bio: null,
      emailVerifiedAt: null,
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    };
    const userB: AuthUser = { ...userA, id: "u-b", name: "Akun B", email: "b@example.test" };
    const userC: AuthUser = { ...userA, id: "u-c", name: "Akun C", email: "c@example.test" };

    const prevWindow = (globalThis as { window?: unknown }).window;

    // 1. other.getItem() temporarily throws during A (sessionStorage) -> B (localStorage)
    const session1 = makeFakeStorage({ throwOnGet: true });
    const local1 = makeFakeStorage();
    session1.setItem(SESSION_KEY, JSON.stringify({ token: futureJwtA, user: userA }));
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session1,
      localStorage: local1,
      navigator: { locks },
    };
    useAuthStore.setState({
      token: futureJwtA,
      user: userA,
      storageKind: "sessionStorage",
      hydrated: true,
    });
    await assert.rejects(
      () => useAuthStore.getState().setSession({ token: futureJwtB, user: userB }, true),
      /Failed to inspect previous browser session/,
    );
    assert.equal(local1.map.has(SESSION_KEY), false);
    session1.options.throwOnGet = false;
    assert.equal(readSession()?.user.id, "u-a");
    assert.equal(useAuthStore.getState().user?.id, "u-a");

    // 2. Blocked sessionStorage getter (other === null) still falls back to localStorage cleanly
    const localBlockedFallback = makeFakeStorage();
    (globalThis as { window?: unknown }).window = {
      get sessionStorage() {
        throw new Error("SecurityError: blocked");
      },
      localStorage: localBlockedFallback,
      navigator: { locks },
    };
    await useAuthStore.getState().setSession({ token: futureJwtB, user: userB }, true);
    assert.equal(useAuthStore.getState().user?.id, "u-b");
    assert.equal(readSession()?.user.id, "u-b");

    // 3. target.getItem() throws during snapshot when localStorage holds C and sessionStorage holds A
    const session3 = makeFakeStorage();
    const local3 = makeFakeStorage({ throwOnGet: true });
    session3.setItem(SESSION_KEY, JSON.stringify({ token: futureJwtA, user: userA }));
    local3.setItem(SESSION_KEY, JSON.stringify({ token: futureJwtC, user: userC }));
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session3,
      localStorage: local3,
      navigator: { locks },
    };
    await assert.rejects(
      () => useAuthStore.getState().setSession({ token: futureJwtB, user: userB }, true),
      /Failed to snapshot target browser storage/,
    );
    local3.options.throwOnGet = false;
    assert.equal(JSON.parse(local3.getItem(SESSION_KEY)!).user.id, "u-c");
    assert.equal(JSON.parse(session3.getItem(SESSION_KEY)!).user.id, "u-a");

    useAuthStore.setState({
      token: null,
      user: null,
      storageKind: null,
      hydrated: false,
    });
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("setSession rejects invalid incoming payload before touching storage or in-memory state", async () => {
    const locks = makeMockLockManager();
    const futureJwt = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    const expiredJwt = makeJwtWithExp(Math.floor(Date.now() / 1000) - 60);
    const validUser: AuthUser = {
      id: "u-valid",
      name: "Valid User",
      email: "valid@example.test",
      role: "wisatawan",
      provider: "local",
      avatarUrl: null,
      phone: null,
      city: null,
      bio: null,
      emailVerifiedAt: null,
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    };

    const prevWindow = (globalThis as { window?: unknown }).window;
    const sessionStorage = makeFakeStorage();
    const localStorage = makeFakeStorage();
    (globalThis as { window?: unknown }).window = {
      sessionStorage,
      localStorage,
      navigator: { locks },
    };

    await useAuthStore.getState().setSession({ token: futureJwt, user: validUser }, true);

    await assert.rejects(
      () => useAuthStore.getState().setSession({ token: expiredJwt, user: validUser }, true),
      /Invalid session payload/,
    );
    await assert.rejects(
      () => useAuthStore.getState().setSession({ token: futureJwt, user: {} as AuthUser }, true),
      /Invalid session payload/,
    );
    assert.equal(readSession()?.user.id, "u-valid");
    assert.equal(useAuthStore.getState().token, futureJwt);
    assert.equal(useAuthStore.getState().user?.id, "u-valid");

    useAuthStore.setState({
      token: null,
      user: null,
      storageKind: null,
      hydrated: false,
    });
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("staged PENDING_SESSION_KEY prevents B activation on reload when both cleanup and pending removal fail", async () => {
    const locks = makeMockLockManager();
    const futureJwtA = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    const futureJwtB = makeJwtWithExp(Math.floor(Date.now() / 1000) + 7200);
    const futureJwtC = makeJwtWithExp(Math.floor(Date.now() / 1000) + 10800);
    const userA: AuthUser = {
      id: "u-a",
      name: "Akun A",
      email: "a@example.test",
      role: "wisatawan",
      provider: "local",
      avatarUrl: null,
      phone: null,
      city: null,
      bio: null,
      emailVerifiedAt: null,
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    };
    const userB: AuthUser = { ...userA, id: "u-b", name: "Akun B", email: "b@example.test" };
    const userC: AuthUser = { ...userA, id: "u-c", name: "Akun C", email: "c@example.test" };

    const prevWindow = (globalThis as { window?: unknown }).window;

    // 1. A in localStorage -> login B (remember=false) where BOTH localStorage.removeItem AND sessionStorage.removeItem fail
    const session1 = makeFakeStorage({ throwOnRemove: true });
    const local1 = makeFakeStorage({ throwOnRemove: true });
    local1.setItem(SESSION_KEY, JSON.stringify({ token: futureJwtA, user: userA }));
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session1,
      localStorage: local1,
      navigator: { locks },
    };
    useAuthStore.setState({
      token: futureJwtA,
      user: userA,
      storageKind: "localStorage",
      hydrated: true,
    });

    await assert.rejects(
      () => useAuthStore.getState().setSession({ token: futureJwtB, user: userB }, false),
      /Failed to clear previous browser session/,
    );
    assert.equal(useAuthStore.getState().user?.id, "u-a");
    assert.equal(session1.getItem(SESSION_KEY), null);
    assert.ok(session1.getItem(PENDING_SESSION_KEY));
    assert.equal(readSession()?.user.id, "u-a");
    await useAuthStore.getState().hydrate();
    assert.equal(useAuthStore.getState().user?.id, "u-a");

    // 2. Existing target snapshot C (sessionStorage=C, localStorage=A) -> login B (remember=false) where BOTH cleanup & target remove fail
    const session2 = makeFakeStorage({ throwOnRemove: true });
    const local2 = makeFakeStorage({ throwOnRemove: true });
    session2.setItem(SESSION_KEY, JSON.stringify({ token: futureJwtC, user: userC }));
    local2.setItem(SESSION_KEY, JSON.stringify({ token: futureJwtA, user: userA }));
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session2,
      localStorage: local2,
      navigator: { locks },
    };
    await assert.rejects(
      () => useAuthStore.getState().setSession({ token: futureJwtB, user: userB }, false),
      /Failed to clear previous browser session/,
    );
    assert.equal(JSON.parse(session2.getItem(SESSION_KEY)!).user.id, "u-c");
    assert.equal(JSON.parse(local2.getItem(SESSION_KEY)!).user.id, "u-a");
    assert.equal(readSession()?.user.id, "u-c");

    // 3. Activation failure after other cleanup (target.setItem(SESSION_KEY) throws) restores A in other
    const session3 = makeFakeStorage({ throwOnSetKey: SESSION_KEY });
    const local3 = makeFakeStorage();
    local3.setItem(SESSION_KEY, JSON.stringify({ token: futureJwtA, user: userA }));
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session3,
      localStorage: local3,
      navigator: { locks },
    };
    await assert.rejects(
      () => useAuthStore.getState().setSession({ token: futureJwtB, user: userB }, false),
      /QuotaExceededError/,
    );
    assert.equal(session3.getItem(SESSION_KEY), null);
    assert.equal(session3.getItem(PENDING_SESSION_KEY), null);
    assert.equal(readSession()?.user.id, "u-a");

    useAuthStore.setState({
      token: null,
      user: null,
      storageKind: null,
      hydrated: false,
    });
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("handles 3-state cleanup verification and conditional restore without losing A or overwriting concurrent D", async () => {
    const locks = makeMockLockManager();
    const futureJwtA = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    const futureJwtB = makeJwtWithExp(Math.floor(Date.now() / 1000) + 7200);
    const futureJwtD = makeJwtWithExp(Math.floor(Date.now() / 1000) + 10800);
    const userA: AuthUser = {
      id: "u-a",
      name: "Akun A",
      email: "a@example.test",
      role: "wisatawan",
      provider: "local",
      avatarUrl: null,
      phone: null,
      city: null,
      bio: null,
      emailVerifiedAt: null,
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    };
    const userB: AuthUser = { ...userA, id: "u-b", name: "Akun B", email: "b@example.test" };
    const userD: AuthUser = { ...userA, id: "u-d", name: "Akun D", email: "d@example.test" };

    const prevWindow = (globalThis as { window?: unknown }).window;

    // 1. Source removed + verification getItem throws once then returns null -> bounded retry verifies cleared, B succeeds
    const local1Map = new Map<string, string>([
      [SESSION_KEY, JSON.stringify({ token: futureJwtA, user: userA })],
    ]);
    let getCalls1 = 0;
    const local1: Storage = {
      get length() { return local1Map.size; },
      clear: () => local1Map.clear(),
      key: (i) => [...local1Map.keys()][i] ?? null,
      getItem: (key) => {
        getCalls1 += 1;
        // call 1 = initial read, call 2 = pre-remove recheck, call 3 = first inspectOtherCleanup attempt (throws), call 4 = retry (null)
        if (getCalls1 === 3) {
          throw new Error("Transient read error");
        }
        return local1Map.get(key) ?? null;
      },
      setItem: (key, val) => { local1Map.set(key, val); },
      removeItem: (key) => { local1Map.delete(key); },
    };
    const session1 = makeFakeStorage();
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session1,
      localStorage: local1,
      navigator: { locks },
    };
    await useAuthStore.getState().setSession({ token: futureJwtB, user: userB }, false);
    assert.equal(useAuthStore.getState().user?.id, "u-b");
    assert.equal(local1Map.has(SESSION_KEY), false);
    assert.equal(readSession()?.user.id, "u-b");

    // 2. removeItem actually deletes A and then throws -> aborts, sees key null, restores A via restoreOtherIfEmpty
    const local2Map = new Map<string, string>([
      [SESSION_KEY, JSON.stringify({ token: futureJwtA, user: userA })],
    ]);
    const local2: Storage = {
      get length() { return local2Map.size; },
      clear: () => local2Map.clear(),
      key: (i) => [...local2Map.keys()][i] ?? null,
      getItem: (key) => local2Map.get(key) ?? null,
      setItem: (key, val) => { local2Map.set(key, val); },
      removeItem: (key) => {
        local2Map.delete(key);
        throw new Error("removeItem threw after deleting");
      },
    };
    const session2 = makeFakeStorage();
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session2,
      localStorage: local2,
      navigator: { locks },
    };
    useAuthStore.setState({
      token: futureJwtA,
      user: userA,
      storageKind: "localStorage",
      hydrated: true,
    });
    await assert.rejects(
      () => useAuthStore.getState().setSession({ token: futureJwtB, user: userB }, false),
      /Failed to clear previous browser session/,
    );
    assert.equal(readSession()?.user.id, "u-a");
    assert.equal(session2.getItem(SESSION_KEY), null);

    // 3. Source removed + verification getItem throws persistently ("unknown") -> aborts with verify error, target untouched
    const local3Map = new Map<string, string>([
      [SESSION_KEY, JSON.stringify({ token: futureJwtA, user: userA })],
    ]);
    let failGet3 = false;
    let setCalls3 = 0;
    const local3: Storage = {
      get length() { return local3Map.size; },
      clear: () => local3Map.clear(),
      key: (i) => [...local3Map.keys()][i] ?? null,
      getItem: (key) => {
        if (failGet3) throw new Error("Persistent read failure");
        return local3Map.get(key) ?? null;
      },
      setItem: (key, val) => {
        setCalls3 += 1;
        local3Map.set(key, val);
      },
      removeItem: (key) => {
        local3Map.delete(key);
        failGet3 = true;
      },
    };
    const session3 = makeFakeStorage();
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session3,
      localStorage: local3,
      navigator: { locks },
    };
    await assert.rejects(
      () => useAuthStore.getState().setSession({ token: futureJwtB, user: userB }, false),
      /Failed to verify previous browser session cleanup/,
    );
    assert.equal(setCalls3, 0);
    assert.equal(session3.getItem(SESSION_KEY), null);
    assert.equal(session3.getItem(PENDING_SESSION_KEY), null);

    // 4. Activation failure when another tab concurrently wrote D into other -> restoreOtherIfEmpty does NOT overwrite D
    const local4bMap = new Map<string, string>([
      [SESSION_KEY, JSON.stringify({ token: futureJwtA, user: userA })],
    ]);
    const local4b: Storage = {
      get length() { return local4bMap.size; },
      clear: () => local4bMap.clear(),
      key: (i) => [...local4bMap.keys()][i] ?? null,
      getItem: (key) => local4bMap.get(key) ?? null,
      setItem: (key, val) => { local4bMap.set(key, val); },
      removeItem: (key) => { local4bMap.delete(key); },
    };
    const session4b: Storage = {
      get length() { return 0; },
      clear: () => {},
      key: () => null,
      getItem: () => null,
      setItem: (key) => {
        if (key === SESSION_KEY) {
          local4bMap.set(SESSION_KEY, JSON.stringify({ token: futureJwtD, user: userD }));
          throw new Error("QuotaExceededError");
        }
      },
      removeItem: () => {},
    };
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session4b,
      localStorage: local4b,
      navigator: { locks },
    };
    await assert.rejects(
      () => useAuthStore.getState().setSession({ token: futureJwtB, user: userB }, false),
      /QuotaExceededError/,
    );
    assert.equal(JSON.parse(local4bMap.get(SESSION_KEY)!).user.id, "u-d");

    useAuthStore.setState({
      token: null,
      user: null,
      storageKind: null,
      hydrated: false,
    });
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });
});


describe("Web Locks cross-tab serialization & Contract #3", () => {
  function makeTestUser(id: string, name: string): AuthUser {
    return {
      id,
      name,
      email: `${id}@example.test`,
      role: "wisatawan",
      provider: "local",
      avatarUrl: null,
      phone: null,
      city: null,
      bio: null,
      emailVerifiedAt: null,
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    };
  }

  it("serializes concurrent two-tab setSession calls via shared Web Lock so Tab 2 waits until Tab 1 finishes", async () => {
    const sharedLocks = makeMockLockManager();
    const local = makeFakeStorage();
    const session = makeFakeStorage();
    const jwtA = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    const jwtB = makeJwtWithExp(Math.floor(Date.now() / 1000) + 7200);
    const jwtD = makeJwtWithExp(Math.floor(Date.now() / 1000) + 10800);
    const userA = makeTestUser("u-a", "Akun A");
    const userB = makeTestUser("u-b", "Akun B");
    const userD = makeTestUser("u-d", "Akun D");

    session.setItem(SESSION_KEY, JSON.stringify({ token: jwtA, user: userA }));

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session,
      localStorage: local,
      navigator: { locks: sharedLocks },
    };

    const events: string[] = [];
    const barrierEntered = deferred<void>();
    const releaseBarrier = deferred<void>();

    // Hold lock from a simulated Tab 1 operation before Tab 2 runs setSession(D, true)
    const tab1Promise = sharedLocks.request(
      SESSION_LOCK_NAME,
      { mode: "exclusive" },
      async () => {
        events.push("tab1:lock-acquired");
        barrierEntered.resolve();
        await releaseBarrier.promise;
        // Tab 1 completes A -> B switch
        session.removeItem(SESSION_KEY);
        local.setItem(SESSION_KEY, JSON.stringify({ token: jwtB, user: userB }));
        events.push("tab1:committed-B");
      },
    );

    await barrierEntered.promise;
    assert.equal(sharedLocks.isHeld(SESSION_LOCK_NAME), true);

    // Tab 2 starts setSession(D, true) while Tab 1 holds the exclusive lock
    const tab2Promise = useAuthStore
      .getState()
      .setSession({ token: jwtD, user: userD }, true)
      .then(() => {
        events.push("tab2:committed-D");
      });

    // Yield microtasks: Tab 2 must still be waiting behind Tab 1
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(events, ["tab1:lock-acquired"]);
    assert.equal(local.getItem(SESSION_KEY), null);

    releaseBarrier.resolve();
    await Promise.all([tab1Promise, tab2Promise]);

    assert.deepEqual(events, [
      "tab1:lock-acquired",
      "tab1:committed-B",
      "tab2:committed-D",
    ]);
    assert.equal(readSession()?.user.id, "u-d");
    assert.equal(useAuthStore.getState().user?.id, "u-d");

    useAuthStore.setState({ token: null, user: null, storageKind: null, hydrated: false });
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("re-checks other.getItem(SESSION_KEY) === otherRaw right before removeItem and aborts preserving D", async () => {
    const locks = makeMockLockManager();
    const jwtA = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    const jwtB = makeJwtWithExp(Math.floor(Date.now() / 1000) + 7200);
    const jwtD = makeJwtWithExp(Math.floor(Date.now() / 1000) + 10800);
    const userA = makeTestUser("u-a", "Akun A");
    const userB = makeTestUser("u-b", "Akun B");
    const userD = makeTestUser("u-d", "Akun D");

    const localMap = new Map<string, string>([
      [SESSION_KEY, JSON.stringify({ token: jwtA, user: userA })],
    ]);
    let getCalls = 0;
    let removeCalled = false;
    const local: Storage = {
      get length() { return localMap.size; },
      clear: () => localMap.clear(),
      key: (i) => [...localMap.keys()][i] ?? null,
      getItem: (key) => {
        getCalls += 1;
        // 1st call: initial read (A). 2nd call: pre-remove re-check -> simulate D written concurrently!
        if (key === SESSION_KEY && getCalls === 2) {
          localMap.set(SESSION_KEY, JSON.stringify({ token: jwtD, user: userD }));
        }
        return localMap.get(key) ?? null;
      },
      setItem: (key, val) => { localMap.set(key, val); },
      removeItem: (key) => {
        removeCalled = true;
        localMap.delete(key);
      },
    };
    const session = makeFakeStorage();

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session,
      localStorage: local,
      navigator: { locks },
    };

    await assert.rejects(
      () => useAuthStore.getState().setSession({ token: jwtB, user: userB }, false),
      /Failed to clear previous browser session/,
    );
    assert.equal(removeCalled, false);
    assert.equal(JSON.parse(localMap.get(SESSION_KEY)!).user.id, "u-d");
    assert.equal(session.getItem(SESSION_KEY), null);
    assert.equal(session.getItem(PENDING_SESSION_KEY), null);

    useAuthStore.setState({ token: null, user: null, storageKind: null, hydrated: false });
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("serializes Tab 2 D behind Tab 1 empty-restore rollback so Tab 2 waits until Tab 1 releases lock", async () => {
    const sharedLocks = makeMockLockManager();
    const jwtA = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    const jwtB = makeJwtWithExp(Math.floor(Date.now() / 1000) + 7200);
    const jwtD = makeJwtWithExp(Math.floor(Date.now() / 1000) + 10800);
    const userA = makeTestUser("u-a", "Akun A");
    const userB = makeTestUser("u-b", "Akun B");
    const userD = makeTestUser("u-d", "Akun D");

    const local = makeFakeStorage();
    const session = makeFakeStorage({ throwOnSetKey: SESSION_KEY });
    local.setItem(SESSION_KEY, JSON.stringify({ token: jwtA, user: userA }));

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session,
      localStorage: local,
      navigator: { locks: sharedLocks },
    };

    // Tab 1 attempts A -> B (fails activation, restores A inside lock)
    const tab1 = assert.rejects(
      () => useAuthStore.getState().setSession({ token: jwtB, user: userB }, false),
      /QuotaExceededError/,
    );
    // Tab 2 concurrently writes D to localStorage via setSession(D, true)
    const tab2 = useAuthStore.getState().setSession({ token: jwtD, user: userD }, true);

    await Promise.all([tab1, tab2]);
    assert.equal(JSON.parse(local.getItem(SESSION_KEY)!).user.id, "u-d");
    assert.equal(useAuthStore.getState().user?.id, "u-d");

    useAuthStore.setState({ token: null, user: null, storageKind: null, hydrated: false });
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("epoch-guards and lock-verifies delayed updateUser against newer setSession, clearSession, and external Tab 2 D", async () => {
    const locks = makeMockLockManager();
    const jwtA = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    const jwtB = makeJwtWithExp(Math.floor(Date.now() / 1000) + 7200);
    const jwtD = makeJwtWithExp(Math.floor(Date.now() / 1000) + 10800);
    const userA = makeTestUser("u-a", "Akun A");
    const freshUserA: AuthUser = { ...userA, name: "Akun A Fresh" };
    const userB = makeTestUser("u-b", "Akun B");
    const userD = makeTestUser("u-d", "Akun D");

    const local = makeFakeStorage();
    const session = makeFakeStorage();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session,
      localStorage: local,
      navigator: { locks },
    };

    // Case 1: updateUser(freshUserA) queued behind lock while setSession(B) is in-flight -> epoch changes, B is preserved
    await useAuthStore.getState().setSession({ token: jwtA, user: userA }, true);
    const pSetB = useAuthStore.getState().setSession({ token: jwtB, user: userB }, true);
    const pUpdateA = useAuthStore.getState().updateUser(freshUserA);
    await Promise.all([pSetB, pUpdateA]);
    assert.equal(useAuthStore.getState().user?.id, "u-b");
    assert.equal(readSession()?.user.id, "u-b");

    // Case 2: updateUser(freshUserB) queued behind clearSession() -> does not resurrect logged-out session
    const freshUserB: AuthUser = { ...userB, name: "Akun B Fresh" };
    const pClear = useAuthStore.getState().clearSession();
    const pUpdateB = useAuthStore.getState().updateUser(freshUserB);
    await Promise.all([pClear, pUpdateB]);
    assert.equal(useAuthStore.getState().token, null);
    assert.equal(useAuthStore.getState().user, null);
    assert.equal(readSession(), null);

    // Case 3: external Tab 2 wrote D into localStorage before updateUser(freshUserA) acquires lock -> aborts without overwriting D
    await useAuthStore.getState().setSession({ token: jwtA, user: userA }, true);
    local.setItem(SESSION_KEY, JSON.stringify({ token: jwtD, user: userD }));
    await useAuthStore.getState().updateUser(freshUserA);
    assert.equal(JSON.parse(local.getItem(SESSION_KEY)!).user.id, "u-d");
    assert.equal(useAuthStore.getState().user?.name, "Akun A");

    useAuthStore.setState({ token: null, user: null, storageKind: null, hydrated: false });
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("releases Web Lock on rollback/cleanup/activation failure so subsequent operations do not deadlock", async () => {
    const locks = makeMockLockManager();
    const jwtA = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    const jwtB = makeJwtWithExp(Math.floor(Date.now() / 1000) + 7200);
    const userA = makeTestUser("u-a", "Akun A");
    const userB = makeTestUser("u-b", "Akun B");

    const local = makeFakeStorage({ throwOnRemove: true });
    const session = makeFakeStorage();
    local.setItem(SESSION_KEY, JSON.stringify({ token: jwtA, user: userA }));

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session,
      localStorage: local,
      navigator: { locks },
    };

    await assert.rejects(
      () => useAuthStore.getState().setSession({ token: jwtB, user: userB }, false),
      /Failed to clear previous browser session/,
    );
    assert.equal(locks.isHeld(SESSION_LOCK_NAME), false);

    local.options.throwOnRemove = false;
    await useAuthStore.getState().setSession({ token: jwtB, user: userB }, false);
    assert.equal(useAuthStore.getState().user?.id, "u-b");
    assert.equal(await useAuthStore.getState().clearSession(), true);
    assert.equal(locks.isHeld(SESSION_LOCK_NAME), false);

    useAuthStore.setState({ token: null, user: null, storageKind: null, hydrated: false });
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("enforces Contract #2(b) when navigator.locks is unavailable", async () => {
    const jwtA = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    const jwtB = makeJwtWithExp(Math.floor(Date.now() / 1000) + 7200);
    const userA = makeTestUser("u-a", "Akun A");
    const userB = makeTestUser("u-b", "Akun B");

    const local = makeFakeStorage();
    const session = makeFakeStorage();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session,
      localStorage: local,
    };

    // remember=true rejects without touching storage or state
    await assert.rejects(
      () => useAuthStore.getState().setSession({ token: jwtB, user: userB }, true),
      /Cross-tab session lock unavailable/,
    );
    assert.equal(local.map.has(SESSION_KEY), false);
    assert.equal(useAuthStore.getState().token, null);

    // remember=false with active localStorage session rejects without touching localStorage or sessionStorage
    local.setItem(SESSION_KEY, JSON.stringify({ token: jwtA, user: userA }));
    await assert.rejects(
      () => useAuthStore.getState().setSession({ token: jwtB, user: userB }, false),
      /Cross-tab session lock unavailable/,
    );
    assert.equal(session.map.has(SESSION_KEY), false);
    assert.equal(JSON.parse(local.getItem(SESSION_KEY)!).user.id, "u-a");

    // clearSession clears memory + sessionStorage, does NOT remove localStorage without lock, and returns false
    session.setItem(SESSION_KEY, JSON.stringify({ token: jwtB, user: userB }));
    useAuthStore.setState({ token: jwtB, user: userB, storageKind: "sessionStorage", hydrated: true });
    const cleared = await useAuthStore.getState().clearSession();
    assert.equal(cleared, false);
    assert.equal(useAuthStore.getState().token, null);
    assert.equal(session.map.has(SESSION_KEY), false);
    assert.equal(JSON.parse(local.getItem(SESSION_KEY)!).user.id, "u-a");

    // remember=false succeeds when localStorage is empty
    local.map.clear();
    await useAuthStore.getState().setSession({ token: jwtB, user: userB }, false);
    assert.equal(useAuthStore.getState().user?.id, "u-b");
    assert.equal(useAuthStore.getState().storageKind, "sessionStorage");
    assert.equal(await useAuthStore.getState().clearSession(), true);

    useAuthStore.setState({ token: null, user: null, storageKind: null, hydrated: false });
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("hydrate CAS cleanup refuses to delete localStorage if another tab replaced expired entry with valid D", async () => {
    const sharedLocks = makeMockLockManager();
    const expiredJwt = makeJwtWithExp(Math.floor(Date.now() / 1000) - 60);
    const jwtD = makeJwtWithExp(Math.floor(Date.now() / 1000) + 10800);
    const userA = makeTestUser("u-a", "Akun A");
    const userD = makeTestUser("u-d", "Akun D");

    const local = makeFakeStorage();
    const session = makeFakeStorage();
    local.setItem(SESSION_KEY, JSON.stringify({ token: expiredJwt, user: userA }));

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session,
      localStorage: local,
      navigator: { locks: sharedLocks },
    };

    const barrierEntered = deferred<void>();
    const releaseBarrier = deferred<void>();
    const holder = sharedLocks.request(
      SESSION_LOCK_NAME,
      { mode: "exclusive" },
      async () => {
        barrierEntered.resolve();
        await releaseBarrier.promise;
        // Another tab replaces expired entry with valid D before hydrate's CAS cleanup runs
        local.setItem(SESSION_KEY, JSON.stringify({ token: jwtD, user: userD }));
      },
    );
    await barrierEntered.promise;

    useAuthStore.setState({ token: null, user: null, storageKind: null, hydrated: false });
    const hydratePromise = useAuthStore.getState().hydrate();
    // Synchronous hydration sets hydrated=true immediately
    assert.equal(useAuthStore.getState().hydrated, true);

    releaseBarrier.resolve();
    await Promise.all([holder, hydratePromise]);

    assert.equal(JSON.parse(local.getItem(SESSION_KEY)!).user.id, "u-d");

    useAuthStore.setState({ token: null, user: null, storageKind: null, hydrated: false });
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("runGuardedLogin awaits async persistSession and aborts onCommitted if disposed while waiting", async () => {
    const guard = createLoginSubmissionGuard();
    const persistBarrier = deferred<void>();
    const committed: string[] = [];
    const failures: string[] = [];

    const runPromise = runGuardedLogin({
      guard,
      action: async () => ({ ok: true, data: { user: "async-user" } }),
      persistSession: async () => {
        await persistBarrier.promise;
      },
      onCommitted: (data) => committed.push(data.user),
      onFailure: (msg) => failures.push(msg),
    });

    // Yield until persistSession is awaiting
    await Promise.resolve();
    await Promise.resolve();
    guard.dispose();
    persistBarrier.resolve();

    const ok = await runPromise;
    assert.equal(ok, false);
    assert.deepEqual(committed, []);
    assert.deepEqual(failures, []);
  });

  it("clearSession queued behind an in-flight setSession(B, true) clears both storage and Zustand memory", async () => {
    const sharedLocks = makeMockLockManager();
    const local = makeFakeStorage();
    const session = makeFakeStorage();
    const jwtB = makeJwtWithExp(Math.floor(Date.now() / 1000) + 7200);
    const userB = makeTestUser("u-b", "Akun B");

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session,
      localStorage: local,
      navigator: { locks: sharedLocks },
    };

    const barrierEntered = deferred<void>();
    const releaseBarrier = deferred<void>();
    const setBPromise = sharedLocks
      .request(SESSION_LOCK_NAME, { mode: "exclusive" }, async () => {
        barrierEntered.resolve();
        await releaseBarrier.promise;
        // Simulate setSession(B, true) committing just before releasing lock
        local.setItem(SESSION_KEY, JSON.stringify({ token: jwtB, user: userB }));
        useAuthStore.setState({
          token: jwtB,
          user: userB,
          storageKind: "localStorage",
          hydrated: true,
        });
      });

    await barrierEntered.promise;
    const clearPromise = useAuthStore.getState().clearSession();
    releaseBarrier.resolve();
    const [, cleared] = await Promise.all([setBPromise, clearPromise]);

    assert.equal(cleared, true);
    assert.equal(useAuthStore.getState().token, null);
    assert.equal(useAuthStore.getState().user, null);
    assert.equal(readSession(), null);

    useAuthStore.setState({ token: null, user: null, storageKind: null, hydrated: false });
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("updateUser(freshA) on sessionStorage queued behind setSession(B, true) does not overwrite B or resurrect A", async () => {
    const sharedLocks = makeMockLockManager();
    const local = makeFakeStorage();
    const session = makeFakeStorage();
    const jwtA = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    const jwtB = makeJwtWithExp(Math.floor(Date.now() / 1000) + 7200);
    const userA = makeTestUser("u-a", "Akun A");
    const freshUserA: AuthUser = { ...userA, name: "Akun A Fresh" };
    const userB = makeTestUser("u-b", "Akun B");

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session,
      localStorage: local,
      navigator: { locks: sharedLocks },
    };

    await useAuthStore.getState().setSession({ token: jwtA, user: userA }, false);
    const setBPromise = useAuthStore.getState().setSession({ token: jwtB, user: userB }, true);
    const updateAPromise = useAuthStore.getState().updateUser(freshUserA);
    await Promise.all([setBPromise, updateAPromise]);

    assert.equal(useAuthStore.getState().user?.id, "u-b");
    assert.equal(readSession()?.user.id, "u-b");
    assert.equal(session.getItem(SESSION_KEY), null);

    useAuthStore.setState({ token: null, user: null, storageKind: null, hydrated: false });
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("updateUser(freshA) on localStorage without navigator.locks aborts without updating memory when localStorage holds D or was cleared", async () => {
    const jwtA = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    const jwtD = makeJwtWithExp(Math.floor(Date.now() / 1000) + 10800);
    const userA = makeTestUser("u-a", "Akun A");
    const freshUserA: AuthUser = { ...userA, name: "Akun A Fresh" };
    const userD = makeTestUser("u-d", "Akun D");

    const local = makeFakeStorage();
    const session = makeFakeStorage();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session,
      localStorage: local,
    };

    // Case 1: localStorage holds another account D
    local.setItem(SESSION_KEY, JSON.stringify({ token: jwtD, user: userD }));
    useAuthStore.setState({
      token: jwtA,
      user: userA,
      storageKind: "localStorage",
      hydrated: true,
    });
    await useAuthStore.getState().updateUser(freshUserA);
    assert.equal(useAuthStore.getState().user?.name, "Akun A");
    assert.equal(JSON.parse(local.getItem(SESSION_KEY)!).user.id, "u-d");

    // Case 2: localStorage was cleared
    local.map.clear();
    await useAuthStore.getState().updateUser(freshUserA);
    assert.equal(useAuthStore.getState().user?.name, "Akun A");
    assert.equal(local.map.has(SESSION_KEY), false);

    useAuthStore.setState({ token: null, user: null, storageKind: null, hydrated: false });
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("Round 8 Fix 1: delayed profile response A with expectedToken=jwtA after setSession(B, true) returns false and preserves B", async () => {
    const locks = makeMockLockManager();
    const local = makeFakeStorage();
    const session = makeFakeStorage();
    const jwtA = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    const jwtB = makeJwtWithExp(Math.floor(Date.now() / 1000) + 7200);
    const userA = makeTestUser("u-a", "Akun A");
    const freshUserA: AuthUser = { ...userA, name: "Akun A Delayed" };
    const userB = makeTestUser("u-b", "Akun B");

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session,
      localStorage: local,
      navigator: { locks },
    };

    await useAuthStore.getState().setSession({ token: jwtA, user: userA }, true);
    const capturedToken = useAuthStore.getState().token!;
    await useAuthStore.getState().setSession({ token: jwtB, user: userB }, true);

    const applied = await useAuthStore
      .getState()
      .updateUser(freshUserA, { expectedToken: capturedToken });
    assert.equal(applied, false);
    assert.equal(useAuthStore.getState().token, jwtB);
    assert.equal(useAuthStore.getState().user?.id, "u-b");
    assert.equal(readSession()?.token, jwtB);
    assert.equal(readSession()?.user.id, "u-b");

    useAuthStore.setState({ token: null, user: null, storageKind: null, hydrated: false });
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("Round 8 Fix 2: invalidateSession is token-scoped and never erases peer tab B, while explicit clearSession still clears B", async () => {
    const locks = makeMockLockManager();
    const local = makeFakeStorage();
    const session = makeFakeStorage();
    const expiredJwtA = makeJwtWithExp(Math.floor(Date.now() / 1000) - 60);
    const jwtA = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    const jwtB = makeJwtWithExp(Math.floor(Date.now() / 1000) + 7200);
    const userA = makeTestUser("u-a", "Akun A");
    const userB = makeTestUser("u-b", "Akun B");

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session,
      localStorage: local,
      navigator: { locks },
    };

    // 1. Old tab A handles 401 after peer tab committed B to localStorage -> clears Tab A memory, leaves localStorage B untouched
    useAuthStore.setState({
      token: jwtA,
      user: userA,
      storageKind: "localStorage",
      hydrated: true,
    });
    local.setItem(SESSION_KEY, JSON.stringify({ token: jwtB, user: userB }));
    const peerRes = await useAuthStore.getState().invalidateSession(jwtA);
    assert.deepEqual(peerRes, { invalidated: true, storageCleared: true });
    assert.equal(useAuthStore.getState().token, null);
    assert.equal(JSON.parse(local.getItem(SESSION_KEY)!).user.id, "u-b");

    // 2. Same-tab stale 401 for jwtA after switching to B -> no-op
    await useAuthStore.getState().setSession({ token: jwtB, user: userB }, true);
    const staleRes = await useAuthStore.getState().invalidateSession(jwtA);
    assert.deepEqual(staleRes, { invalidated: false, storageCleared: true });
    assert.equal(useAuthStore.getState().token, jwtB);
    assert.equal(readSession()?.user.id, "u-b");

    // 3. Normal 401 for expired A with Web Locks -> clears A from memory & localStorage
    local.setItem(SESSION_KEY, JSON.stringify({ token: expiredJwtA, user: userA }));
    useAuthStore.setState({
      token: expiredJwtA,
      user: userA,
      storageKind: "localStorage",
      hydrated: true,
    });
    const expiredRes = await useAuthStore.getState().invalidateSession(expiredJwtA);
    assert.deepEqual(expiredRes, { invalidated: true, storageCleared: true });
    assert.equal(useAuthStore.getState().token, null);
    assert.equal(local.map.has(SESSION_KEY), false);

    // 4. Normal 401 for A without Web Locks -> clears memory, leaves localStorage untouched, returns storageCleared=false
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session,
      localStorage: local,
    };
    local.setItem(SESSION_KEY, JSON.stringify({ token: jwtA, user: userA }));
    useAuthStore.setState({
      token: jwtA,
      user: userA,
      storageKind: "localStorage",
      hydrated: true,
    });
    const noLockRes = await useAuthStore.getState().invalidateSession(jwtA);
    assert.deepEqual(noLockRes, { invalidated: true, storageCleared: false });
    assert.equal(useAuthStore.getState().token, null);
    assert.equal(JSON.parse(local.getItem(SESSION_KEY)!).user.id, "u-a");

    useAuthStore.setState({ token: null, user: null, storageKind: null, hydrated: false });
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("Round 8 Fix 3: fallback without navigator.locks rejects setSession(B, false) when window.localStorage getter throws SecurityError", async () => {
    const jwtB = makeJwtWithExp(Math.floor(Date.now() / 1000) + 7200);
    const userB = makeTestUser("u-b", "Akun B");
    const session = makeFakeStorage();

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session,
      get localStorage() {
        throw new Error("SecurityError: localStorage getter blocked");
      },
    };
    useAuthStore.setState({ token: null, user: null, storageKind: null, hydrated: false });

    await assert.rejects(
      () => useAuthStore.getState().setSession({ token: jwtB, user: userB }, false),
      /Cross-tab session lock unavailable/,
    );
    assert.equal(session.map.has(SESSION_KEY), false);
    assert.equal(useAuthStore.getState().token, null);

    useAuthStore.setState({ token: null, user: null, storageKind: null, hydrated: false });
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("Round 8 Fix 4: runUnauthorizedSessionCleanup emits persistent-cleanup warning even when effect cancelled=true during await", async () => {
    let cancelled = false;
    let warnings = 0;
    let redirects = 0;

    const ok = await runUnauthorizedSessionCleanup({
      failedToken: "token-a",
      invalidateSession: async () => {
        // Simulate effect cleanup running when token is cleared before lock resolves
        cancelled = true;
        return { invalidated: true, storageCleared: false };
      },
      isCancelled: () => cancelled,
      onPersistentCleanupFailure: () => {
        warnings += 1;
      },
      onInvalidated: () => {
        redirects += 1;
      },
    });

    assert.equal(ok, false);
    assert.equal(warnings, 1);
    assert.equal(redirects, 0);
  });

  it("Round 9 Fix 1: QueryClient + QueryObserver isolates session A 401 from session B and preserves B on cleanup", async () => {
    const locks = makeMockLockManager();
    const local = makeFakeStorage();
    const session = makeFakeStorage();
    const jwtA = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    const jwtB = makeJwtWithExp(Math.floor(Date.now() / 1000) + 7200);
    const userB = makeTestUser("u-b", "Akun B");

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session,
      localStorage: local,
      navigator: { locks },
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const gateA = deferred<void>();
    const errA = new ApiError(401, "UNAUTHORIZED", "Token A expired", undefined, jwtA);

    assert.notEqual(getSessionScopeId(jwtA), getSessionScopeId(jwtB));
    assert.equal(getSessionScopeId(null), "anon");

    const observer = new QueryObserver<string, ApiError>(queryClient, {
      queryKey: buildScopedQueryKey(["admin-stats"], jwtA, 12),
      queryFn: async () => {
        await gateA.promise;
        throw errA;
      },
      retry: false,
    });
    const observedForB: Array<{ status: string; error: ApiError | null }> = [];
    const unsubscribe = observer.subscribe((res) => {
      observedForB.push({ status: res.status, error: res.error });
    });

    // Switch session to B before A's 401 resolves
    await useAuthStore.getState().setSession({ token: jwtB, user: userB }, true);
    observedForB.length = 0;

    observer.setOptions({
      queryKey: buildScopedQueryKey(["admin-stats"], jwtB, 12),
      queryFn: async () => "ok-for-B",
      retry: false,
    });

    gateA.reject(errA);
    await new Promise((r) => setTimeout(r, 15));

    // B's observer never received A's 401
    assert.equal(
      observedForB.some((entry) => entry.error === errA),
      false,
    );
    assert.equal(observer.getCurrentResult().data, "ok-for-B");

    // Even if errA is fed to runUnauthorizedSessionCleanup while B is active, B stays intact
    let redirects = 0;
    const cleaned = await runUnauthorizedSessionCleanup({
      failedToken: extractUnauthorizedToken(errA),
      invalidateSession: useAuthStore.getState().invalidateSession,
      onPersistentCleanupFailure: () => {},
      onInvalidated: () => {
        redirects += 1;
      },
    });
    assert.equal(cleaned, false);
    assert.equal(redirects, 0);
    assert.equal(useAuthStore.getState().token, jwtB);
    assert.equal(readSession()?.user.id, "u-b");

    // ApiError(401) without requestToken returns undefined and skips invalidation
    const errNoToken = new ApiError(401, "UNAUTHORIZED", "No token");
    assert.equal(extractUnauthorizedToken(errNoToken), undefined);
    const skipped = await runUnauthorizedSessionCleanup({
      failedToken: extractUnauthorizedToken(errNoToken),
      invalidateSession: useAuthStore.getState().invalidateSession,
      onPersistentCleanupFailure: () => {},
      onInvalidated: () => {
        redirects += 1;
      },
    });
    assert.equal(skipped, false);
    assert.equal(useAuthStore.getState().token, jwtB);

    unsubscribe();
    queryClient.clear();
    useAuthStore.setState({ token: null, user: null, storageKind: null, hydrated: false });
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("Round 9 Fix 2: MutationObserver binds requestToken in variables at submit time even if options swap to B", async () => {
    const locks = makeMockLockManager();
    const local = makeFakeStorage();
    const session = makeFakeStorage();
    const jwtA = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    const jwtB = makeJwtWithExp(Math.floor(Date.now() / 1000) + 7200);
    const userA = makeTestUser("u-a", "Akun A");
    const profileA: AuthUser = { ...userA, name: "Akun A Profile" };
    const userB = makeTestUser("u-b", "Akun B");

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session,
      localStorage: local,
      navigator: { locks },
    };

    await useAuthStore.getState().setSession({ token: jwtB, user: userB }, true);

    const queryClient = new QueryClient();
    const sentTokens: Array<string | undefined> = [];
    const updateResults: boolean[] = [];

    const observer = new MutationObserver<
      AuthUser,
      ApiError,
      TokenBoundVariables<{ name: string }>
    >(queryClient, {
      mutationFn: async ({ input, requestToken }) => {
        sentTokens.push(requestToken);
        if (input.name === "fail-401") {
          throw new ApiError(401, "UNAUTHORIZED", "Expired A", undefined, requestToken);
        }
        return profileA;
      },
      onSuccess: async (profile, variables) => {
        const applied = await useAuthStore
          .getState()
          .updateUser(profile, { expectedToken: variables.requestToken });
        updateResults.push(applied);
      },
      onError: async (error, variables) => {
        const failedToken = extractUnauthorizedToken(error, variables.requestToken);
        if (failedToken) {
          await useAuthStore.getState().invalidateSession(failedToken);
        }
      },
    });

    // Submit with jwtA, then immediately swap observer options to jwtB before mutation resolves
    const pSuccess = observer.mutate(withBoundRequestToken({ name: "ok" }, jwtA));
    observer.setOptions({
      mutationFn: async ({ requestToken }) => {
        sentTokens.push(requestToken);
        return userB;
      },
      onSuccess: async (profile, variables) => {
        const applied = await useAuthStore
          .getState()
          .updateUser(profile, { expectedToken: variables.requestToken });
        updateResults.push(applied);
      },
    });
    await pSuccess;

    assert.deepEqual(sentTokens, [jwtA]);
    assert.deepEqual(updateResults, [false]);
    assert.equal(useAuthStore.getState().token, jwtB);
    assert.equal(useAuthStore.getState().user?.id, "u-b");
    assert.equal(readSession()?.user.id, "u-b");

    // Error path: 401 with jwtA calls invalidateSession(jwtA) and preserves B
    const errObserver = new MutationObserver<
      AuthUser,
      ApiError,
      TokenBoundVariables<{ name: string }>
    >(queryClient, {
      mutationFn: async ({ requestToken }) => {
        throw new ApiError(401, "UNAUTHORIZED", "Expired A", undefined, requestToken);
      },
      onError: async (error, variables) => {
        const failedToken = extractUnauthorizedToken(error, variables.requestToken);
        if (failedToken) {
          await useAuthStore.getState().invalidateSession(failedToken);
        }
      },
    });
    await assert.rejects(
      () => errObserver.mutate(withBoundRequestToken({ name: "fail-401" }, jwtA)),
      /Expired A/,
    );
    assert.equal(useAuthStore.getState().token, jwtB);
    assert.equal(readSession()?.user.id, "u-b");

    queryClient.clear();
    useAuthStore.setState({ token: null, user: null, storageKind: null, hydrated: false });
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("Round 9 Fix 3: createApi attaches requestToken on thrown ApiError", async () => {
    const jwtA = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    const prevFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          success: false,
          error: { code: "UNAUTHORIZED", message: "Sesi habis" },
        }),
        { status: 401, headers: { "content-type": "application/json" } },
      )) as typeof fetch;

    try {
      const api = createApi("http://api.test");
      await assert.rejects(
        () => api.get("/me", { token: jwtA }),
        (err: unknown) =>
          err instanceof ApiError &&
          err.status === 401 &&
          err.requestToken === jwtA,
      );
      await assert.rejects(
        () => api.get("/me"),
        (err: unknown) =>
          err instanceof ApiError &&
          err.status === 401 &&
          err.requestToken === undefined,
      );
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  it("Round 10: removeScopedSessionQueries removes only failedToken A cache without aborting or deleting active B or public categories", async () => {
    const locks = makeMockLockManager();
    const local = makeFakeStorage();
    const session = makeFakeStorage();
    const jwtA = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    const jwtB = makeJwtWithExp(Math.floor(Date.now() / 1000) + 7200);
    const userB = makeTestUser("u-b", "Akun B");

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session,
      localStorage: local,
      navigator: { locks },
    };

    await useAuthStore.getState().setSession({ token: jwtB, user: userB }, true);

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const usersKeyA = buildScopedQueryKey(["users"], jwtA, { page: 1 });
    const destKeyA = buildScopedQueryKey(["destinations"], jwtA, { page: 1 });
    const usersKeyB = buildScopedQueryKey(["users"], jwtB, { page: 1 });
    const destKeyB = buildScopedQueryKey(["destinations"], jwtB, { page: 1 });
    const publicCategoriesKey = ["categories", "all"] as const;

    client.setQueryData(usersKeyA, ["user-a"]);
    client.setQueryData(destKeyA, ["dest-a"]);
    client.setQueryData(publicCategoriesKey, ["cat-1"]);

    const usersGateB = deferred<void>();
    const destGateB = deferred<void>();
    let usersSignalB: AbortSignal | undefined;
    let destSignalB: AbortSignal | undefined;

    const fetchUsersB = client.fetchQuery({
      queryKey: usersKeyB,
      queryFn: async ({ signal }) => {
        usersSignalB = signal;
        await usersGateB.promise;
        return ["user-b"];
      },
    });
    const fetchDestB = client.fetchQuery({
      queryKey: destKeyB,
      queryFn: async ({ signal }) => {
        destSignalB = signal;
        await destGateB.promise;
        return ["dest-b"];
      },
    });

    // Yield until both B queries have started
    await Promise.resolve();
    await Promise.resolve();
    assert.ok(usersSignalB);
    assert.ok(destSignalB);
    assert.equal(usersSignalB.aborted, false);
    assert.equal(destSignalB.aborted, false);

    // Run A's 401 cleanup while B's queries are actively in-flight
    removeScopedSessionQueries(client, [["users"], ["destinations"]], jwtA);
    await runUnauthorizedSessionCleanup({
      failedToken: jwtA,
      invalidateSession: useAuthStore.getState().invalidateSession,
      onPersistentCleanupFailure: () => {},
      onInvalidated: () => {},
    });

    assert.equal(usersSignalB.aborted, false);
    assert.equal(destSignalB.aborted, false);

    usersGateB.resolve();
    destGateB.resolve();
    assert.deepEqual(await fetchUsersB, ["user-b"]);
    assert.deepEqual(await fetchDestB, ["dest-b"]);

    assert.deepEqual(client.getQueryData(usersKeyB), ["user-b"]);
    assert.deepEqual(client.getQueryData(destKeyB), ["dest-b"]);
    assert.equal(client.getQueryData(usersKeyA), undefined);
    assert.equal(client.getQueryData(destKeyA), undefined);
    assert.deepEqual(client.getQueryData(publicCategoriesKey), ["cat-1"]);

    // undefined failedToken removes nothing
    removeScopedSessionQueries(client, [["users"]], undefined);
    assert.deepEqual(client.getQueryData(usersKeyB), ["user-b"]);

    assert.equal(useAuthStore.getState().token, jwtB);
    assert.equal(readSession()?.user.id, "u-b");

    client.clear();
    useAuthStore.setState({ token: null, user: null, storageKind: null, hydrated: false });
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it("decodes JWTs without Buffer.from(..., 'base64url') across mod-4 lengths, '-', '_', and UTF-8", async () => {
    const locks = makeMockLockManager();
    const local = makeFakeStorage();
    const session = makeFakeStorage();
    const user = makeTestUser("u-utf8", "Bromo 🌋 Café");

    const origBufferFrom = Buffer.from;
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      sessionStorage: session,
      localStorage: local,
      navigator: { locks },
    };

    // Simulate Turbopack's buffer v5 browser polyfill that throws on "base64url"
    (Buffer as unknown as { from: typeof Buffer.from }).from = ((
      value: unknown,
      encoding?: BufferEncoding,
    ) => {
      if ((encoding as string) === "base64url") {
        throw new TypeError("Unknown encoding: base64url");
      }
      return (origBufferFrom as (v: unknown, e?: BufferEncoding) => Buffer).call(
        Buffer,
        value,
        encoding,
      );
    }) as typeof Buffer.from;

    try {
      const futureExp = Math.floor(Date.now() / 1000) + 3600;
      const header = origBufferFrom(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");

      // Craft payloads with mod 4 === 0, 2, 3 including '-', '_' (via 0xFB/0xFF-producing bytes/UTF-8) and multi-byte UTF-8
      const tags = ["a", "ab", "abc", "Gunung Bromo 🌋 café ?>?"];
      const mods = new Set<number>();
      for (const tag of tags) {
        const payloadObj = { sub: "u-utf8", note: tag, bin: "\u00fb\u00ff\u00fe", exp: futureExp };
        const seg = origBufferFrom(JSON.stringify(payloadObj), "utf8").toString("base64url");
        mods.add(seg.length % 4);
        const jwt = `${header}.${seg}.sig`;
        assert.equal(isJwtTokenExpired(jwt), false);
        await useAuthStore.getState().setSession({ token: jwt, user }, true);
        assert.equal(useAuthStore.getState().token, jwt);
        assert.equal(readSession()?.token, jwt);
      }
      // Ensure we exercised all valid Base64URL remainder lengths (0, 2, 3)
      assert.equal(mods.has(0) && mods.has(2) && mods.has(3), true);
    } finally {
      (Buffer as unknown as { from: typeof Buffer.from }).from = origBufferFrom;
      useAuthStore.setState({ token: null, user: null, storageKind: null, hydrated: false });
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });

  it("rejects malformed Base64URL, invalid UTF-8 sequences, and non-object JSON arrays in JWT payload", () => {
    const header = Buffer.from(JSON.stringify({ alg: "HS256" })).toString("base64url");
    // length % 4 === 1 (5 chars)
    assert.equal(isJwtTokenExpired(`${header}.abcde.sig`), true);
    // standard base64 chars '+', '/', '='
    assert.equal(isJwtTokenExpired(`${header}.eyJleHAiOjk5OTk5OTk5OTl9+.sig`), true);
    assert.equal(isJwtTokenExpired(`${header}.eyJleHAiOjk5OTk5OTk5OTl9/.sig`), true);
    assert.equal(isJwtTokenExpired(`${header}.eyJleHAiOjk5OTk5OTk5OTl9=.sig`), true);
    // invalid UTF-8 byte sequence (0xff 0xfe)
    const badUtf8 = Buffer.from([0xff, 0xfe, 0xfd]).toString("base64url");
    assert.equal(isJwtTokenExpired(`${header}.${badUtf8}.sig`), true);
    // valid JSON array [123] instead of plain object
    const arrayPayload = Buffer.from("[123]").toString("base64url");
    assert.equal(isJwtTokenExpired(`${header}.${arrayPayload}.sig`), true);
  });
});
