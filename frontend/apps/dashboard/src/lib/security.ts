/** Registered websites: the only pages that may show this organization's videos. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, unwrap } from './api';

const KEY = ['registered-sites'] as const;

export function useRegisteredSites() {
  return useQuery({
    queryKey: KEY,
    queryFn: async () => (await unwrap(api.GET('/api/app/security/sites/'))).domains,
  });
}

export function useSaveRegisteredSites() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (domains: string[]) =>
      (await unwrap(api.PUT('/api/app/security/sites/', { body: { domains } }))).domains,
    onSuccess: (domains) => client.setQueryData(KEY, domains),
  });
}

/** Websites typed one per line or separated with commas, without blanks and repeats. */
export function splitSites(text: string): string[] {
  const sites = text.split(/[\n,]/).map((s) => s.trim());
  return [...new Set(sites.filter(Boolean))];
}
