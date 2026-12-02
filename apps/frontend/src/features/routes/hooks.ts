"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  bindMutationRequestToken,
  buildScopedQueryKey,
  type TokenBoundVariables,
} from "~/features/auth/utils/session-query";
import { routesApi, type TrackNodeInput } from "./api";

export function useRouteGraph(
  destinationId: string | undefined,
  token: string | null | undefined,
  enabled: boolean,
) {
  const requestToken = token?.trim() || undefined;
  return useQuery({
    queryKey: buildScopedQueryKey(["route-graph"], requestToken, destinationId),
    queryFn: ({ signal }) => routesApi.graph(destinationId!, requestToken, signal),
    enabled: enabled && Boolean(destinationId),
    retry: false,
  });
}

export function useRouteProfile(
  routeId: string | null,
  token: string | null | undefined,
  enabled: boolean,
) {
  const requestToken = token?.trim() || undefined;
  return useQuery({
    queryKey: buildScopedQueryKey(["route-profile"], requestToken, routeId),
    queryFn: ({ signal }) => routesApi.profile(routeId!, requestToken, signal),
    enabled: enabled && Boolean(routeId),
    retry: false,
  });
}

/** One place to invalidate the graph after any mutation. */
export function useRouteMutations(
  destinationId: string,
  token: string | null | undefined,
) {
  const cache = useQueryClient();
  const invalidate = () => {
    cache.invalidateQueries({ queryKey: ["route-graph"] });
    cache.invalidateQueries({ queryKey: ["route-profile"] });
  };
  const requireToken = (requestToken: string | undefined): string => {
    if (!requestToken) {
      throw new Error("Sesi berakhir. Silakan masuk kembali.");
    }
    return requestToken;
  };

  const createNode = useMutation({
    mutationFn: ({ input, requestToken }: TokenBoundVariables<TrackNodeInput>) =>
      routesApi.createNode(destinationId, input, requireToken(requestToken)),
    onSuccess: invalidate,
  });

  const updateNode = useMutation({
    mutationFn: ({
      input,
      requestToken,
    }: TokenBoundVariables<{ id: string; body: Partial<TrackNodeInput> }>) =>
      routesApi.updateNode(input.id, input.body, requireToken(requestToken)),
    onSuccess: invalidate,
  });

  const deleteNode = useMutation({
    mutationFn: ({ input, requestToken }: TokenBoundVariables<string>) =>
      routesApi.deleteNode(input, requireToken(requestToken)),
    onSuccess: invalidate,
  });

  const createSegment = useMutation({
    mutationFn: ({
      input,
      requestToken,
    }: TokenBoundVariables<{ fromNodeId: string; toNodeId: string }>) =>
      routesApi.createSegment(destinationId, input, requireToken(requestToken)),
    onSuccess: invalidate,
  });

  const updateSegment = useMutation({
    mutationFn: ({
      input,
      requestToken,
    }: TokenBoundVariables<{ id: string; body: Record<string, unknown> }>) =>
      routesApi.updateSegment(input.id, input.body, requireToken(requestToken)),
    onSuccess: invalidate,
  });

  const deleteSegment = useMutation({
    mutationFn: ({ input, requestToken }: TokenBoundVariables<string>) =>
      routesApi.deleteSegment(input, requireToken(requestToken)),
    onSuccess: invalidate,
  });

  const createRoute = useMutation({
    mutationFn: ({
      input,
      requestToken,
    }: TokenBoundVariables<Record<string, unknown>>) =>
      routesApi.createRoute(destinationId, input, requireToken(requestToken)),
    onSuccess: invalidate,
  });

  const updateRoute = useMutation({
    mutationFn: ({
      input,
      requestToken,
    }: TokenBoundVariables<{ id: string; body: Record<string, unknown> }>) =>
      routesApi.updateRoute(input.id, input.body, requireToken(requestToken)),
    onSuccess: invalidate,
  });

  const deleteRoute = useMutation({
    mutationFn: ({ input, requestToken }: TokenBoundVariables<string>) =>
      routesApi.deleteRoute(input, requireToken(requestToken)),
    onSuccess: invalidate,
  });

  return {
    createNode: bindMutationRequestToken(createNode, token),
    updateNode: bindMutationRequestToken(updateNode, token),
    deleteNode: bindMutationRequestToken(deleteNode, token),
    createSegment: bindMutationRequestToken(createSegment, token),
    updateSegment: bindMutationRequestToken(updateSegment, token),
    deleteSegment: bindMutationRequestToken(deleteSegment, token),
    createRoute: bindMutationRequestToken(createRoute, token),
    updateRoute: bindMutationRequestToken(updateRoute, token),
    deleteRoute: bindMutationRequestToken(deleteRoute, token),
  };
}
