import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createWebVersionWatcher,
  hasNewerWebBuild,
  parseWebVersionResponse,
  type WebVersionInfo,
} from "../src/lib/web-version";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("web-version watcher & helpers", () => {
  it("validates version response payloads and rejects malformed inputs", () => {
    assert.deepEqual(
      parseWebVersionResponse({ version: " 0.1.0 ", buildId: " abc123 " }),
      { version: "0.1.0", buildId: "abc123" },
    );

    for (const bad of [
      null,
      undefined,
      "string",
      [],
      {},
      { version: "", buildId: "abc" },
      { version: "0.1.0", buildId: "   " },
      { version: 1, buildId: "abc" },
      { version: "0.1.0", buildId: 123 },
    ]) {
      assert.equal(parseWebVersionResponse(bad), null);
    }
  });

  it("detects newer web builds only when non-empty and different", () => {
    assert.equal(hasNewerWebBuild("build-1", "build-2"), true);
    assert.equal(hasNewerWebBuild("build-1", "build-1"), false);
    assert.equal(hasNewerWebBuild("", "build-2"), false);
    assert.equal(hasNewerWebBuild("build-1", "  "), false);
  });

  it("dedupes concurrent checks and respects cooldown", async () => {
    let nowMs = 1_000;
    let fetchCount = 0;
    const pending = deferred<WebVersionInfo | null>();
    const updates: WebVersionInfo[] = [];

    const watcher = createWebVersionWatcher({
      currentBuildId: "build-a",
      minCheckIntervalMs: 60_000,
      now: () => nowMs,
      fetchVersion: async () => {
        fetchCount++;
        return pending.promise;
      },
      onUpdateAvailable: (info) => updates.push(info),
    });

    const p1 = watcher.check();
    const p2 = watcher.check();
    assert.equal(fetchCount, 1);

    pending.resolve({ version: "0.1.0", buildId: "build-b" });
    await Promise.all([p1, p2]);
    assert.equal(updates.length, 1);

    // Within cooldown: skipped
    nowMs += 30_000;
    await watcher.check();
    assert.equal(fetchCount, 1);

    // After cooldown: runs again
    nowMs += 31_000;
    await watcher.check();
    assert.equal(fetchCount, 2);
  });

  it("suppresses dismissed buildId but re-triggers for a newer buildId", async () => {
    let nowMs = 0;
    let remoteBuild = "build-b";
    const updates: string[] = [];
    let cleared = 0;

    const watcher = createWebVersionWatcher({
      currentBuildId: "build-a",
      minCheckIntervalMs: 1_000,
      now: () => nowMs,
      fetchVersion: async () => ({ version: "0.1.0", buildId: remoteBuild }),
      onUpdateAvailable: (info) => updates.push(info.buildId),
      onClearUpdate: () => {
        cleared++;
      },
    });

    await watcher.check();
    assert.deepEqual(updates, ["build-b"]);

    watcher.dismiss("build-b");
    assert.equal(cleared, 1);

    nowMs += 5_000;
    await watcher.check();
    assert.deepEqual(updates, ["build-b"]);

    remoteBuild = "build-c";
    nowMs += 5_000;
    await watcher.check();
    assert.deepEqual(updates, ["build-b", "build-c"]);
  });

  it("silently ignores network errors and suppresses callbacks after dispose", async () => {
    let nowMs = 0;
    const updates: string[] = [];
    const pending = deferred<WebVersionInfo | null>();
    let call = 0;

    const watcher = createWebVersionWatcher({
      currentBuildId: "build-a",
      minCheckIntervalMs: 1_000,
      now: () => nowMs,
      fetchVersion: async () => {
        call++;
        if (call === 1) {
          throw new Error("network offline");
        }
        return pending.promise;
      },
      onUpdateAvailable: (info) => updates.push(info.buildId),
    });

    await watcher.check();
    assert.deepEqual(updates, []);

    nowMs += 5_000;
    const inflight = watcher.check();
    watcher.dispose();
    pending.resolve({ version: "0.1.0", buildId: "build-b" });
    await inflight;

    assert.deepEqual(updates, []);
  });

  it("aborts hanging fetch on timeout and recovers for subsequent checks", async () => {
    let nowMs = 0;
    let call = 0;
    let abortedCount = 0;
    const updates: string[] = [];

    const watcher = createWebVersionWatcher({
      currentBuildId: "build-a",
      minCheckIntervalMs: 1_000,
      requestTimeoutMs: 25,
      now: () => nowMs,
      fetchVersion: (signal) => {
        call++;
        if (call === 1) {
          return new Promise<WebVersionInfo | null>((_resolve, reject) => {
            signal.addEventListener("abort", () => {
              abortedCount++;
              reject(new Error("aborted"));
            });
          });
        }
        return Promise.resolve({ version: "0.1.0", buildId: "build-b" });
      },
      onUpdateAvailable: (info) => updates.push(info.buildId),
    });

    await watcher.check();
    assert.equal(abortedCount, 1);
    assert.deepEqual(updates, []);

    nowMs += 5_000;
    await watcher.check();
    assert.deepEqual(updates, ["build-b"]);
  });

  it("clears timeout timer and aborts in-flight fetch on dispose", async () => {
    let clearedTimers = 0;
    let scheduledTimers = 0;
    let aborted = false;

    const watcher = createWebVersionWatcher({
      currentBuildId: "build-a",
      requestTimeoutMs: 60_000,
      setTimeoutFn: ((fn: () => void, ms?: number) => {
        scheduledTimers++;
        return setTimeout(fn, ms);
      }) as typeof setTimeout,
      clearTimeoutFn: ((id: ReturnType<typeof setTimeout>) => {
        clearedTimers++;
        clearTimeout(id);
      }) as typeof clearTimeout,
      fetchVersion: (signal) =>
        new Promise<WebVersionInfo | null>((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            aborted = true;
            reject(new Error("aborted"));
          });
        }),
      onUpdateAvailable: () => {},
    });

    const inflight = watcher.check();
    assert.equal(scheduledTimers, 1);
    watcher.dispose();
    await inflight;

    assert.equal(aborted, true);
    assert.ok(clearedTimers >= 1);
  });

  it("clears stale banner and dismissed state on server rollback", async () => {
    let nowMs = 0;
    let remoteBuild = "build-b";
    const updates: string[] = [];
    let cleared = 0;

    const watcher = createWebVersionWatcher({
      currentBuildId: "build-a",
      minCheckIntervalMs: 1_000,
      now: () => nowMs,
      fetchVersion: async () => ({ version: "0.1.0", buildId: remoteBuild }),
      onUpdateAvailable: (info) => updates.push(info.buildId),
      onClearUpdate: () => {
        cleared++;
      },
    });

    await watcher.check();
    assert.deepEqual(updates, ["build-b"]);

    // Rollback to currentBuildId clears banner
    remoteBuild = "build-a";
    nowMs += 5_000;
    await watcher.check();
    assert.equal(cleared, 1);

    // If build-b is deployed again later, it can re-trigger
    remoteBuild = "build-b";
    nowMs += 5_000;
    await watcher.check();
    assert.deepEqual(updates, ["build-b", "build-b"]);
  });
});
