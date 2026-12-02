import type { UserRole } from "../types";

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
  persistSession: (data: T) => unknown;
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
      await opts.persistSession(result.data);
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

export async function runUnauthorizedSessionCleanup(opts: {
  failedToken: string | null | undefined;
  invalidateSession: (
    failedToken: string,
  ) => Promise<{ invalidated: boolean; storageCleared: boolean }>;
  isCancelled?: () => boolean;
  onPersistentCleanupFailure: () => void;
  onInvalidated?: () => void;
}): Promise<boolean> {
  const token = opts.failedToken?.trim() ?? "";
  if (!token) return false;
  const result = await opts.invalidateSession(token);
  if (!result.storageCleared) {
    opts.onPersistentCleanupFailure();
  }
  if (opts.isCancelled?.() || !result.invalidated) {
    return false;
  }
  opts.onInvalidated?.();
  return true;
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

/** Resolves the post-login destination route for a user role. */
export function resolvePostLoginRedirect(role: UserRole): string {
  if (role === "admin") return "/admin";
  if (role === "merchant") return "/merchant";
  return "/destinations";
}

/** Resolves the primary header CTA link and label for an authenticated role. */
export function resolveHeaderPrimaryCta(role: UserRole): {
  href: string;
  label: string;
} {
  if (role === "admin") return { href: "/admin", label: "Dashboard" };
  if (role === "merchant") return { href: "/merchant", label: "Dashboard" };
  return { href: "/destinations", label: "Jelajahi" };
}

/** Extracts up to 2 uppercase initials from a user's display name. */
export function getUserInitials(name: unknown): string {
  if (typeof name !== "string") return "U";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(segment) || segment.length % 4 === 1) {
      return null;
    }
    if (typeof atob !== "function") {
      return null;
    }
    const base64 = segment.replace(/-/g, "+").replace(/_/g, "/");
    const padLen = (4 - (base64.length % 4)) % 4;
    const padded = base64 + "=".repeat(padLen);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const jsonText = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const parsed = JSON.parse(jsonText);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Checks whether a cached token is empty, structurally invalid/missing `exp`
 * for a 3-part JWT, or past its `exp`. Non-3-part opaque tokens return `false`
 * so server validation decides.
 */
export function isJwtTokenExpired(
  token: string,
  nowMs = Date.now(),
): boolean {
  const trimmed = token.trim();
  if (!trimmed) return true;
  const parts = trimmed.split(".");
  if (parts.length !== 3) return false;
  if (parts.some((part) => part.length === 0)) return true;
  const payload = decodeBase64UrlJson(parts[1]);
  if (!payload) return true;
  if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
    return true;
  }
  return payload.exp * 1000 <= nowMs;
}
