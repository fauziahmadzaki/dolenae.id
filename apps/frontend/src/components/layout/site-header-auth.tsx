"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useToast } from "~/components/ui/toaster";
import { PERSISTENT_LOGOUT_WARNING } from "~/features/auth/hooks/auth-store";
import { useAuth } from "~/features/auth/hooks/use-auth";
import {
  getUserInitials,
  resolveHeaderPrimaryCta,
} from "~/features/auth/utils/login-flow";

interface SiteHeaderAuthProps {
  variant: "desktop" | "mobile";
}

export function SiteHeaderAuth({ variant }: SiteHeaderAuthProps) {
  const { hydrated, isAuthenticated, user, logout } = useAuth();
  const { toast } = useToast();
  const router = useRouter();

  const closeMobileMenu = (
    event?: React.MouseEvent<HTMLElement>,
    restoreFocus = false,
  ) => {
    const details = event?.currentTarget.closest("details");
    if (details) {
      details.open = false;
      if (restoreFocus) {
        (details.querySelector("summary") as HTMLElement | null)?.focus();
      }
    }
  };

  const handleLogout = async (event?: React.MouseEvent<HTMLButtonElement>) => {
    closeMobileMenu(event, true);
    const cleared = await logout();
    if (cleared) {
      toast({
        title: "Berhasil keluar",
        variant: "success",
      });
    } else {
      toast({
        title: PERSISTENT_LOGOUT_WARNING,
        variant: "danger",
      });
    }
    router.push("/");
  };

  if (!hydrated || !isAuthenticated || !user) {
    if (variant === "mobile") {
      return (
        <div className="mt-1 flex flex-col gap-2 border-t border-hairline pt-3 sm:hidden">
          <Link
            href="/auth/login"
            prefetch={false}
            onClick={(event) => closeMobileMenu(event)}
            className="text-sm font-semibold text-primary hover:underline"
          >
            Masuk
          </Link>
          <Link
            href="/auth/register"
            prefetch={false}
            onClick={(event) => closeMobileMenu(event)}
            className="inline-flex h-9 items-center justify-center rounded-full bg-primary px-4 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-hover"
          >
            Daftar
          </Link>
        </div>
      );
    }

    return (
      <>
        <Link
          href="/auth/login"
          prefetch={false}
          className="hidden h-10 items-center px-4 text-sm font-semibold text-primary hover:underline sm:inline-flex"
        >
          Masuk
        </Link>
        <Link
          href="/auth/register"
          prefetch={false}
          className="inline-flex h-10 items-center rounded-full bg-primary px-5 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-hover"
        >
          Daftar
        </Link>
      </>
    );
  }

  const initials = getUserInitials(user.name);
  const primaryCta = resolveHeaderPrimaryCta(user.role);

  // Admins get a single Dashboard action in the header: no profile pill, no logout.
  if (user.role === "admin") {
    if (variant === "mobile") {
      return (
        <div className="mt-1 flex flex-col gap-3 border-t border-hairline pt-3">
          <Link
            href={primaryCta.href}
            onClick={(event) => closeMobileMenu(event)}
            className="inline-flex h-9 items-center justify-center rounded-full bg-primary px-4 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-hover"
          >
            {primaryCta.label}
          </Link>
        </div>
      );
    }

    return (
      <div className="hidden items-center gap-2 sm:flex">
        <Link
          href={primaryCta.href}
          className="inline-flex h-10 items-center rounded-full bg-primary px-4 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-hover"
        >
          {primaryCta.label}
        </Link>
      </div>
    );
  }

  if (variant === "mobile") {
    return (
      <div className="mt-1 flex flex-col gap-3 border-t border-hairline pt-3">
        <div className="flex items-center gap-2 rounded-full border border-hairline bg-canvas-subtle px-2.5 py-1.5 text-ink">
          <span
            aria-hidden="true"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-on-primary"
          >
            {initials}
          </span>
          <span className="truncate text-xs font-semibold text-ink">
            {user.name}
          </span>
        </div>
        <Link
          href={primaryCta.href}
          onClick={(event) => closeMobileMenu(event)}
          className="inline-flex h-9 items-center justify-center rounded-full bg-primary px-4 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-hover"
        >
          {primaryCta.label}
        </Link>
        <button
          type="button"
          onClick={handleLogout}
          className="inline-flex h-9 items-center justify-center rounded-full border border-hairline px-4 text-sm font-semibold text-ink transition-colors hover:bg-canvas-subtle"
        >
          Keluar
        </button>
      </div>
    );
  }

  return (
    <div className="hidden items-center gap-2 sm:flex">
      <div className="flex max-w-[180px] items-center gap-2 rounded-full border border-hairline bg-canvas-subtle py-1 pl-1.5 pr-3 text-ink">
        <span
          aria-hidden="true"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-on-primary"
        >
          {initials}
        </span>
        <span className="truncate text-sm font-medium text-ink">
          {user.name}
        </span>
      </div>
      <Link
        href={primaryCta.href}
        className="inline-flex h-10 items-center rounded-full bg-primary px-4 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-hover"
      >
        {primaryCta.label}
      </Link>
      <button
        type="button"
        onClick={handleLogout}
        className="inline-flex h-10 items-center rounded-full border border-hairline px-4 text-sm font-semibold text-ink transition-colors hover:bg-canvas-subtle"
      >
        Keluar
      </button>
    </div>
  );
}
