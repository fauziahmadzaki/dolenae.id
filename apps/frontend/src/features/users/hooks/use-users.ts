"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  bindMutationRequestToken,
  buildScopedQueryKey,
  extractUnauthorizedToken,
  type TokenBoundVariables,
} from "~/features/auth/utils/session-query";
import { usersApi, type UserListQuery } from "../api/users";

export function useUsers(
  query: UserListQuery,
  token: string | null | undefined,
  enabled: boolean,
) {
  const requestToken = token?.trim() || undefined;
  return useQuery({
    queryKey: buildScopedQueryKey(["users"], requestToken, query),
    queryFn: ({ signal }) => usersApi.list(query, requestToken, signal),
    enabled,
    retry: false,
  });
}

export function useUser(
  id: string | undefined,
  token: string | null | undefined,
  enabled: boolean,
) {
  const requestToken = token?.trim() || undefined;
  return useQuery({
    queryKey: buildScopedQueryKey(["user"], requestToken, id),
    queryFn: ({ signal }) => usersApi.get(id!, requestToken, signal),
    enabled: enabled && Boolean(id),
    retry: false,
  });
}

export type UserMutationInput =
  | { kind: "create"; payload: unknown }
  | { kind: "edit"; id: string; payload: unknown }
  | { kind: "delete"; id: string };

interface MutationOptions {
  token?: string;
  onSaved: () => void;
  onUnauthorized: (failedToken?: string) => void;
}

export function useUserMutation({
  token,
  onSaved,
  onUnauthorized,
}: MutationOptions) {
  const cache = useQueryClient();

  const mutation = useMutation({
    mutationFn: async ({
      input,
      requestToken,
    }: TokenBoundVariables<UserMutationInput>): Promise<unknown> => {
      if (!requestToken) {
        throw new Error("Sesi berakhir. Silakan masuk kembali.");
      }
      switch (input.kind) {
        case "create":
          return usersApi.create(input.payload, requestToken);
        case "edit":
          return usersApi.update(input.id, input.payload, requestToken);
        case "delete":
          return usersApi.remove(input.id, requestToken);
      }
    },
    onSuccess: () => {
      cache.invalidateQueries({ queryKey: ["users"] });
      onSaved();
    },
    onError: (error, variables) => {
      const failedToken = extractUnauthorizedToken(
        error,
        variables.requestToken,
      );
      if (failedToken) {
        onUnauthorized(failedToken);
      }
    },
  });

  return bindMutationRequestToken(mutation, token);
}
