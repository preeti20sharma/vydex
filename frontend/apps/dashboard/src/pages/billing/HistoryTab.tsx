/** "Transaction history": invoices (with a printable view), payments and refunds, and the payment
 * methods the provider reports. */
import CreditCardRounded from '@mui/icons-material/CreditCardRounded';
import ReceiptLongRounded from '@mui/icons-material/ReceiptLongRounded';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  DataTable,
  Dialog,
  ErrorState,
  SkeletonText,
  useToast,
  type Column,
} from '@vaultstream/ui';
import { useRef, useState } from 'react';

import { FormAlert } from '../../components/FormAlert';
import { ExternalButton } from '../../components/ExternalButton';
import { ApiError } from '../../lib/api';
import {
  ACTION_LABEL,
  INVOICE_STATUS,
  formatMoney,
  useCancelInvoice,
  useInvoice,
  useInvoices,
  usePaymentMethods,
  useTransactions,
  type Invoice,
  type Transaction,
} from '../../lib/billing';
import { formatDate } from '../../lib/format';

function InvoiceDialog({ id, onClose }: { id: number | null; onClose: () => void }) {
  const toast = useToast();
  const invoice = useInvoice(id);
  const cancel = useCancelInvoice();
  // The cancel button goes away once the invoice is cancelled: keyboard focus moves to the new
  // status so it is announced and stays inside the dialog (Escape still closes it).
  const statusRef = useRef<HTMLDivElement>(null);
  const data = invoice.data;
  return (
    <Dialog
      open={id !== null}
      onClose={() => {
        cancel.reset();
        onClose();
      }}
      title={data ? `Invoice ${data.number}` : 'Invoice'}
      description={data?.notes || undefined}
      maxWidth="sm"
      actions={
        data ? (
          <>
            {data.status === 'open' ? (
              <Button
                variant="ghost"
                loading={cancel.isPending}
                onClick={() =>
                  cancel.mutate(data.id, {
                    onSuccess: () => {
                      statusRef.current?.focus();
                      toast.info(`Invoice ${data.number} cancelled.`);
                    },
                  })
                }
              >
                Cancel invoice
              </Button>
            ) : null}
            <ExternalButton variant="outline" href={data.print_url}>
              Print or save as PDF
            </ExternalButton>
          </>
        ) : undefined
      }
    >
      <FormAlert messages={cancel.error instanceof ApiError ? [cancel.error.message] : []} />
      {invoice.isPending ? (
        <SkeletonText lines={5} />
      ) : invoice.isError || !data ? (
        <ErrorState onRetry={() => void invoice.refetch()} />
      ) : (
        <div className="grid gap-4">
          <div
            ref={statusRef}
            tabIndex={-1}
            className="flex flex-wrap items-center gap-2 text-sm text-text-muted outline-none"
          >
            <Badge
              tone={INVOICE_STATUS[data.status].tone}
              label={INVOICE_STATUS[data.status].label}
            />
            Issued {formatDate(data.issued_at)}
            {data.paid_at ? ` · paid ${formatDate(data.paid_at)}` : ''}
            {data.status === 'open' && data.due_at ? ` · due ${formatDate(data.due_at)}` : ''}
          </div>
          <table className="w-full text-sm">
            <caption className="sr-only">Invoice lines</caption>
            <tbody>
              {data.lines.map((line) => (
                <tr key={line.id} className="border-b border-border">
                  <td className="py-2 pr-4">
                    {line.description}
                    {line.quantity !== 1 ? ` × ${line.quantity}` : ''}
                  </td>
                  <td className="py-2 text-right tabular-nums">
                    {formatMoney(line.amount, data.currency)}
                  </td>
                </tr>
              ))}
              <tr>
                <td className="py-2 pr-4 text-text-muted">{data.tax_label || 'Tax'}</td>
                <td className="py-2 text-right tabular-nums text-text-muted">
                  {formatMoney(data.tax, data.currency)}
                </td>
              </tr>
              <tr>
                <td className="py-2 pr-4 font-semibold">Total</td>
                <td className="py-2 text-right font-semibold tabular-nums">
                  {formatMoney(data.total, data.currency)}
                </td>
              </tr>
            </tbody>
          </table>
          {data.instructions.length ? (
            <div className="rounded-xl bg-primary-soft p-4">
              <p className="mb-1 text-sm font-semibold">How to pay</p>
              <ul className="list-disc pl-5 text-sm">
                {data.instructions.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}

function PaymentMethodsCard() {
  const methods = usePaymentMethods();
  return (
    <Card>
      <CardHeader
        title="Payment methods"
        description={methods.data ? `Provider: ${methods.data.provider.label}` : undefined}
      />
      {methods.isPending ? (
        <SkeletonText lines={3} />
      ) : methods.isError || !methods.data ? (
        <ErrorState onRetry={() => void methods.refetch()} />
      ) : (
        <div className="grid gap-4">
          {methods.data.methods.length ? (
            methods.data.methods.map((m) => (
              <div key={m.label} className="rounded-xl border border-border p-4">
                <p className="flex items-center gap-2 font-semibold text-text">
                  <CreditCardRounded fontSize="small" aria-hidden />
                  {m.label}
                  {m.is_default ? <Badge tone="primary" label="Default" /> : null}
                </p>
                {m.details.length ? (
                  <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                    {m.details.map((d) => (
                      <div key={`${d.label}${d.value}`} className="contents">
                        <dt className="text-text-muted">{d.label}</dt>
                        <dd className="font-mono text-text">{d.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
                {m.instructions ? (
                  <p className="mt-2 text-sm text-text-muted">{m.instructions}</p>
                ) : null}
              </div>
            ))
          ) : (
            <p className="text-sm text-text-muted">No saved payment methods.</p>
          )}
          <p className="text-xs text-text-muted">{methods.data.note}</p>
        </div>
      )}
    </Card>
  );
}

export function HistoryTab() {
  const invoices = useInvoices();
  const transactions = useTransactions();
  const [open, setOpen] = useState<number | null>(null);

  const invoiceColumns: Column<Invoice>[] = [
    {
      key: 'number',
      header: 'Invoice',
      render: (i) => <span className="font-mono text-sm font-semibold text-text">{i.number}</span>,
    },
    { key: 'date', header: 'Issued', width: 130, render: (i) => formatDate(i.issued_at) },
    {
      key: 'what',
      header: 'Description',
      render: (i) => (
        <span>
          {i.description}
          {i.action ? (
            <span className="block text-xs text-text-muted">{ACTION_LABEL[i.action] ?? ''}</span>
          ) : null}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      width: 170,
      render: (i) => (
        <Badge tone={INVOICE_STATUS[i.status].tone} label={INVOICE_STATUS[i.status].label} />
      ),
    },
    {
      key: 'total',
      header: 'Total',
      align: 'right',
      width: 110,
      render: (i) => <span className="tabular-nums">{formatMoney(i.total, i.currency)}</span>,
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      width: 170,
      render: (i) => (
        <span className="flex justify-end gap-1">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setOpen(i.id)}
            aria-label={`View ${i.number}`}
          >
            View
          </Button>
          <ExternalButton
            size="sm"
            variant="ghost"
            href={i.print_url}
            aria-label={`Print ${i.number}`}
          >
            Print
          </ExternalButton>
        </span>
      ),
    },
  ];

  const transactionColumns: Column<Transaction>[] = [
    { key: 'date', header: 'Date', width: 130, render: (t) => formatDate(t.created_at) },
    {
      key: 'what',
      header: 'Description',
      render: (t) => (
        <span>
          {t.kind === 'refund' ? 'Refund: ' : ''}
          {t.description}
          <span className="block text-xs text-text-muted">
            {t.invoice_number}
            {t.method ? ` · ${t.method}` : ''}
            {t.reference ? ` · ${t.reference}` : ''}
          </span>
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      width: 120,
      render: (t) => (
        <Badge
          tone={t.status === 'succeeded' ? 'success' : t.status === 'failed' ? 'danger' : 'neutral'}
          label={t.status.charAt(0).toUpperCase() + t.status.slice(1)}
        />
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      width: 120,
      render: (t) => (
        <span className="tabular-nums">
          {t.kind === 'refund' ? '−' : ''}
          {formatMoney(t.amount, t.currency)}
        </span>
      ),
    },
  ];

  return (
    <div className="grid gap-6">
      <Card padding="none" className="overflow-hidden">
        <div className="px-6 pt-5">
          <CardHeader
            title="Invoices"
            description="Every order raises an invoice. Open one to see how to pay, or print it."
          />
        </div>
        <DataTable
          caption="Invoices"
          columns={invoiceColumns}
          rows={invoices.data}
          loading={invoices.isPending}
          error={invoices.isError}
          onRetry={() => void invoices.refetch()}
          getRowId={(i) => String(i.id)}
          empty={{
            title: 'No invoices yet',
            description: 'Buy a plan or a top-up pack and its invoice appears here.',
            icon: <ReceiptLongRounded />,
            compact: true,
          }}
        />
      </Card>

      <Card padding="none" className="overflow-hidden">
        <div className="px-6 pt-5">
          <CardHeader title="Transactions" description="Payments received and refunds." />
        </div>
        <DataTable
          caption="Transactions"
          columns={transactionColumns}
          rows={transactions.data}
          loading={transactions.isPending}
          error={transactions.isError}
          onRetry={() => void transactions.refetch()}
          getRowId={(t) => String(t.id)}
          empty={{
            title: 'No payments yet',
            description: 'Payments show here once an invoice is paid.',
            compact: true,
          }}
        />
      </Card>

      <PaymentMethodsCard />
      <InvoiceDialog id={open} onClose={() => setOpen(null)} />
    </div>
  );
}
