"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { useToast } from "~/components/ui/toaster";
import { UserAvatar } from "~/features/admin/components/user-avatar";
import { updateMe } from "~/features/auth/api/profile";
import { PERSISTENT_LOGOUT_WARNING } from "~/features/auth/hooks/auth-store";
import { useAuth } from "~/features/auth/hooks/use-auth";
import { runUnauthorizedSessionCleanup } from "~/features/auth/utils/login-flow";
import { extractUnauthorizedToken } from "~/features/auth/utils/session-query";
import { ApiError } from "~/lib/api/types";

export function AdminProfilePage() {
  const { user, token, updateUser, invalidateSession } = useAuth();
  const { toast } = useToast();
  const router = useRouter();
  const save = useMutation({
    mutationFn: (payload: {
      name: string;
      phone: string | null;
      requestToken: string;
    }) => {
      if (!payload.requestToken) {
        throw new Error("Sesi berakhir. Silakan masuk kembali.");
      }
      return updateMe(
        { name: payload.name, phone: payload.phone },
        payload.requestToken,
      );
    },
    onSuccess: async (profile, variables) => {
      if (!variables.requestToken) return;
      const applied = await updateUser(profile, {
        expectedToken: variables.requestToken,
      });
      if (applied) {
        toast({ title: "Profil admin disimpan", variant: "success" });
      }
    },
    onError: async (error, variables) => {
      const failedToken = extractUnauthorizedToken(
        error,
        variables.requestToken,
      );
      if (failedToken) {
        await runUnauthorizedSessionCleanup({
          failedToken,
          invalidateSession,
          onPersistentCleanupFailure: () => {
            toast({ title: PERSISTENT_LOGOUT_WARNING, variant: "danger" });
          },
          onInvalidated: () => {
            router.replace("/auth/login");
          },
        });
      }
      toast({
        title: error instanceof Error ? error.message : "Profil gagal disimpan",
        variant: "danger",
      });
    },
  });

  if (!user || user.role !== "admin") return null;

  const actions = (
    <div className="flex flex-wrap gap-2">
      <Button type="reset" variant="secondary" disabled={save.isPending}>
        Batal
      </Button>
      <Button type="submit" disabled={save.isPending}>
        {save.isPending ? (
          <Loader2 aria-hidden className="size-4 animate-spin" />
        ) : (
          <Check aria-hidden className="size-4" />
        )}
        Simpan Perubahan
      </Button>
    </div>
  );

  return (
    <form
      key={JSON.stringify([user.id, user.name, user.phone])}
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (save.isPending) return;
        const fields = new FormData(event.currentTarget);
        const name = String(fields.get("name") ?? "").trim();
        if (name.length < 2) {
          toast({ title: "Nama minimal 2 karakter", variant: "danger" });
          return;
        }
        const requestToken = token?.trim();
        if (!requestToken) {
          toast({
            title: "Sesi berakhir. Silakan masuk kembali.",
            variant: "danger",
          });
          return;
        }
        save.mutate({
          name,
          phone: String(fields.get("phone") ?? "").trim() || null,
          requestToken,
        });
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs text-body">Admin / Pengaturan</p>
          <h1 className="mt-0.5 font-display text-2xl font-bold text-ink">
            Pengaturan
          </h1>
        </div>
        {actions}
      </div>

      <section
        aria-labelledby="admin-profile-title"
        className="overflow-hidden rounded-2xl border border-hairline bg-surface"
      >
        <div className="border-b border-hairline px-6 py-4">
          <h2 id="admin-profile-title" className="font-display font-bold text-ink">
            Profil Admin
          </h2>
          <p className="mt-1 text-sm text-body">
            Informasi akun yang tampil di panel admin.
          </p>
        </div>
        <div className="flex items-center gap-4 border-b border-hairline px-6 py-5">
          <UserAvatar name={user.name} className="size-16" textClassName="text-xl" />
          <div>
            <p className="text-sm font-semibold text-ink">Foto profil</p>
            <p className="text-xs text-body">
              {user.email} · Menggunakan inisial nama akun
            </p>
          </div>
        </div>
        <div className="grid gap-4 px-6 py-5 sm:grid-cols-2">
          <label className="space-y-1.5 text-sm font-medium text-ink">
            <span>Nama Lengkap</span>
            <Input
              name="name"
              autoComplete="name"
              defaultValue={user.name}
              minLength={2}
              maxLength={120}
              required
            />
          </label>
          <label className="space-y-1.5 text-sm font-medium text-ink">
            <span>Email</span>
            <Input
              type="email"
              value={user.email}
              readOnly
              className="cursor-default bg-canvas-subtle text-body"
            />
          </label>
          <label className="space-y-1.5 text-sm font-medium text-ink">
            <span>Peran</span>
            <Input
              value="Admin"
              readOnly
              className="cursor-default bg-canvas-subtle text-body"
            />
          </label>
          <label className="space-y-1.5 text-sm font-medium text-ink">
            <span>Telepon</span>
            <Input
              name="phone"
              type="tel"
              autoComplete="tel"
              defaultValue={user.phone ?? ""}
              maxLength={30}
            />
          </label>
        </div>
      </section>

      <div className="flex justify-end">{actions}</div>
    </form>
  );
}
