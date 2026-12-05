"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  bindMutationRequestToken,
  buildScopedQueryKey,
  type TokenBoundVariables,
} from "~/features/auth/utils/session-query";
import type { Destination, DestinationDetail } from "~/types/domain";
import {
  categoriesApi,
  destinationsApi,
  type DestinationListQuery,
} from "../api/destinations";

export function useCategories(enabled: boolean) {
  return useQuery({
    queryKey: ["categories", "all"],
    queryFn: ({ signal }) => categoriesApi.list(signal),
    enabled,
    retry: false,
  });
}

export function useDestinations(
  query: DestinationListQuery,
  token: string | null | undefined,
  enabled: boolean,
) {
  const requestToken = token?.trim() || undefined;
  return useQuery({
    queryKey: buildScopedQueryKey(["destinations"], requestToken, query),
    queryFn: ({ signal }) =>
      destinationsApi.list(query, requestToken, signal),
    enabled,
    retry: false,
  });
}

interface DeleteOptions {
  token?: string;
  onDeleted?: () => void;
}

export function useDeleteDestination({ token, onDeleted }: DeleteOptions) {
  const cache = useQueryClient();
  const mutation = useMutation({
    mutationFn: ({ input, requestToken }: TokenBoundVariables<Destination>) => {
      if (!requestToken) {
        throw new Error("Sesi berakhir. Silakan masuk kembali.");
      }
      return destinationsApi.remove(input.id, requestToken);
    },
    onSuccess: () => {
      cache.invalidateQueries({ queryKey: ["destinations"] });
      onDeleted?.();
    },
  });
  return bindMutationRequestToken(mutation, token);
}

export function useDestination(
  id: string | undefined,
  token: string | null | undefined,
  enabled: boolean,
) {
  const requestToken = token?.trim() || undefined;
  return useQuery({
    queryKey: buildScopedQueryKey(["destination"], requestToken, id),
    queryFn: ({ signal }) =>
      destinationsApi.get(id!, requestToken, signal),
    enabled: enabled && Boolean(id),
    retry: false,
  });
}

interface SaveOptions {
  editing: boolean;
  id?: string;
  token?: string;
  onSaved?: (destination: DestinationDetail) => void;
}

export function useSaveDestination({
  editing,
  id,
  token,
  onSaved,
}: SaveOptions) {
  const cache = useQueryClient();
  const mutation = useMutation({
    mutationFn: ({ input, requestToken }: TokenBoundVariables<unknown>) => {
      if (!requestToken) {
        throw new Error("Sesi berakhir. Silakan masuk kembali.");
      }
      return editing
        ? destinationsApi.update(id!, input, requestToken)
        : destinationsApi.create(input, requestToken);
    },
    onSuccess: (result) => {
      cache.invalidateQueries({ queryKey: ["destinations"] });
      cache.invalidateQueries({ queryKey: ["destination"] });
      onSaved?.(result.data);
    },
  });
  return bindMutationRequestToken(mutation, token);
}
