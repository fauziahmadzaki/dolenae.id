export interface LoginSubmissionGuard {
  tryAcquire: () => boolean;
  markCompleted: () => void;
  release: () => void;
  dispose: () => void;
  isLocked: () => boolean;
  isCompleted: () => boolean;
  isDisposed: () => boolean;
}

/**
 * Synchronous mutex for login submission paths (email/password & Google).
 * Once `markCompleted()` or `dispose()` is called, subsequent attempts are
 * blocked for this guard lifecycle so late responses cannot overwrite session.
 */
export function createLoginSubmissionGuard(): LoginSubmissionGuard {
  let inFlight = false;
  let completed = false;
  let disposed = false;

  return {
    tryAcquire: () => {
      if (inFlight || completed || disposed) return false;
      inFlight = true;
      return true;
    },
    markCompleted: () => {
      if (disposed) return;
      completed = true;
      inFlight = false;
    },
    release: () => {
      if (!completed) {
        inFlight = false;
      }
    },
    dispose: () => {
      disposed = true;
      inFlight = false;
    },
    isLocked: () => inFlight || completed || disposed,
    isCompleted: () => completed,
    isDisposed: () => disposed,
  };
}

export function canHandleGisCallback({
  mounted,
  disabled,
}: {
  mounted: boolean;
  disabled: boolean;
}): boolean {
  return mounted && !disabled;
}

export type GuardedActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; message: string; fieldErrors?: Record<string, string>; silentToast?: boolean };

export async function runGuardedLogin<T>(opts: {
  guard: LoginSubmissionGuard;
  setSubmitting?: (active: boolean) => void;
  action: () => Promise<GuardedActionResult<T>>;
  persistSession: (data: T) => void;
  onCommitted?: (data: T) => void;
  onFailure: (
    message: string,
    fieldErrors?: Record<string, string>,
    silentToast?: boolean,
  ) => void;
  transportErrorMessage?: string;
  sessionErrorMessage?: string;
}): Promise<boolean> {
  if (!opts.guard.tryAcquire()) return false;

  opts.setSubmitting?.(true);
  let succeeded = false;

  try {
    let result: GuardedActionResult<T>;
    try {
      result = await opts.action();
    } catch {
      if (opts.guard.isDisposed()) return false;
      opts.onFailure(
        opts.transportErrorMessage ?? "Gagal terhubung ke server. Silakan coba lagi.",
      );
      return false;
    }

    if (opts.guard.isDisposed()) return false;

    if (!result.ok) {
      opts.onFailure(result.message, result.fieldErrors, result.silentToast);
      return false;
    }

    if (opts.guard.isCompleted()) return false;

    try {
      opts.persistSession(result.data);
    } catch {
      if (opts.guard.isDisposed()) return false;
      opts.onFailure(
        opts.sessionErrorMessage ??
          "Gagal menyimpan sesi masuk di browser. Periksa ruang penyimpanan browser lalu coba lagi.",
      );
      return false;
    }

    if (opts.guard.isDisposed()) return false;

    opts.guard.markCompleted();
    succeeded = true;

    try {
      opts.onCommitted?.(result.data);
    } catch {
      // Defensive: session is already persisted and guard is marked completed.
    }

    return true;
  } finally {
    if (!succeeded && !opts.guard.isDisposed()) {
      opts.guard.release();
      opts.setSubmitting?.(false);
    }
  }
}

export type GisLoadStatus = "idle" | "ready" | "failed";

/** Computes GIS readiness on mount without losing a prior session load failure. */
export function resolveGisStatusOnMount(
  previousStatus: GisLoadStatus,
  hasGsiNamespace: boolean,
): GisLoadStatus {
  if (hasGsiNamespace) return "ready";
  return previousStatus === "failed" ? "failed" : "idle";
}

/** Computes GIS readiness after Next `<Script>` `onLoad` fires. */
export function resolveGisStatusOnLoad(hasGsiNamespace: boolean): GisLoadStatus {
  return hasGsiNamespace ? "ready" : "failed";
}

/** Computes GIS readiness after Next `<Script>` `onError` fires. */
export function resolveGisStatusOnError(): GisLoadStatus {
  return "failed";
}
