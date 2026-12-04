/** Support tickets and the Support page's settings (`/api/app/support/...`). */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Schemas } from '@vaultstream/api-client';

import { api, unwrap } from './api';

export type SupportInfo = Schemas['SupportInfo'];
export type Ticket = Schemas['Ticket'];
export type TicketDetail = Schemas['TicketDetail'];
export type TicketStatus = Schemas['TicketStatusEnum'];
export type NewTicket = Schemas['CreateTicketRequest'];

export const supportKeys = {
  info: ['support', 'info'] as const,
  tickets: ['support', 'tickets'] as const,
  ticket: (id: number) => ['support', 'ticket', id] as const,
};

export const TICKET_STATUS: Record<
  TicketStatus,
  { label: string; tone: 'primary' | 'warning' | 'success' }
> = {
  open: { label: 'Open', tone: 'primary' },
  answered: { label: 'Awaiting your reply', tone: 'warning' },
  resolved: { label: 'Resolved', tone: 'success' },
};

export function useSupportInfo() {
  return useQuery<SupportInfo>({
    queryKey: supportKeys.info,
    queryFn: () => unwrap(api.GET('/api/app/support/')),
    staleTime: Infinity,
  });
}

export function useTickets() {
  return useQuery<Ticket[]>({
    queryKey: supportKeys.tickets,
    queryFn: () => unwrap(api.GET('/api/app/support/tickets/')),
  });
}

export function useTicket(id: number | null) {
  return useQuery<TicketDetail>({
    queryKey: supportKeys.ticket(id ?? 0),
    queryFn: () =>
      unwrap(api.GET('/api/app/support/tickets/{id}/', { params: { path: { id: id ?? 0 } } })),
    enabled: id !== null,
  });
}

function useStore() {
  const client = useQueryClient();
  return async (ticket: TicketDetail) => {
    client.setQueryData(supportKeys.ticket(ticket.id), ticket);
    await client.invalidateQueries({ queryKey: supportKeys.tickets });
  };
}

export function useOpenTicket() {
  const store = useStore();
  return useMutation({
    mutationFn: (body: NewTicket) => unwrap(api.POST('/api/app/support/tickets/', { body })),
    onSuccess: store,
  });
}

export function useReply(id: number) {
  const store = useStore();
  return useMutation({
    mutationFn: (message: string) =>
      unwrap(
        api.POST('/api/app/support/tickets/{id}/messages/', {
          params: { path: { id } },
          body: { message },
        }),
      ),
    onSuccess: store,
  });
}

export function useResolve(id: number) {
  const store = useStore();
  return useMutation({
    mutationFn: () =>
      unwrap(api.POST('/api/app/support/tickets/{id}/resolve/', { params: { path: { id } } })),
    onSuccess: store,
  });
}
