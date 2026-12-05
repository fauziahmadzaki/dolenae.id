"use client";

import { RefreshCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  createWebVersionWatcher,
  parseWebVersionResponse,
  type WebVersionInfo,
  type WebVersionWatcher,
} from "~/lib/web-version";

const CURRENT_BUILD_ID = process.env.NEXT_PUBLIC_APP_BUILD_ID ?? "";

export function AppUpdateNotifier() {
  const [availableUpdate, setAvailableUpdate] = useState<WebVersionInfo | null>(
    null,
  );
  const [reloading, setReloading] = useState(false);
  const watcherRef = useRef<WebVersionWatcher | null>(null);

  useEffect(() => {
    if (!CURRENT_BUILD_ID.trim()) {
      return;
    }

    const watcher = createWebVersionWatcher({
      currentBuildId: CURRENT_BUILD_ID,
      fetchVersion: async (signal) => {
        const response = await fetch("/api/version", {
          cache: "no-store",
          signal,
        });
        if (!response.ok) {
          return null;
        }
        const payload: unknown = await response.json();
        return parseWebVersionResponse(payload);
      },
      onUpdateAvailable: (info) => {
        setAvailableUpdate(info);
      },
      onClearUpdate: () => {
        setAvailableUpdate(null);
      },
      isVisible: () => document.visibilityState === "visible",
    });

    watcherRef.current = watcher;
    watcher.start();
    void watcher.check();

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void watcher.check();
      }
    };
    const handleFocus = () => {
      void watcher.check();
    };
    const handleOnline = () => {
      void watcher.check();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleFocus);
    window.addEventListener("online", handleOnline);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("online", handleOnline);
      watcher.dispose();
      if (watcherRef.current === watcher) {
        watcherRef.current = null;
      }
    };
  }, []);

  const handleReload = () => {
    if (reloading) return;
    setReloading(true);
    window.location.reload();
  };

  const handleDismiss = () => {
    if (!availableUpdate) return;
    watcherRef.current?.dismiss(availableUpdate.buildId);
  };

  return (
    <>
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {availableUpdate
          ? "Versi baru tersedia. Pembaruan Dolenae.id sudah siap. Muat ulang halaman untuk memakai versi terbaru."
          : ""}
      </div>
      {availableUpdate ? (
        <aside
          aria-label="Pembaruan aplikasi"
          className="fixed right-4 bottom-4 z-50 w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-hairline bg-surface p-4 shadow-lg"
        >
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-canvas-subtle text-primary">
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-ink">
                  Versi baru tersedia
                </h2>
                <button
                  type="button"
                  onClick={handleDismiss}
                  aria-label="Tutup notifikasi pembaruan"
                  className="rounded-md p-1 text-body transition-colors hover:bg-canvas-subtle hover:text-ink"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-body">
                Pembaruan Dolenae.id sudah siap. Muat ulang halaman untuk
                memakai versi terbaru.
              </p>
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleReload}
                  disabled={reloading}
                  className="inline-flex h-8 items-center justify-center rounded-lg bg-primary px-3 text-xs font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:opacity-60"
                >
                  {reloading ? "Memuat ulang..." : "Muat ulang"}
                </button>
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="inline-flex h-8 items-center justify-center rounded-lg border border-hairline bg-surface px-3 text-xs font-medium text-ink transition-colors hover:bg-canvas-subtle"
                >
                  Nanti
                </button>
              </div>
            </div>
          </div>
        </aside>
      ) : null}
    </>
  );
}
