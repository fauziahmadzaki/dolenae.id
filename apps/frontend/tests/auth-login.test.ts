import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseGoogleIdToken } from "../src/features/auth/types/login-schema";
import {
  canHandleGisCallback,
  createLoginSubmissionGuard,
  resolveGisStatusOnError,
  resolveGisStatusOnLoad,
  resolveGisStatusOnMount,
  runGuardedLogin,
  type GuardedActionResult,
} from "../src/features/auth/utils/login-flow";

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
