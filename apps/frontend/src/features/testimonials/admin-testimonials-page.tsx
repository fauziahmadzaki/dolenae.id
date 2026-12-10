"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, Star, Trash2, X } from "lucide-react";
import { useToast } from "~/components/ui/toaster";
import { useAuth } from "~/features/auth/hooks/use-auth";
import { cn } from "~/lib/cn";
import {
  testimonialsApi,
  type Testimonial,
  type TestimonialStatus,
} from "~/features/testimonials/api";

const STATUS_TABS: { value: "" | TestimonialStatus; label: string }[] = [
  { value: "pending", label: "Menunggu" },
  { value: "approved", label: "Tayang" },
  { value: "rejected", label: "Ditolak" },
  { value: "", label: "Semua" },
];

const statusStyles: Record<TestimonialStatus, string> = {
  pending: "bg-canvas-subtle text-warning",
  approved: "bg-canvas-subtle text-success",
  rejected: "bg-canvas-subtle text-danger",
};

const statusLabels: Record<TestimonialStatus, string> = {
  pending: "Menunggu",
  approved: "Tayang",
  rejected: "Ditolak",
};

const formatDate = (value: string) =>
  new Date(value).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

export function AdminTestimonialsPage() {
  const auth = useAuth();
  const { toast } = useToast();
  const cache = useQueryClient();
  const [status, setStatus] = useState<"" | TestimonialStatus>("pending");

  const enabled = auth.hydrated && Boolean(auth.token);
  const list = useQuery({
    queryKey: ["admin-testimonials", status],
    queryFn: ({ signal }) =>
      testimonialsApi.adminList(
        { limit: 100, status: status || undefined },
        auth.token ?? undefined,
        signal,
      ),
    enabled,
    retry: false,
  });

  const update = useMutation({
    mutationFn: ({ id, next }: { id: string; next: TestimonialStatus }) =>
      testimonialsApi.update(id, { status: next }, auth.token ?? undefined),
    onSuccess: (result) => {
      toast({
        title:
          result.data.status === "approved"
            ? "Testimoni ditampilkan di landing page"
            : "Status testimoni diperbarui",
        variant: "success",
      });
      void cache.invalidateQueries({ queryKey: ["admin-testimonials"] });
    },
    onError: () =>
      toast({ title: "Gagal memperbarui testimoni", variant: "danger" }),
  });

  const remove = useMutation({
    mutationFn: (id: string) => testimonialsApi.remove(id, auth.token ?? undefined),
    onSuccess: () => {
      toast({ title: "Testimoni dihapus", variant: "success" });
      void cache.invalidateQueries({ queryKey: ["admin-testimonials"] });
    },
    onError: () => toast({ title: "Gagal menghapus testimoni", variant: "danger" }),
  });

  const items: Testimonial[] = list.data?.data ?? [];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="font-display text-2xl font-bold text-ink">Testimoni</h1>
        <p className="text-sm text-body">
          Masukan dari form publik. Setujui untuk menampilkannya di bagian
          &ldquo;Kata mereka&rdquo; pada landing page.
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab.value || "all"}
            type="button"
            onClick={() => setStatus(tab.value)}
            className={cn(
              "inline-flex h-9 items-center rounded-full border px-4 text-sm font-medium transition-colors",
              status === tab.value
                ? "border-primary bg-primary text-on-primary"
                : "border-hairline bg-surface text-ink hover:bg-canvas-subtle",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {list.isLoading ? (
        <div className="flex items-center gap-2 text-sm text-body">
          <Loader2 className="size-4 animate-spin" /> Memuat testimoni…
        </div>
      ) : list.isError ? (
        <p className="rounded-xl border border-hairline bg-surface p-4 text-sm text-danger">
          Gagal memuat testimoni. Coba muat ulang halaman.
        </p>
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-hairline bg-surface p-6 text-sm text-body">
          Belum ada testimoni pada filter ini.
        </p>
      ) : (
        <div className="grid gap-4">
          {items.map((item) => (
            <article
              key={item.id}
              className="flex flex-col gap-3 rounded-xl border border-hairline bg-surface p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-ink">
                    {item.name}
                    {item.role ? (
                      <span className="font-normal text-body"> · {item.role}</span>
                    ) : null}
                  </span>
                  <span className="text-xs text-body">
                    {item.email ?? "tanpa email"} · {item.category ?? "Lainnya"} ·{" "}
                    {formatDate(item.createdAt)}
                  </span>
                </div>
                <span
                  className={cn(
                    "inline-flex h-7 items-center rounded-full px-3 text-xs font-semibold",
                    statusStyles[item.status],
                  )}
                >
                  {statusLabels[item.status]}
                </span>
              </div>

              {item.rating ? (
                <div className="flex items-center gap-0.5 text-accent">
                  {Array.from({ length: 5 }).map((_, index) => (
                    <Star
                      key={index}
                      className={cn(
                        "size-4",
                        index < (item.rating ?? 0) ? "" : "text-hairline",
                      )}
                      fill={index < (item.rating ?? 0) ? "currentColor" : "none"}
                    />
                  ))}
                </div>
              ) : null}

              <p className="text-sm leading-6 text-body">{item.message}</p>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={item.status === "approved" || update.isPending}
                  onClick={() => update.mutate({ id: item.id, next: "approved" })}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-hover disabled:opacity-50"
                >
                  <Check className="size-4" /> Tampilkan di landing
                </button>
                <button
                  type="button"
                  disabled={item.status === "rejected" || update.isPending}
                  onClick={() => update.mutate({ id: item.id, next: "rejected" })}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-hairline px-4 text-sm font-semibold text-ink transition-colors hover:bg-canvas-subtle disabled:opacity-50"
                >
                  <X className="size-4" /> Tolak
                </button>
                <button
                  type="button"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(item.id)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-hairline px-4 text-sm font-semibold text-danger transition-colors hover:bg-canvas-subtle disabled:opacity-50"
                >
                  <Trash2 className="size-4" /> Hapus
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
