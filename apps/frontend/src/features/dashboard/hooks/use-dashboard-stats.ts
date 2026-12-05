"use client";

import { useQuery } from "@tanstack/react-query";
import { buildScopedQueryKey } from "~/features/auth/utils/session-query";
import { fetchDashboardStats } from "../api";

export function useDashboardStats(
  months: number,
  token: string | null | undefined,
  enabled: boolean,
) {
  const requestToken = token?.trim() || undefined;
  return useQuery({
    queryKey: buildScopedQueryKey(["admin-stats"], requestToken, months),
    queryFn: ({ signal }) =>
      fetchDashboardStats(months, requestToken, signal),
    enabled,
    retry: false,
    staleTime: 60_000,
  });
}
