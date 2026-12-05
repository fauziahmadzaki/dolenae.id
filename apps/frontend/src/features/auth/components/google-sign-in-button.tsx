"use client";

import Script from "next/script";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "~/lib/cn";
import {
  canHandleGisCallback,
  resolveGisStatusOnError,
  resolveGisStatusOnLoad,
  resolveGisStatusOnMount,
  type GisLoadStatus,
} from "../utils/login-flow";

interface GoogleCredentialResponse {
  credential?: string;
}

interface GoogleAccountsId {
  initialize: (config: {
    client_id: string;
    callback: (response: GoogleCredentialResponse) => void;
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: {
      theme?: "outline" | "filled_blue" | "filled_black";
      size?: "large" | "medium" | "small";
      text?: "signin_with" | "signup_with" | "continue_with" | "signin";
      shape?: "rectangular" | "pill" | "circle" | "square";
      width?: number;
      locale?: string;
    },
  ) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsId;
      };
    };
  }
}

interface GoogleSignInButtonProps {
  clientId: string;
  onCredential: (idToken: string) => void | Promise<void>;
  onError?: (message: string) => void;
  disabled?: boolean;
}

let sessionGisStatus: GisLoadStatus = "idle";

/**
 * Renders the official Google Identity Services button when `clientId` is
 * configured. Returns `null` when unconfigured so the login form stays clean.
 */
export function GoogleSignInButton({
  clientId,
  onCredential,
  onError,
  disabled = false,
}: GoogleSignInButtonProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const onCredentialRef = useRef(onCredential);
  const onErrorRef = useRef(onError);
  const disabledRef = useRef(disabled);
  const mountedRef = useRef(false);
  const [status, setStatus] = useState<GisLoadStatus>("idle");

  onCredentialRef.current = onCredential;
  onErrorRef.current = onError;
  disabledRef.current = disabled;

  const renderGsiButton = useCallback(() => {
    if (!mountedRef.current) return false;
    const gsi = window.google?.accounts?.id;
    const container = containerRef.current;
    if (!gsi || !container || !clientId) return false;

    try {
      gsi.initialize({
        client_id: clientId,
        auto_select: false,
        cancel_on_tap_outside: true,
        callback: (response) => {
          if (
            !canHandleGisCallback({
              mounted: mountedRef.current,
              disabled: disabledRef.current,
            })
          ) {
            return;
          }
          const token = response.credential?.trim();
          if (!token) {
            onErrorRef.current?.("Token Google tidak diterima. Silakan coba lagi.");
            return;
          }
          Promise.resolve()
            .then(() => onCredentialRef.current(token))
            .catch(() => {
              if (!mountedRef.current) return;
              onErrorRef.current?.("Gagal masuk dengan Google. Silakan coba lagi.");
            });
        },
      });

      const width = Math.min(Math.max(container.clientWidth || 360, 240), 400);
      container.innerHTML = "";
      gsi.renderButton(container, {
        theme: "outline",
        size: "large",
        text: "continue_with",
        shape: "pill",
        width,
        locale: "id",
      });
      sessionGisStatus = "ready";
      if (mountedRef.current) setStatus("ready");
      return true;
    } catch {
      sessionGisStatus = "failed";
      if (mountedRef.current) {
        setStatus("failed");
        onErrorRef.current?.("Layanan masuk Google tidak dapat dimuat saat ini.");
      }
      return false;
    }
  }, [clientId]);

  useEffect(() => {
    mountedRef.current = true;
    if (clientId) {
      const hasGsi = Boolean(window.google?.accounts?.id);
      const next = resolveGisStatusOnMount(sessionGisStatus, hasGsi);
      sessionGisStatus = next;
      setStatus(next);
      if (hasGsi) {
        renderGsiButton();
      }
    }
    return () => {
      mountedRef.current = false;
    };
  }, [clientId, renderGsiButton]);

  if (!clientId) return null;

  return (
    <div className="space-y-2">
      <Script
        src="https://accounts.google.com/gsi/client"
        strategy="afterInteractive"
        onLoad={() => {
          const hasGsi = Boolean(window.google?.accounts?.id);
          const next = resolveGisStatusOnLoad(hasGsi);
          sessionGisStatus = next;
          if (!mountedRef.current) return;
          setStatus(next);
          if (next === "ready") {
            renderGsiButton();
          }
        }}
        onError={() => {
          const next = resolveGisStatusOnError();
          sessionGisStatus = next;
          if (!mountedRef.current) return;
          setStatus(next);
          onErrorRef.current?.("Layanan masuk Google tidak dapat dimuat saat ini.");
        }}
      />
      <div
        ref={containerRef}
        aria-busy={disabled || undefined}
        className={cn(
          "flex min-h-[44px] w-full items-center justify-center",
          disabled && "pointer-events-none opacity-60",
        )}
      />
      {status === "failed" && (
        <p role="alert" className="text-center text-xs text-danger">
          Masuk dengan Google sedang tidak tersedia. Gunakan email dan kata sandi.
        </p>
      )}
    </div>
  );
}
