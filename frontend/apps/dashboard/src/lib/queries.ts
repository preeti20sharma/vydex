import { QueryClient, useQuery } from '@tanstack/react-query';

import { api, ApiError, unwrap, type Me, type Team } from './api';
import { authApi } from './auth';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: (count, error) =>
        count < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
    },
  },
});

export const keys = {
  session: ['session'] as const,
  me: ['me'] as const,
  team: ['team'] as const,
  authenticators: ['authenticators'] as const,
  config: ['auth-config'] as const,
};

/** Signed-in state from allauth: `authenticated` false also covers pending flows. */
export function useSession() {
  return useQuery({
    queryKey: keys.session,
    queryFn: async () => {
      const response = await authApi.session();
      if (response.status === 0)
        throw new ApiError(0, 'network', response.errors?.[0]?.message ?? '');
      return { authenticated: response.status === 200, response };
    },
    staleTime: 60_000,
  });
}

export function useMe(enabled = true) {
  return useQuery<Me>({
    queryKey: keys.me,
    queryFn: () => unwrap(api.GET('/api/app/me/')),
    enabled,
  });
}

export function useTeam() {
  return useQuery<Team>({ queryKey: keys.team, queryFn: () => unwrap(api.GET('/api/app/team/')) });
}

export function useAuthConfig() {
  return useQuery({
    queryKey: keys.config,
    queryFn: async () => (await authApi.config()).data ?? null,
    staleTime: Infinity,
  });
}

/** After sign-in, sign-out or an org switch everything user-specific is stale. */
export async function resetUserData() {
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== keys.config[0] });
  await queryClient.invalidateQueries({ queryKey: keys.session });
}
