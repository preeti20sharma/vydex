/** API keys: list, create, revoke. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, unwrap, type ApiKeyLevel } from './api';

const KEY = ['api-keys'] as const;

export function useApiKeys() {
  return useQuery({
    queryKey: KEY,
    queryFn: () => unwrap(api.GET('/api/app/developers/keys/')),
  });
}

export function useCreateApiKey() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; level: ApiKeyLevel }) =>
      unwrap(api.POST('/api/app/developers/keys/', { body })),
    onSuccess: () => client.invalidateQueries({ queryKey: KEY }),
    // The result holds the secret: drop it from the cache as soon as the dialog closes.
    gcTime: 0,
  });
}

export function useRevokeApiKey() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(api.DELETE('/api/app/developers/keys/{id}/', { params: { path: { id } } })),
    onSuccess: () => client.invalidateQueries({ queryKey: KEY }),
  });
}
