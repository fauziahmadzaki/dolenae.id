"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Eye, EyeOff, Loader2 } from "lucide-react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { cn } from "~/lib/cn";
import { BrandMark } from "~/components/brand-mark";
import { useLoginForm } from "../hooks/use-login-form";
import { GoogleSignInButton } from "./google-sign-in-button";
import { LoginTabs } from "./login-tabs";

const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim() ?? "";

/** Login form (left column of the "Masuk" frame in Figma). */
export function LoginForm() {
  const {
    form,
    onSubmit,
    onGoogleCredential,
    onGoogleError,
    isSubmitting,
  } = useLoginForm();
  const [showPassword, setShowPassword] = useState(false);

  const remember = form.watch("remember");
  const emailError = form.formState.errors.email?.message;
  const passwordError = form.formState.errors.password?.message;

  return (
    <section
      aria-label="Form masuk"
      className="flex w-full flex-col justify-center px-6 py-10 sm:px-10 lg:items-end lg:px-[min(7vw,100px)] lg:py-20"
    >
      <div className="w-full max-w-[520px]">
        <div className="space-y-5">
          <div className="flex items-center gap-2.5">
            <BrandMark />
            <span className="text-lg font-bold text-ink">Dolenae.id</span>
          </div>

          <div className="space-y-2">
            <h1 className="font-display text-[32px] leading-10 font-extrabold text-ink">
              Masuk ke akunmu
            </h1>
            <p className="text-[15px] text-body">
              Lanjutkan menyiapkan perjalanan yang sudah kamu mulai.
            </p>
          </div>

          <LoginTabs active="login" />

          <form className="space-y-5" onSubmit={onSubmit} noValidate>
            <div className="space-y-2">
              <label
                htmlFor="email"
                className="block text-xs font-medium text-body"
              >
                Email
              </label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="nama@email.com"
                aria-invalid={emailError ? true : undefined}
                disabled={isSubmitting}
                {...form.register("email")}
              />
              {emailError && (
                <p role="alert" className="text-xs text-danger">
                  {emailError}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <label
                htmlFor="password"
                className="block text-xs font-medium text-body"
              >
                Kata sandi
              </label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Kata sandi Anda"
                  aria-invalid={passwordError ? true : undefined}
                  disabled={isSubmitting}
                  className="pr-11"
                  {...form.register("password")}
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                  className="absolute inset-y-0 right-3 flex items-center text-body transition-colors hover:text-ink"
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? (
                    <EyeOff className="h-[18px] w-[18px]" />
                  ) : (
                    <Eye className="h-[18px] w-[18px]" />
                  )}
                </button>
              </div>
              {passwordError && (
                <p role="alert" className="text-xs text-danger">
                  {passwordError}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between">
              <label className="flex cursor-pointer items-center gap-2 text-sm text-body">
                <input
                  type="checkbox"
                  className="peer sr-only"
                  checked={remember}
                  onChange={(e) => form.setValue("remember", e.target.checked)}
                />
                <span
                  aria-hidden
                  className={cn(
                    "inline-flex h-[18px] w-[18px] items-center justify-center rounded",
                    remember ? "bg-primary" : "border border-hairline bg-surface",
                  )}
                >
                  {remember && (
                    <Check className="h-3 w-3 text-on-primary" strokeWidth={3} />
                  )}
                </span>
                Ingat saya
              </label>

              <Link
                href="/auth/forgot-password"
                className="text-sm font-semibold text-primary hover:text-primary-hover"
              >
                Lupa kata sandi?
              </Link>
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="w-full"
              disabled={isSubmitting}
            >
              {isSubmitting && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              )}
              Masuk
            </Button>
          </form>

          {GOOGLE_CLIENT_ID && (
            <div className="space-y-4">
              <div className="relative flex items-center justify-center">
                <div className="w-full border-t border-hairline" />
                <span className="bg-canvas px-3 text-xs text-body">atau</span>
                <div className="w-full border-t border-hairline" />
              </div>
              <GoogleSignInButton
                clientId={GOOGLE_CLIENT_ID}
                onCredential={onGoogleCredential}
                onError={onGoogleError}
                disabled={isSubmitting}
              />
            </div>
          )}

          <p className="text-center text-sm text-body">
            Belum punya akun?{" "}
            <Link
              href="/auth/register"
              className="font-semibold text-primary hover:text-primary-hover"
            >
              Daftar sebagai merchant
            </Link>
          </p>
        </div>
      </div>
    </section>
  );
}
