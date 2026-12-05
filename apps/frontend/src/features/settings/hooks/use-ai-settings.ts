"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  bindMutationRequestToken,
  buildScopedQueryKey,
  type TokenBoundVariables,
} from "~/features/auth/utils/session-query";
import { aiSettingsApi } from "../api/ai-settings";

export function useAiSettings(token: string | null | undefined, enabled: boolean) {
  const requestToken = token?.trim() || undefined;
  return useQuery({
    queryKey: buildScopedQueryKey(["admin", "ai-settings"], requestToken),
    queryFn: () => aiSettingsApi.get(requestToken),
    enabled: enabled && Boolean(requestToken),
    retry: false,
  });
}

export function useUpdateAiSettings(
  token: string | null | undefined,
  onSaved: () => void,
) {
  const cache = useQueryClient();
  const mutation = useMutation({
    mutationFn: ({
      input,
      requestToken,
    }: TokenBoundVariables<{ apiKey?: string; model?: string }>) => {
      if (!requestToken) {
        throw new Error("Sesi berakhir. Silakan masuk kembali.");
      }
      return aiSettingsApi.update(requestToken, input);
    },
    onSuccess: () => {
      cache.invalidateQueries({ queryKey: ["admin", "ai-settings"] });
      onSaved();
    },
  });
  return bindMutationRequestToken(mutation, token);
}

export function useGeminiModels(token: string | null | undefined) {
  const mutation = useMutation({
    mutationFn: ({ requestToken }: TokenBoundVariables<void>) => {
      if (!requestToken) {
        throw new Error("Sesi berakhir. Silakan masuk kembali.");
      }
      return aiSettingsApi.models(requestToken);
    },
  });
  return bindMutationRequestToken(mutation, token);
}

export function useTestAi(token: string | null | undefined) {
  const mutation = useMutation({
    mutationFn: ({
      input,
      requestToken,
    }: TokenBoundVariables<string | undefined>) => {
      if (!requestToken) {
        throw new Error("Sesi berakhir. Silakan masuk kembali.");
      }
      return aiSettingsApi.test(requestToken, input);
    },
  });
  return bindMutationRequestToken(mutation, token);
}
