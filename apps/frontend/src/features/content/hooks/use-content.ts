"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  bindMutationRequestToken,
  buildScopedQueryKey,
  extractUnauthorizedToken,
  type TokenBoundVariables,
} from "~/features/auth/utils/session-query";
import {
  contentsApi,
  galleryApi,
  type ContentListQuery,
  type ContentPayload,
  type GalleryListQuery,
} from "../api";

const CONTENTS_KEY = "admin-contents";
export const GALLERY_KEY = "admin-gallery";

export function useAdminContents(
  query: ContentListQuery,
  token: string | null | undefined,
  enabled: boolean,
) {
  const requestToken = token?.trim() || undefined;
  return useQuery({
    queryKey: buildScopedQueryKey([CONTENTS_KEY], requestToken, query),
    queryFn: ({ signal }) =>
      contentsApi.list(query, requestToken, signal),
    enabled,
    retry: false,
  });
}

export function useAdminGallery(
  query: GalleryListQuery,
  token: string | null | undefined,
  enabled: boolean,
) {
  const requestToken = token?.trim() || undefined;
  return useQuery({
    queryKey: buildScopedQueryKey([GALLERY_KEY], requestToken, query),
    queryFn: ({ signal }) => galleryApi.list(query, requestToken, signal),
    enabled,
    retry: false,
  });
}

interface MutationHooks {
  token?: string;
  onSaved: (message: string) => void;
  onUnauthorized: (failedToken?: string) => void;
  onError: (error: unknown) => void;
}

/** Create/update/delete an article and refresh the admin table. */
export function useContentMutation({
  token,
  onSaved,
  onUnauthorized,
  onError,
}: MutationHooks) {
  const client = useQueryClient();

  const invalidate = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: [CONTENTS_KEY] }),
      client.invalidateQueries({ queryKey: ["public-contents"] }),
    ]);

  const handleError = <TInput,>(
    error: unknown,
    variables: TokenBoundVariables<TInput>,
  ) => {
    const failedToken = extractUnauthorizedToken(error, variables.requestToken);
    if (failedToken) {
      onUnauthorized(failedToken);
    } else {
      onError(error);
    }
  };

  const create = useMutation({
    mutationFn: ({
      input,
      requestToken,
    }: TokenBoundVariables<ContentPayload>) => {
      if (!requestToken) {
        throw new Error("Sesi berakhir. Silakan masuk kembali.");
      }
      return contentsApi
        .create(input, requestToken)
        .then((result) => result.data);
    },
    onSuccess: async (content) => {
      await invalidate();
      onSaved(`Konten "${content.title}" disimpan`);
    },
    onError: handleError,
  });

  const update = useMutation({
    mutationFn: ({
      input,
      requestToken,
    }: TokenBoundVariables<{ id: string; payload: Partial<ContentPayload> }>) => {
      if (!requestToken) {
        throw new Error("Sesi berakhir. Silakan masuk kembali.");
      }
      return contentsApi
        .update(input.id, input.payload, requestToken)
        .then((result) => result.data);
    },
    onSuccess: async (content) => {
      await invalidate();
      onSaved(`Konten "${content.title}" diperbarui`);
    },
    onError: handleError,
  });

  const remove = useMutation({
    mutationFn: ({ input, requestToken }: TokenBoundVariables<string>) => {
      if (!requestToken) {
        throw new Error("Sesi berakhir. Silakan masuk kembali.");
      }
      return contentsApi
        .remove(input, requestToken)
        .then((result) => result.data);
    },
    onSuccess: async () => {
      await invalidate();
      onSaved("Konten dihapus");
    },
    onError: handleError,
  });

  return {
    create: bindMutationRequestToken(create, token),
    update: bindMutationRequestToken(update, token),
    remove: bindMutationRequestToken(remove, token),
  };
}

/** Register/rename/delete a gallery photo and refresh the grid. */
export function useGalleryMutation({
  token,
  onSaved,
  onUnauthorized,
  onError,
}: MutationHooks) {
  const client = useQueryClient();

  const invalidate = () => client.invalidateQueries({ queryKey: [GALLERY_KEY] });

  const handleError = <TInput,>(
    error: unknown,
    variables: TokenBoundVariables<TInput>,
  ) => {
    const failedToken = extractUnauthorizedToken(error, variables.requestToken);
    if (failedToken) {
      onUnauthorized(failedToken);
    } else {
      onError(error);
    }
  };

  const create = useMutation({
    mutationFn: ({
      input,
      requestToken,
    }: TokenBoundVariables<{
      url: string;
      key: string;
      name: string;
      mime: string;
      size: number;
      region?: string | null;
    }>) => {
      if (!requestToken) {
        throw new Error("Sesi berakhir. Silakan masuk kembali.");
      }
      return galleryApi
        .create(input, requestToken)
        .then((result) => result.data);
    },
    onSuccess: async () => {
      await invalidate();
      onSaved("Foto ditambahkan ke galeri");
    },
    onError: handleError,
  });

  const update = useMutation({
    mutationFn: ({
      input,
      requestToken,
    }: TokenBoundVariables<{
      id: string;
      payload: { name?: string; region?: string | null };
    }>) => {
      if (!requestToken) {
        throw new Error("Sesi berakhir. Silakan masuk kembali.");
      }
      return galleryApi
        .update(input.id, input.payload, requestToken)
        .then((result) => result.data);
    },
    onSuccess: async () => {
      await invalidate();
      onSaved("Foto diperbarui");
    },
    onError: handleError,
  });

  const remove = useMutation({
    mutationFn: ({ input, requestToken }: TokenBoundVariables<string>) => {
      if (!requestToken) {
        throw new Error("Sesi berakhir. Silakan masuk kembali.");
      }
      return galleryApi
        .remove(input, requestToken)
        .then((result) => result.data);
    },
    onSuccess: async () => {
      await invalidate();
      onSaved("Foto dihapus");
    },
    onError: handleError,
  });

  return {
    create: bindMutationRequestToken(create, token),
    update: bindMutationRequestToken(update, token),
    remove: bindMutationRequestToken(remove, token),
  };
}
