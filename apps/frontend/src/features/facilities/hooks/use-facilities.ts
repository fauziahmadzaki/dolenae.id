"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  bindMutationRequestToken,
  buildScopedQueryKey,
  extractUnauthorizedToken,
  type TokenBoundVariables,
} from "~/features/auth/utils/session-query";
import {
  facilitiesApi,
  type FacilityListQuery,
  type MerchantProductListQuery,
} from "../api/facilities";

export function useMyFacilities(
  query: FacilityListQuery,
  token: string | null | undefined,
  enabled: boolean,
) {
  const requestToken = token?.trim() || undefined;
  return useQuery({
    queryKey: buildScopedQueryKey(["facilities", "mine"], requestToken, query),
    queryFn: ({ signal }) =>
      facilitiesApi.listMine(query, requestToken, signal),
    enabled,
    retry: false,
  });
}

export function useMyProducts(
  query: MerchantProductListQuery,
  token: string | null | undefined,
  enabled: boolean,
) {
  const requestToken = token?.trim() || undefined;
  return useQuery({
    queryKey: buildScopedQueryKey(
      ["facilities", "products", "mine"],
      requestToken,
      query,
    ),
    queryFn: ({ signal }) =>
      facilitiesApi.listMineProducts(query, requestToken, signal),
    enabled,
    retry: false,
  });
}

export function useFacilityDetail(
  id: string | null,
  token: string | null | undefined,
  enabled: boolean,
) {
  const requestToken = token?.trim() || undefined;
  return useQuery({
    queryKey: buildScopedQueryKey(["facilities", "detail"], requestToken, id),
    queryFn: ({ signal }) =>
      facilitiesApi.get(id!, requestToken, signal),
    enabled: enabled && Boolean(id),
    retry: false,
  });
}

export type FacilityMutationInput =
  | { kind: "create"; payload: unknown }
  | { kind: "edit"; id: string; payload: unknown }
  | { kind: "delete"; id: string }
  | { kind: "status"; id: string; status: string };

export type ProductMutationInput =
  | { facilityId: string; kind: "create"; payload: unknown }
  | { facilityId: string; kind: "edit"; id: string; payload: unknown }
  | { facilityId: string; kind: "delete"; id: string };

interface MutationOptions {
  token?: string;
  onSaved: (message: string) => void;
  onUnauthorized: (failedToken?: string) => void;
  onError?: (error: unknown) => void;
}

export function useFacilityMutation({
  token,
  onSaved,
  onUnauthorized,
  onError,
}: MutationOptions) {
  const cache = useQueryClient();

  const mutation = useMutation({
    mutationFn: async ({
      input,
      requestToken,
    }: TokenBoundVariables<FacilityMutationInput>): Promise<unknown> => {
      if (!requestToken) {
        throw new Error("Sesi berakhir. Silakan masuk kembali.");
      }
      switch (input.kind) {
        case "create":
          return facilitiesApi.create(input.payload, requestToken);
        case "edit":
          return facilitiesApi.update(input.id, input.payload, requestToken);
        case "delete":
          return facilitiesApi.remove(input.id, requestToken);
        case "status":
          return facilitiesApi.update(
            input.id,
            { status: input.status },
            requestToken,
          );
      }
    },
    onSuccess: (_data, { input }) => {
      cache.invalidateQueries({ queryKey: ["facilities"] });
      cache.invalidateQueries({ queryKey: ["admin-stats"] });
      if (input.kind === "create") onSaved("Fasilitas berhasil didaftarkan.");
      else if (input.kind === "edit") onSaved("Perubahan fasilitas disimpan.");
      else if (input.kind === "delete") onSaved("Fasilitas dihapus.");
      else onSaved("Status fasilitas diperbarui.");
    },
    onError: (error, variables) => {
      const failedToken = extractUnauthorizedToken(
        error,
        variables.requestToken,
      );
      if (failedToken) {
        onUnauthorized(failedToken);
      } else {
        onError?.(error);
      }
    },
  });

  return bindMutationRequestToken(mutation, token);
}

export function useProductMutation({
  token,
  onSaved,
  onUnauthorized,
  onError,
}: MutationOptions) {
  const cache = useQueryClient();

  const mutation = useMutation({
    mutationFn: async ({
      input,
      requestToken,
    }: TokenBoundVariables<ProductMutationInput>): Promise<unknown> => {
      if (!requestToken) {
        throw new Error("Sesi berakhir. Silakan masuk kembali.");
      }
      switch (input.kind) {
        case "create":
          return facilitiesApi.addProduct(
            input.facilityId,
            input.payload,
            requestToken,
          );
        case "edit":
          return facilitiesApi.updateProduct(
            input.facilityId,
            input.id,
            input.payload,
            requestToken,
          );
        case "delete":
          return facilitiesApi.removeProduct(
            input.facilityId,
            input.id,
            requestToken,
          );
      }
    },
    onSuccess: () => {
      cache.invalidateQueries({ queryKey: ["facilities"] });
      onSaved("Produk diperbarui.");
    },
    onError: (error, variables) => {
      const failedToken = extractUnauthorizedToken(
        error,
        variables.requestToken,
      );
      if (failedToken) {
        onUnauthorized(failedToken);
      } else {
        onError?.(error);
      }
    },
  });

  return bindMutationRequestToken(mutation, token);
}
