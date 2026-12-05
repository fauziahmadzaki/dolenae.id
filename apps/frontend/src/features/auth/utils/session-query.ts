import type {
  MutateOptions,
  QueryClient,
  UseMutationResult,
} from "@tanstack/react-query";
import { ApiError } from "~/lib/api/types";

const sessionScopeIds = new Map<string, string>();
let nextSessionScopeSeq = 0;

/**
 * Maps each distinct non-empty bearer token to an opaque monotonic scope ID
 * (`s1`, `s2`, ...) so TanStack Query keys isolate sessions without storing
 * raw JWTs in query keys.
 */
export function getSessionScopeId(token: string | null | undefined): string {
  const normalized = token?.trim() ?? "";
  if (!normalized) return "anon";
  const existing = sessionScopeIds.get(normalized);
  if (existing) return existing;
  nextSessionScopeSeq += 1;
  const scopeId = `s${nextSessionScopeSeq}`;
  sessionScopeIds.set(normalized, scopeId);
  return scopeId;
}

export function buildScopedQueryKey<
  const TBase extends readonly unknown[],
  const TRest extends readonly unknown[],
>(base: TBase, token: string | null | undefined, ...rest: TRest) {
  return [...base, getSessionScopeId(token), ...rest] as const;
}

export function removeScopedSessionQueries(
  client: Pick<QueryClient, "removeQueries">,
  baseKeys: readonly (readonly unknown[])[],
  failedToken: string | null | undefined,
): void {
  const normalized = failedToken?.trim() ?? "";
  if (!normalized) return;
  for (const baseKey of baseKeys) {
    client.removeQueries({
      queryKey: buildScopedQueryKey(baseKey, normalized),
    });
  }
}

export function extractUnauthorizedToken(
  error: unknown,
  fallbackRequestToken?: string | null,
): string | undefined {
  if (error instanceof ApiError && error.status === 401) {
    return error.requestToken?.trim() || fallbackRequestToken?.trim() || undefined;
  }
  if ((error as { status?: number } | null | undefined)?.status === 401) {
    return fallbackRequestToken?.trim() || undefined;
  }
  return undefined;
}

export type TokenBoundVariables<TInput> = {
  input: TInput;
  requestToken: string | undefined;
};

export function withBoundRequestToken<TInput>(
  input: TInput,
  token: string | null | undefined,
): TokenBoundVariables<TInput> {
  return {
    input,
    requestToken: token?.trim() || undefined,
  };
}

export function bindMutationRequestToken<TData, TError, TInput, TContext>(
  mutation: UseMutationResult<TData, TError, TokenBoundVariables<TInput>, TContext>,
  token: string | null | undefined,
) {
  return {
    ...mutation,
    mutate: (
      input: TInput,
      options?: MutateOptions<TData, TError, TokenBoundVariables<TInput>, TContext>,
    ) => mutation.mutate(withBoundRequestToken(input, token), options),
    mutateAsync: (
      input: TInput,
      options?: MutateOptions<TData, TError, TokenBoundVariables<TInput>, TContext>,
    ) => mutation.mutateAsync(withBoundRequestToken(input, token), options),
  };
}
