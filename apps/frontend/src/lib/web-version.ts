export interface WebVersionInfo {
  version: string;
  buildId: string;
}

export interface WebVersionWatcherOptions {
  currentBuildId: string;
  fetchVersion: (signal: AbortSignal) => Promise<WebVersionInfo | null>;
  onUpdateAvailable: (info: WebVersionInfo) => void;
  onClearUpdate?: () => void;
  minCheckIntervalMs?: number;
  pollIntervalMs?: number;
  requestTimeoutMs?: number;
  now?: () => number;
  isVisible?: () => boolean;
  setIntervalFn?: typeof setInterval;
  clearIntervalFn?: typeof clearInterval;
  setTimeoutFn?: typeof setTimeout;
  clearTimeoutFn?: typeof clearTimeout;
}

export interface WebVersionWatcher {
  check: () => Promise<void>;
  dismiss: (buildId: string) => void;
  start: () => void;
  dispose: () => void;
}

export function parseWebVersionResponse(payload: unknown): WebVersionInfo | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }
  const record = payload as Record<string, unknown>;
  if (typeof record.version !== "string" || typeof record.buildId !== "string") {
    return null;
  }
  const version = record.version.trim();
  const buildId = record.buildId.trim();
  if (!version || !buildId) {
    return null;
  }
  return { version, buildId };
}

export function hasNewerWebBuild(
  currentBuildId: string,
  remoteBuildId: string,
): boolean {
  const current = currentBuildId.trim();
  const remote = remoteBuildId.trim();
  if (!current || !remote) {
    return false;
  }
  return current !== remote;
}

export function createWebVersionWatcher(
  options: WebVersionWatcherOptions,
): WebVersionWatcher {
  const minCheckIntervalMs = options.minCheckIntervalMs ?? 60_000;
  const pollIntervalMs = options.pollIntervalMs ?? 300_000;
  const requestTimeoutMs = options.requestTimeoutMs ?? 10_000;
  const now = options.now ?? Date.now;
  const isVisible = options.isVisible ?? (() => true);
  const setIntervalFn = options.setIntervalFn ?? globalThis.setInterval;
  const clearIntervalFn = options.clearIntervalFn ?? globalThis.clearInterval;
  const setTimeoutFn = options.setTimeoutFn ?? globalThis.setTimeout;
  const clearTimeoutFn = options.clearTimeoutFn ?? globalThis.clearTimeout;

  let disposed = false;
  let inFlight: Promise<void> | null = null;
  let activeController: AbortController | null = null;
  let activeTimeoutId: ReturnType<typeof setTimeout> | null = null;
  let lastCheckedAt: number | null = null;
  let dismissedBuildId: string | null = null;
  let timerId: ReturnType<typeof setInterval> | null = null;

  const clearActiveTimeout = () => {
    if (activeTimeoutId !== null) {
      clearTimeoutFn(activeTimeoutId);
      activeTimeoutId = null;
    }
  };

  const check = (): Promise<void> => {
    if (disposed || !options.currentBuildId.trim()) {
      return Promise.resolve();
    }
    if (inFlight) {
      return inFlight;
    }
    const currentTime = now();
    if (lastCheckedAt !== null && currentTime - lastCheckedAt < minCheckIntervalMs) {
      return Promise.resolve();
    }

    lastCheckedAt = currentTime;
    const controller = new AbortController();
    activeController = controller;
    clearActiveTimeout();
    if (requestTimeoutMs > 0) {
      activeTimeoutId = setTimeoutFn(() => {
        controller.abort();
      }, requestTimeoutMs);
    }

    const task = (async () => {
      try {
        const info = await options.fetchVersion(controller.signal);
        if (disposed || controller.signal.aborted || !info) {
          return;
        }
        if (!hasNewerWebBuild(options.currentBuildId, info.buildId)) {
          dismissedBuildId = null;
          options.onClearUpdate?.();
          return;
        }
        if (dismissedBuildId !== info.buildId) {
          options.onUpdateAvailable(info);
        }
      } catch {
        // Silent failure when offline, aborted, timed out, or endpoint unreachable.
      } finally {
        clearActiveTimeout();
        if (activeController === controller) {
          activeController = null;
        }
        inFlight = null;
      }
    })();

    inFlight = task;
    return task;
  };

  const dismiss = (buildId: string): void => {
    if (disposed) return;
    dismissedBuildId = buildId;
    options.onClearUpdate?.();
  };

  const start = (): void => {
    if (disposed || timerId !== null) return;
    timerId = setIntervalFn(() => {
      if (!disposed && isVisible()) {
        void check();
      }
    }, pollIntervalMs);
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    clearActiveTimeout();
    if (timerId !== null) {
      clearIntervalFn(timerId);
      timerId = null;
    }
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
  };

  return { check, dismiss, start, dispose };
}
