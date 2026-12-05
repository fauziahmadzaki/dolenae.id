"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Download, Loader2, Package, Plus, Store } from "lucide-react";
import { Button } from "~/components/ui/button";
import {
  DataTable,
  useDataTableState,
  type DataTableFilter,
  type SortOption,
} from "~/components/ui/data-table";
import { useToast } from "~/components/ui/toaster";
import { useRegisterShellSearch } from "~/features/admin/components/shell-search-context";
import { ApiError } from "~/lib/api/types";
import { exportCsv } from "~/lib/export-csv";
import { PERSISTENT_LOGOUT_WARNING } from "~/features/auth/hooks/auth-store";
import { useAuth } from "~/features/auth/hooks/use-auth";
import { runUnauthorizedSessionCleanup } from "~/features/auth/utils/login-flow";
import {
  extractUnauthorizedToken,
  removeScopedSessionQueries,
} from "~/features/auth/utils/session-query";
import { useMyFacilities } from "~/features/facilities/hooks/use-facilities";
import { categoryLabels } from "~/features/facilities/types";
import { UserDialog } from "./components/user-dialog";
import {
  merchantColumns,
  userColumns,
  userStatusLabels,
  type MerchantSummary,
} from "./components/users-columns";
import { formatUserDate } from "./format";
import { useUsers } from "./hooks/use-users";
import { roleLabels, roleOptions, type ManagedUser, type UserMode } from "./schema";
import { INACTIVE_AFTER_DAYS, userStatusOf, userStatusOptions } from "./status";

const SORT_OPTIONS: SortOption[] = [
  { value: "createdAt:desc", label: "Terbaru" },
  { value: "createdAt:asc", label: "Terlama" },
  { value: "name:asc", label: "Nama A–Z" },
  { value: "name:desc", label: "Nama Z–A" },
  { value: "email:asc", label: "Email A–Z" },
  { value: "email:desc", label: "Email Z–A" },
];

export default function UsersPage({ merchantOnly = false }: { merchantOnly?: boolean }) {
  const auth = useAuth();
  const router = useRouter();
  const cache = useQueryClient();
  const { toast } = useToast();

  const table = useDataTableState({ syncFromUrl: true });
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [mode, setMode] = useState<UserMode | null>(null);
  const itemLabel = merchantOnly ? "merchant" : "pengguna";

  const enabled =
    auth.hydrated && !!auth.token && auth.user?.role === "admin";

  useRegisterShellSearch({
    scopeKey: merchantOnly ? "admin-merchant" : "admin-users",
    value: table.search,
    onChange: table.setSearch,
    placeholder: merchantOnly ? "Cari merchant…" : "Cari pengguna…",
    enabled,
  });

  const list = useUsers(
    { ...table.query, role: merchantOnly ? "merchant" : role, status },
    auth.token,
    enabled,
  );
  const facilitiesList = useMyFacilities(
    { page: 1, limit: 100 },
    auth.token,
    enabled && merchantOnly,
  );

  useEffect(() => {
    if (auth.hydrated && !auth.token) router.replace("/auth/login");
  }, [auth.hydrated, auth.token, router]);

  const invalidateSession = auth.invalidateSession;

  useEffect(() => {
    const failedToken = extractUnauthorizedToken(list.error);
    if (!failedToken) return;
    removeScopedSessionQueries(cache, [["users"]], failedToken);
    let cancelled = false;
    void runUnauthorizedSessionCleanup({
      failedToken,
      invalidateSession,
      isCancelled: () => cancelled,
      onPersistentCleanupFailure: () => {
        toast({ title: PERSISTENT_LOGOUT_WARNING, variant: "danger" });
      },
      onInvalidated: () => {
        router.replace("/auth/login");
      },
    });
    return () => {
      cancelled = true;
    };
  }, [list.error, invalidateSession, cache, router, toast]);

  const merchantSummaries = useMemo(() => {
    const map = new Map<string, MerchantSummary>();
    if (!merchantOnly) return map;

    const grouped = new Map<
      string,
      { categories: Set<string>; destinations: Set<string>; count: number }
    >();
    for (const facility of facilitiesList.data?.data ?? []) {
      if (!facility.ownerId) continue;
      const entry = grouped.get(facility.ownerId) ?? {
        categories: new Set<string>(),
        destinations: new Set<string>(),
        count: 0,
      };
      entry.categories.add(categoryLabels[facility.category]);
      if (facility.destinationName) entry.destinations.add(facility.destinationName);
      entry.count += 1;
      grouped.set(facility.ownerId, entry);
    }

    for (const [ownerId, entry] of grouped) {
      const destinations = Array.from(entry.destinations);
      map.set(ownerId, {
        serviceCount: entry.count,
        categoriesLabel: Array.from(entry.categories).join(", ") || "Layanan",
        locationLabel:
          destinations.length > 1
            ? `${destinations[0]} (+${destinations.length - 1})`
            : (destinations[0] ?? "Belum diisi"),
      });
    }
    return map;
  }, [merchantOnly, facilitiesList.data]);

  if (!auth.hydrated || !auth.token) {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-body">
        <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
        Memeriksa sesi…
      </p>
    );
  }

  if (auth.user?.role !== "admin") {
    return (
      <div className="rounded-xl border border-hairline bg-surface p-8">
        <h2 className="font-display text-xl font-bold text-ink">
          Akses ditolak
        </h2>
        <p className="mt-1 text-sm text-body">Halaman ini hanya untuk admin.</p>
        <Link
          href="/"
          className="mt-3 inline-block text-sm font-semibold text-primary underline"
        >
          Kembali ke beranda
        </Link>
      </div>
    );
  }

  const users = list.data?.data ?? [];
  const total = Number(list.data?.meta?.total ?? 0);
  const facilitiesTotal = Number(
    facilitiesList.data?.meta?.total ?? facilitiesList.data?.data.length ?? 0,
  );

  const open = (next: UserMode) => setMode(next);

  const columnOptions = {
    currentUserId: auth.user?.id,
    onDetail: (user: ManagedUser) => open({ kind: "detail", user }),
    onEdit: (user: ManagedUser) => open({ kind: "edit", user }),
    onDelete: (user: ManagedUser) => open({ kind: "delete", user }),
  };

  const columns = merchantOnly
    ? merchantColumns({ ...columnOptions, summaries: merchantSummaries })
    : userColumns(columnOptions);

  const resetPageOn = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    table.resetPage();
  };

  const availableFilters: DataTableFilter[] = [
    {
      key: "role",
      label: "Role",
      value: role,
      allLabel: "Semua role",
      options: roleOptions,
      onChange: resetPageOn(setRole),
    },
    {
      key: "status",
      label: "Status",
      value: status,
      allLabel: "Semua status",
      options: userStatusOptions,
      onChange: resetPageOn(setStatus),
    },
  ];
  const filters = merchantOnly
    ? availableFilters.filter((item) => item.key !== "role")
    : availableFilters;

  const handleExport = () => {
    if (merchantOnly) {
      exportCsv("merchant.csv", [
        ["Merchant", "Email", "Jenis", "Lokasi", "Status", "Terdaftar"],
        ...users.map((user) => {
          const info = merchantSummaries.get(user.id);
          return [
            user.name,
            user.email,
            info?.categoriesLabel ?? "Belum ada layanan",
            info?.locationLabel ?? "Belum diisi",
            userStatusLabels[userStatusOf(user)],
            formatUserDate(user.createdAt),
          ];
        }),
      ]);
      return;
    }

    exportCsv("pengguna.csv", [
      ["Nama", "Email", "Peran", "Tanggal daftar", "Terakhir aktif"],
      ...users.map((user) => [
        user.name,
        user.email,
        roleLabels[user.role],
        user.createdAt,
        user.lastLoginAt ?? "",
      ]),
    ]);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-body">
            {merchantOnly ? "Admin / Merchant" : "Admin / Pengguna"}
          </p>
          <h1 className="mt-0.5 font-display text-2xl font-bold text-ink">
            {merchantOnly ? "Merchant" : "Kelola pengguna"}
          </h1>
          <p className="mt-1 text-sm text-body">
            {list.isSuccess
              ? `${total} ${itemLabel} terdaftar`
              : `Kelola akun ${itemLabel}.`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            disabled={!users.length}
            title="Ekspor halaman yang ditampilkan"
            onClick={handleExport}
          >
            <Download aria-hidden className="size-4" /> Ekspor
          </Button>
          <Button onClick={() => open({ kind: "create" })}>
            <Plus aria-hidden className="h-4 w-4" />
            Tambah {itemLabel}
          </Button>
        </div>
      </div>

      {merchantOnly && (
        <nav aria-label="Pengelolaan merchant" className="flex flex-wrap gap-2">
          <span
            aria-current="page"
            className="inline-flex items-center gap-2 rounded-xl border border-primary bg-primary px-3.5 py-2 text-sm font-semibold text-on-primary"
          >
            <Store aria-hidden className="h-4 w-4" />
            Merchant
            <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-on-accent">
              {total}
            </span>
          </span>
          <Link
            href="/admin/fasilitas"
            className="inline-flex items-center gap-2 rounded-xl border border-hairline bg-surface px-3.5 py-2 text-sm font-semibold text-ink transition-colors hover:bg-canvas-subtle"
          >
            <Package aria-hidden className="h-4 w-4 text-body" />
            Layanan
            <span className="rounded-full bg-canvas-subtle px-2 py-0.5 text-[11px] font-semibold text-body">
              {facilitiesTotal}
            </span>
          </Link>
        </nav>
      )}

      <DataTable
        data={users}
        columns={columns}
        getRowId={(user) => user.id}
        page={table.page}
        pageSize={table.pageSize}
        total={total}
        sort={table.sort}
        search={table.search}
        onPageChange={table.setPage}
        onPageSizeChange={table.setPageSize}
        onSortChange={table.setSort}
        onSearchChange={table.setSearch}
        sortOptions={SORT_OPTIONS}
        searchPlaceholder={`Cari ${itemLabel}`}
        hideSearch
        itemLabel={itemLabel}
        isLoading={list.isPending}
        isFetching={list.isFetching}
        error={list.error}
        onRetry={() => list.refetch()}
        filters={filters}
        emptyState={
          <div className="rounded-lg border border-dashed border-hairline bg-surface p-10 text-center">
            <h3 className="font-display font-semibold text-ink">
              Tidak ada {itemLabel}
            </h3>
            <p className="mt-1 text-sm text-body">
              Coba ubah pencarian atau tambahkan {itemLabel}.
            </p>
            <Button className="mt-4" onClick={() => open({ kind: "create" })}>
              <Plus aria-hidden className="h-4 w-4" />
              Tambah {itemLabel}
            </Button>
          </div>
        }
      />

      <p className="text-xs text-body">
        Status dihitung otomatis: aktif bila email terverifikasi dan login dalam{" "}
        {INACTIVE_AFTER_DAYS} hari terakhir. Undangan email belum tersedia.
      </p>

      {mode && (
        <UserDialog
          key={mode.kind + ("user" in mode ? mode.user.id : "")}
          mode={mode}
          initialRole={merchantOnly ? "merchant" : undefined}
          token={auth.token}
          onClose={() => setMode(null)}
          onSaved={(message) => {
            setMode(null);
            toast({ title: message, variant: "success" });
          }}
          onUnauthorized={async (failedToken) => {
            removeScopedSessionQueries(cache, [["users"]], failedToken);
            await runUnauthorizedSessionCleanup({
              failedToken,
              invalidateSession: auth.invalidateSession,
              onPersistentCleanupFailure: () => {
                toast({ title: PERSISTENT_LOGOUT_WARNING, variant: "danger" });
              },
              onInvalidated: () => {
                router.replace("/auth/login");
              },
            });
          }}
        />
      )}
    </div>
  );
}
