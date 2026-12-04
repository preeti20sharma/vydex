/**
 * Billing data for the dashboard: the plan catalog, current subscriptions with meters, orders,
 * invoices, transactions and payment methods (`/api/app/billing/...`).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Schemas } from '@vaultstream/api-client';

import { api, unwrap } from './api';
import { keys } from './queries';

export type Catalog = Schemas['Catalog'];
export type CatalogPlan = Schemas['CatalogPlan'];
export type CatalogSection = Schemas['CatalogSection'];
export type LitePlan = Schemas['LitePlan'];
export type TopUpPack = Schemas['TopUpPack'];
export type BillingSummary = Schemas['BillingSummary'];
export type BillingSubscription = Schemas['BillingSubscription'];
export type Meter = Schemas['Meter'];
export type Overage = Schemas['Overage'];
export type OrderRequest = Schemas['OrderRequestRequest'];
export type OrderResult = Schemas['OrderResult'];
export type Quote = Schemas['Quote'];
export type Invoice = Schemas['Invoice'];
export type InvoiceDetail = Schemas['InvoiceDetail'];
export type InvoiceStatus = Schemas['InvoiceStatusEnum'];
export type Transaction = Schemas['Transaction'];
export type PaymentMethods = Schemas['PaymentMethods'];
export type Period = 'quarterly' | 'yearly';

export const billingKeys = {
  all: ['billing'] as const,
  catalog: ['billing', 'catalog'] as const,
  summary: ['billing', 'summary'] as const,
  invoices: ['billing', 'invoices'] as const,
  invoice: (id: number) => ['billing', 'invoice', id] as const,
  transactions: ['billing', 'transactions'] as const,
  methods: ['billing', 'payment-methods'] as const,
};

export function useCatalog(enabled = true) {
  return useQuery<Catalog>({
    queryKey: billingKeys.catalog,
    queryFn: () => unwrap(api.GET('/api/app/billing/catalog/')),
    enabled,
  });
}

export function useBillingSummary(enabled = true) {
  return useQuery<BillingSummary>({
    queryKey: billingKeys.summary,
    queryFn: () => unwrap(api.GET('/api/app/billing/summary/')),
    enabled,
  });
}

export function useInvoices(enabled = true) {
  return useQuery<Invoice[]>({
    queryKey: billingKeys.invoices,
    queryFn: () => unwrap(api.GET('/api/app/billing/invoices/')),
    enabled,
  });
}

export function useInvoice(id: number | null) {
  return useQuery<InvoiceDetail>({
    queryKey: billingKeys.invoice(id ?? 0),
    queryFn: () =>
      unwrap(api.GET('/api/app/billing/invoices/{id}/', { params: { path: { id: id ?? 0 } } })),
    enabled: id !== null,
  });
}

export function useTransactions(enabled = true) {
  return useQuery<Transaction[]>({
    queryKey: billingKeys.transactions,
    queryFn: () => unwrap(api.GET('/api/app/billing/transactions/')),
    enabled,
  });
}

export function usePaymentMethods(enabled = true) {
  return useQuery<PaymentMethods>({
    queryKey: billingKeys.methods,
    queryFn: () => unwrap(api.GET('/api/app/billing/payment-methods/')),
    enabled,
  });
}

export function useQuote(body: OrderRequest | null) {
  return useQuery<Quote>({
    queryKey: ['billing', 'quote', body],
    queryFn: () => unwrap(api.POST('/api/app/billing/quote/', { body: body as OrderRequest })),
    enabled: body !== null,
    staleTime: 0,
  });
}

/** Everything billing shows changes together after an order or payment, and so does /me. */
function useRefreshBilling() {
  const client = useQueryClient();
  return async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: billingKeys.all }),
      client.invalidateQueries({ queryKey: keys.me }),
      client.invalidateQueries({ queryKey: keys.team }),
    ]);
  };
}

export function usePlaceOrder() {
  const refresh = useRefreshBilling();
  return useMutation({
    mutationFn: (body: OrderRequest) => unwrap(api.POST('/api/app/billing/orders/', { body })),
    onSuccess: refresh,
  });
}

export function useCancelInvoice() {
  const refresh = useRefreshBilling();
  return useMutation({
    mutationFn: (id: number) =>
      unwrap(api.POST('/api/app/billing/invoices/{id}/cancel/', { params: { path: { id } } })),
    onSuccess: refresh,
  });
}

// ----------------------------------------------------------------------------- formatting

/** "$588" or "$12.96" in the catalog currency. */
export function formatMoney(amount: number, currency = 'USD'): string {
  const whole = Number.isInteger(amount);
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/** Plan limits as on the pricing page: GB above 1,000 become TB, null is "Custom". */
export function formatLimit(value: number | null | undefined, unit = 'GB'): string {
  if (value === null || value === undefined) return 'Custom';
  const n = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
  if (unit === 'GB')
    return value >= 1000 ? `${n.format(value / 1000)} TB` : `${n.format(value)} GB`;
  if (unit === 'hours') return `${n.format(value)} h`;
  return n.format(value);
}

export const ACTION_LABEL: Record<string, string> = {
  new: 'New plan',
  renewal: 'Renewal',
  upgrade: 'Plan change',
  topup: 'Top-up',
};

export const INVOICE_STATUS: Record<
  InvoiceStatus,
  { label: string; tone: 'success' | 'warning' | 'neutral' }
> = {
  paid: { label: 'Paid', tone: 'success' },
  open: { label: 'Awaiting payment', tone: 'warning' },
  draft: { label: 'Draft', tone: 'neutral' },
  void: { label: 'Cancelled', tone: 'neutral' },
};
