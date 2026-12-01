"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { useToast } from "~/components/ui/toaster";
import type { ZodError } from "zod";
import { googleLoginAction, loginAction } from "../api/login";
import type { AuthTokenResponse } from "../types";
import { loginSchema, type LoginInput } from "../types/login-schema";
import {
  createLoginSubmissionGuard,
  runGuardedLogin,
} from "../utils/login-flow";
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
  const { login } = useAuth();
  const { toast } = useToast();
  const router = useRouter();
  const guardRef = useRef(createLoginSubmissionGuard());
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
    const role = data.user.role;
    router.push(role === "admin" ? "/admin" : role === "merchant" ? "/merchant" : "/");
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
      persistSession: (data) => login(data, values.remember),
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
      persistSession: (data) => login(data, remember),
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
