"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Download,
  FolderTree,
  LayoutGrid,
  Loader2,
  Mountain,
  Plus,
  Rows3,
} from "lucide-react";
import { ActiveSearchChip } from "~/components/ui/active-search-chip";
import { Button } from "~/components/ui/button";
import { useToast } from "~/components/ui/toaster";
import {
  DataTable,
  DataTablePagination,
  DataTableToolbar,
  useDataTableState,
  type DataTableFilter,
  type SortOption,
} from "~/components/ui/data-table";
import { useRegisterShellSearch } from "~/features/admin/components/shell-search-context";
import { ApiError } from "~/lib/api/types";
import { PERSISTENT_LOGOUT_WARNING } from "~/features/auth/hooks/auth-store";
import { useAuth } from "~/features/auth/hooks/use-auth";
import { runUnauthorizedSessionCleanup } from "~/features/auth/utils/login-flow";
import {
  extractUnauthorizedToken,
  removeScopedSessionQueries,
} from "~/features/auth/utils/session-query";
import { useDashboardStats } from "~/features/dashboard/hooks/use-dashboard-stats";
import { cn } from "~/lib/cn";
import { createDebug } from "~/lib/debug";
import { exportCsv } from "~/lib/export-csv";
import type { Category, Destination } from "~/types/domain";
import { CategoryDialog } from "./category-dialog";
import { CategoriesGrid } from "./components/categories-grid";
import { CategoriesTable } from "./components/categories-table";
import { DeleteDestinationDialog } from "./components/delete-destination-dialog";
import { destinationColumns } from "./components/destination-columns";
import { DestinationsGrid } from "./components/destinations-grid";
import {
  useCategories,
  useDeleteDestination,
  useDestinations,
} from "./hooks/use-destinations";
import { difficultyLabels, difficultyOptions, statusLabels, statusOptions } from "./schema";

type Tab = "destinasi" | "kategori";
type View = "table" | "card";
type CategoryMode =
  | { kind: "create" }
  | { kind: "edit" | "delete"; category: Category };

const SORT_OPTIONS: SortOption[] = [
  { value: "createdAt:desc", label: "Terbaru" },
  { value: "createdAt:asc", label: "Terlama" },
  { value: "name:asc", label: "Nama A–Z" },
  { value: "name:desc", label: "Nama Z–A" },
  { value: "updatedAt:desc", label: "Terakhir diubah" },
  { value: "elevationMeters:desc", label: "Paling tinggi" },
  { value: "elevationMeters:asc", label: "Paling rendah" },
];

const VIEW_OPTIONS = [
  ["table", Rows3, "Tabel"],
  ["card", LayoutGrid, "Kartu"],
] as const;

const message = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "Permintaan gagal. Silakan coba lagi.";

export default function DestinationsPage() {
  const auth = useAuth();
  const { toast } = useToast();
  const router = useRouter();
  const cache = useQueryClient();

  const table = useDataTableState({ syncFromUrl: true });
  const [tab, setTab] = useState<Tab>("destinasi");
  const [view, setView] = useState<View>("table");
  const [categoryView, setCategoryView] = useState<View>("table");
  const [categorySearch, setCategorySearch] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [status, setStatus] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [categoryMode, setCategoryMode] = useState<CategoryMode | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Destination | null>(null);
  const [notice, setNotice] = useState("");

  const enabled =
    auth.hydrated && !!auth.token && auth.user?.role === "admin";

  useRegisterShellSearch(
    tab === "destinasi"
      ? {
          scopeKey: "admin-destinasi",
          value: table.search,
          onChange: table.setSearch,
          placeholder: "Cari destinasi…",
          enabled,
        }
      : {
          scopeKey: "admin-kategori",
          value: categorySearch,
          onChange: setCategorySearch,
          placeholder: "Cari kategori…",
          enabled,
        },
  );

  const categories = useCategories(enabled);
  const stats = useDashboardStats(6, auth.token, enabled);
  const list = useDestinations(
    { ...table.query, difficulty, status, categoryId },
    auth.token,
    enabled,
  );

  // Dev-only: log the paging state so a stuck table can be diagnosed from the console.
  const debug = useMemo(() => createDebug("destinasi"), []);
  useEffect(() => {
    debug("paging", {
      page: table.page,
      limit: table.pageSize,
      query: table.query,
      filters: { difficulty, status, categoryId },
      status: list.status,
      isFetching: list.isFetching,
      error: list.error instanceof Error ? list.error.message : null,
      total: list.data?.meta?.total ?? null,
      firstRow: list.data?.data?.[0]?.name ?? null,
    });
  }, [debug, table.page, table.pageSize, table.query, difficulty, status, categoryId, list.status, list.isFetching, list.error, list.data]);

  const remove = useDeleteDestination({
    token: auth.token ?? undefined,
    onDeleted: () => {
      setDeleteTarget(null);
      setNotice("Destinasi berhasil dihapus.");
    },
  });

  useEffect(() => {
    if (auth.hydrated && !auth.token) router.replace("/auth/login");
  }, [auth.hydrated, auth.token, router]);

  const invalidateSession = auth.invalidateSession;

  useEffect(() => {
    const unauthorizedError = [list.error, categories.error].find(
      (error) => error instanceof ApiError && error.status === 401,
    );
    const failedToken = extractUnauthorizedToken(unauthorizedError);
    if (!failedToken) return;
    removeScopedSessionQueries(cache, [["destinations"]], failedToken);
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
  }, [list.error, categories.error, invalidateSession, cache, router, toast]);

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

  const categoryList = categories.data?.data ?? [];
  const categoryCounts = useMemo(
    () =>
      new Map(
        (stats.data?.categoryDistribution ?? []).map((item) => [
          item.id,
          item.count,
        ]),
      ),
    [stats.data?.categoryDistribution],
  );
  const destinations = list.data?.data ?? [];
  const total = Number(list.data?.meta?.total ?? 0);
  const categoryName = (id: string) =>
    categoryList.find((category) => category.id === id)?.name ?? "—";

  const tabs: { value: Tab; label: string; icon: typeof Mountain; count: number }[] = [
    { value: "destinasi", label: "Destinasi", icon: Mountain, count: total },
    {
      value: "kategori",
      label: "Kategori",
      icon: FolderTree,
      count: categoryList.length,
    },
  ];

  const invalidate = (text: string) => {
    setCategoryMode(null);
    setNotice(text);
    cache.invalidateQueries({ queryKey: ["categories"] });
    cache.invalidateQueries({ queryKey: ["destinations"] });
  };

  const resetPageOn = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    table.resetPage();
  };

  const filters: DataTableFilter[] = [
    {
      key: "difficulty",
      label: "Kesulitan",
      value: difficulty,
      allLabel: "Semua kesulitan",
      options: difficultyOptions,
      onChange: resetPageOn(setDifficulty),
    },
    {
      key: "status",
      label: "Status",
      value: status,
      allLabel: "Semua status",
      options: statusOptions,
      onChange: resetPageOn(setStatus),
    },
    {
      key: "categoryId",
      label: "Kategori",
      value: categoryId,
      allLabel: "Semua kategori",
      options: categoryList.map((category) => ({
        value: category.id,
        label: category.name,
      })),
      onChange: resetPageOn(setCategoryId),
    },
  ];

  const emptyDestinations = (
    <div className="rounded-lg border border-dashed border-hairline bg-surface p-10 text-center">
      <h3 className="font-display font-semibold text-ink">
        Belum ada destinasi
      </h3>
      <p className="mt-1 text-sm text-body">
        Mulai dengan menambahkan destinasi pertama atau ubah filter pencarian.
      </p>
      <Button
        className="mt-4"
        onClick={() => router.push("/admin/destinasi/baru")}
      >
        <Plus aria-hidden className="h-4 w-4" />
        Tambah destinasi
      </Button>
    </div>
  );

  const paginationProps = {
    page: table.page,
    pageSize: table.pageSize,
    total,
    itemLabel: "destinasi",
    onPageChange: table.setPage,
    onPageSizeChange: table.setPageSize,
    isFetching: list.isFetching,
  };

  const toolbarProps = {
    search: table.search,
    onSearchChange: table.setSearch,
    searchPlaceholder: "Cari destinasi",
    hideSearch: true,
    sort: table.sort,
    onSortChange: table.setSort,
    sortOptions: SORT_OPTIONS,
    filters,
    total,
    itemLabel: "destinasi",
  };

  const columns = destinationColumns({
    categoryName,
    onDelete: setDeleteTarget,
  });

  const errorBox = (error: unknown, onRetry: () => void) => (
    <div
      role="alert"
      className="rounded-lg border border-hairline bg-surface p-6"
    >
      <p className="text-sm text-danger">{message(error)}</p>
      <Button variant="secondary" className="mt-3" onClick={onRetry}>
        Coba lagi
      </Button>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-body">Admin / Destinasi</p>
          <h2 className="mt-0.5 font-display text-2xl font-bold text-ink">
            Destinasi
          </h2>
          <p className="mt-1 text-sm text-body">
            Kelola katalog destinasi alam dan kategori klasifikasinya.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {tab === "destinasi" ? (
            <>
              <Button variant="secondary" disabled={!list.data?.data.length} title="Ekspor halaman yang ditampilkan" onClick={() => exportCsv("destinasi.csv", [
                ["Nama", "Provinsi", "Kesulitan", "Status", "Diperbarui"],
                ...(list.data?.data ?? []).map((item) => [item.name, item.location.province ?? "", difficultyLabels[item.difficulty], statusLabels[item.status], item.updatedAt]),
              ])}>
                <Download aria-hidden className="size-4" /> Ekspor
              </Button>
              <div
                className="flex gap-1 rounded-lg bg-surface-2 p-1"
                role="group"
                aria-label="Tampilan"
              >
                {VIEW_OPTIONS.map(([value, Icon, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={view === value}
                    onClick={() => setView(value)}
                    className={cn(
                      "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold",
                      view === value
                        ? "bg-surface text-ink shadow-sm"
                        : "text-body",
                    )}
                  >
                    <Icon aria-hidden className="h-4 w-4" />
                    {label}
                  </button>
                ))}
              </div>
              <Button onClick={() => router.push("/admin/destinasi/baru")}>
                <Plus aria-hidden className="h-4 w-4" />
                Tambah destinasi
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="secondary"
                disabled={!categoryList.length}
                title="Ekspor kategori"
                onClick={() =>
                  exportCsv("kategori-destinasi.csv", [
                    ["Nama", "Slug", "Tipe", "Jumlah Destinasi", "Diperbarui"],
                    ...categoryList.map((item) => [
                      item.name,
                      item.slug,
                      item.type === "terrain" ? "Terrain" : "Aktivitas",
                      String(categoryCounts.get(item.id) ?? 0),
                      item.updatedAt,
                    ]),
                  ])
                }
              >
                <Download aria-hidden className="size-4" /> Ekspor
              </Button>
              <div
                className="flex gap-1 rounded-lg bg-surface-2 p-1"
                role="group"
                aria-label="Tampilan kategori"
              >
                {VIEW_OPTIONS.map(([value, Icon, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={categoryView === value}
                    onClick={() => setCategoryView(value)}
                    className={cn(
                      "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold",
                      categoryView === value
                        ? "bg-surface text-ink shadow-sm"
                        : "text-body",
                    )}
                  >
                    <Icon aria-hidden className="h-4 w-4" />
                    {label}
                  </button>
                ))}
              </div>
              <Button onClick={() => setCategoryMode({ kind: "create" })}>
                <Plus aria-hidden className="h-4 w-4" />
                Tambah kategori
              </Button>
            </>
          )}
        </div>
      </div>

      <div>
        <div
          className="flex flex-wrap gap-2"
          role="tablist"
          aria-label="Destinasi dan kategori"
        >
          {tabs.map((item) => {
            const TabIcon = item.icon;
            return (
              <button
                key={item.value}
                type="button"
                role="tab"
                aria-selected={tab === item.value}
                onClick={() => {
                  setTab(item.value);
                  setNotice("");
                }}
                className={cn(
                  "flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors",
                  tab === item.value
                    ? "border-primary bg-primary text-on-primary"
                    : "border-hairline bg-surface text-body hover:text-ink",
                )}
              >
                <TabIcon aria-hidden className="h-4 w-4" />
                {item.label}
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                    tab === item.value
                      ? "bg-accent text-on-accent"
                      : "bg-canvas-subtle text-body",
                  )}
                >
                  {item.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {notice && (
        <p role="status" className="text-sm font-medium text-success">
          {notice}
        </p>
      )}

      {tab === "kategori" ? (
        <section aria-label="Daftar kategori" className="space-y-4">
          {categories.isError ? (
            errorBox(categories.error, () => categories.refetch())
          ) : categoryView === "table" ? (
            <CategoriesTable
              categories={categoryList}
              counts={categoryCounts}
              search={categorySearch}
              onSearchChange={setCategorySearch}
              isLoading={categories.isPending}
              onCreate={() => setCategoryMode({ kind: "create" })}
              onEdit={(category) => setCategoryMode({ kind: "edit", category })}
              onDelete={(category) =>
                setCategoryMode({ kind: "delete", category })
              }
            />
          ) : categories.isPending ? (
            <p role="status" className="text-sm text-body">
              Memuat kategori…
            </p>
          ) : (() => {
            const q = categorySearch.trim().toLowerCase();
            const filteredCategories = q
              ? categoryList.filter(
                  (category) =>
                    category.name.toLowerCase().includes(q) ||
                    category.slug.toLowerCase().includes(q),
                )
              : categoryList;
            return (
              <>
                {q && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <ActiveSearchChip
                      query={categorySearch}
                      onClear={() => setCategorySearch("")}
                    />
                    <span className="text-xs font-medium text-body" aria-live="polite">
                      {filteredCategories.length} kategori
                    </span>
                  </div>
                )}
                <CategoriesGrid
                  categories={filteredCategories}
                  hasSearch={Boolean(q)}
                  onCreate={() => setCategoryMode({ kind: "create" })}
                  onEdit={(category) => setCategoryMode({ kind: "edit", category })}
                  onDelete={(category) =>
                    setCategoryMode({ kind: "delete", category })
                  }
                />
              </>
            );
          })()}
        </section>
      ) : view === "table" ? (
        <section aria-label="Daftar destinasi">
          <DataTable
            data={destinations}
            columns={columns}
            getRowId={(destination) => destination.id}
            {...toolbarProps}
            page={table.page}
            pageSize={table.pageSize}
            onPageChange={table.setPage}
            onPageSizeChange={table.setPageSize}
            isLoading={list.isPending}
            isFetching={list.isFetching}
            error={list.error}
            onRetry={() => list.refetch()}
            emptyState={emptyDestinations}
          />
        </section>
      ) : (
        <section aria-label="Daftar destinasi" className="space-y-4">
          <DataTableToolbar {...toolbarProps} />

          {list.isPending ? (
            <p role="status" className="text-sm text-body">
              Memuat destinasi…
            </p>
          ) : list.isError ? (
            errorBox(list.error, () => list.refetch())
          ) : destinations.length === 0 ? (
            emptyDestinations
          ) : (
            <DestinationsGrid
              destinations={destinations}
              onDelete={setDeleteTarget}
            />
          )}

          <DataTablePagination {...paginationProps} />
        </section>
      )}

      {categoryMode && (
        <CategoryDialog
          key={
            categoryMode.kind +
            ("category" in categoryMode ? categoryMode.category.id : "")
          }
          mode={categoryMode}
          token={auth.token}
          onClose={() => setCategoryMode(null)}
          onSaved={invalidate}
          onUnauthorized={async (failedToken) => {
            removeScopedSessionQueries(cache, [["destinations"]], failedToken);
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

      {deleteTarget && (
        <DeleteDestinationDialog
          destination={deleteTarget}
          isPending={remove.isPending}
          error={remove.error}
          onClose={() => setDeleteTarget(null)}
          onConfirm={(destination) => remove.mutate(destination)}
        />
      )}
    </div>
  );
}
