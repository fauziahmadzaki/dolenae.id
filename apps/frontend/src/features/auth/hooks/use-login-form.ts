"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { useToast } from "~/components/ui/toaster";
import { ApiError } from "~/lib/api/types";
import type { ZodError } from "zod";
import { googleLoginAction, loginAction } from "../api/login";
import { getMe } from "../api/profile";
import type { AuthTokenResponse } from "../types";
import { loginSchema, type LoginInput } from "../types/login-schema";
import {
  createLoginSubmissionGuard,
  resolvePostLoginRedirect,
  runGuardedLogin,
  runUnauthorizedSessionCleanup,
} from "../utils/login-flow";
import { PERSISTENT_LOGOUT_WARNING, useAuthStore } from "./auth-store";
import { useAuth } from "./use-auth";

function zodFieldErrors(error: ZodError): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const name = String(issue.path[0] ?? "root");
    if (!fieldErrors[name]) fieldErrors[name] = issue.message;
  }
  return fieldErrors;
}

/**
 * Login form controller — validation (zod), shared submission mutex, server
 * actions, and session wiring live here so the components stay presentational.
 */
export function useLoginForm() {
  const {
    hydrated,
    isAuthenticated,
    token,
    login,
    updateUser,
    invalidateSession,
  } = useAuth();
  const { toast } = useToast();
  const router = useRouter();
  const guardRef = useRef(createLoginSubmissionGuard());
  const checkedTokenRef = useRef<string | null>(null);
  const redirectedRef = useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (guardRef.current.isDisposed()) {
      guardRef.current = createLoginSubmissionGuard();
    }
    const activeGuard = guardRef.current;
    return () => {
      activeGuard.dispose();
    };
  }, []);

  useEffect(() => {
    if (
      !hydrated ||
      !isAuthenticated ||
      !token ||
      redirectedRef.current ||
      checkedTokenRef.current === token ||
      guardRef.current.isLocked()
    ) {
      return;
    }
    let cancelled = false;
    checkedTokenRef.current = token;
    void (async () => {
      try {
        const freshUser = await getMe(token);
        if (
          cancelled ||
          redirectedRef.current ||
          guardRef.current.isLocked() ||
          useAuthStore.getState().token !== token
        ) {
          return;
        }
        let applied = false;
        try {
          applied = await updateUser(freshUser, { expectedToken: token });
        } catch {
          applied = false;
        }
        if (
          !applied ||
          cancelled ||
          redirectedRef.current ||
          guardRef.current.isLocked() ||
          useAuthStore.getState().token !== token
        ) {
          return;
        }
        redirectedRef.current = true;
        router.replace(resolvePostLoginRedirect(freshUser.role));
      } catch (error) {
        if (
          cancelled ||
          guardRef.current.isLocked() ||
          useAuthStore.getState().token !== token
        ) {
          return;
        }
        if (
          error instanceof ApiError &&
          (error.status === 401 || error.status === 403)
        ) {
          await runUnauthorizedSessionCleanup({
            failedToken: token,
            invalidateSession,
            isCancelled: () => cancelled,
            onPersistentCleanupFailure: () => {
              toast({
                title: PERSISTENT_LOGOUT_WARNING,
                variant: "danger",
              });
            },
          });
        }
      }
    })();
    return () => {
      cancelled = true;
      if (checkedTokenRef.current === token && !redirectedRef.current) {
        checkedTokenRef.current = null;
      }
    };
  }, [hydrated, isAuthenticated, token, updateUser, invalidateSession, router, toast]);

  const form = useForm<LoginInput>({
    defaultValues: { email: "", password: "", remember: true },
  });

  const applyFieldErrors = (fieldErrors?: Record<string, string>) => {
    if (!fieldErrors) return;
    for (const [name, message] of Object.entries(fieldErrors)) {
      form.setError(name as keyof LoginInput, { type: "server", message });
    }
  };

  const notifyAndRedirect = (data: AuthTokenResponse) => {
    toast({
      title: "Berhasil masuk",
      description: `Selamat datang, ${data.user.name}!`,
      variant: "success",
    });
    router.replace(resolvePostLoginRedirect(data.user.role));
  };

  const onSubmit = form.handleSubmit(async (values) => {
    await runGuardedLogin({
      guard: guardRef.current,
      setSubmitting: setIsSubmitting,
      action: async () => {
        const parsed = loginSchema.safeParse(values);
        if (!parsed.success) {
          return {
            ok: false,
            message: "Periksa kembali isian Anda.",
            fieldErrors: zodFieldErrors(parsed.error),
            silentToast: true,
          };
        }
        return loginAction(parsed.data);
      },
      persistSession: (data) =>
        login(data, values.remember, {
          shouldCommit: () => !guardRef.current.isDisposed(),
        }),
      onCommitted: notifyAndRedirect,
      onFailure: (message, fieldErrors, silentToast) => {
        applyFieldErrors(fieldErrors);
        if (!silentToast) {
          toast({
            title: "Gagal masuk",
            description: message,
            variant: "danger",
          });
        }
      },
    });
  });

  const onGoogleCredential = async (idToken: string) => {
    const remember = form.getValues("remember");
    await runGuardedLogin({
      guard: guardRef.current,
      setSubmitting: setIsSubmitting,
      action: () => googleLoginAction(idToken),
      persistSession: (data) =>
        login(data, remember, {
          shouldCommit: () => !guardRef.current.isDisposed(),
        }),
      onCommitted: notifyAndRedirect,
      onFailure: (message) => {
        toast({
          title: "Gagal masuk dengan Google",
          description: message,
          variant: "danger",
        });
      },
    });
  };

  const onGoogleError = (message: string) => {
    toast({
      title: "Gagal masuk dengan Google",
      description: message,
      variant: "danger",
    });
  };

  return {
    form,
    onSubmit,
    onGoogleCredential,
    onGoogleError,
    isSubmitting: isSubmitting || form.formState.isSubmitting,
  };
}
