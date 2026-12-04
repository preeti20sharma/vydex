/** Confirm an order (with its quote: new plan, renewal or change with credit), place it, then
 * show what happens next: paid at once, or an invoice awaiting a bank transfer. */
import CheckCircleRounded from '@mui/icons-material/CheckCircleRounded';
import ReceiptLongRounded from '@mui/icons-material/ReceiptLongRounded';
import { Button, Dialog, SkeletonText, useToast } from '@vaultstream/ui';
import { useEffect } from 'react';

import { FormAlert } from '../../components/FormAlert';
import { ExternalButton } from '../../components/ExternalButton';
import { ApiError } from '../../lib/api';
import {
  ACTION_LABEL,
  formatMoney,
  usePlaceOrder,
  useQuote,
  type OrderRequest,
  type OrderResult,
} from '../../lib/billing';

export interface PendingOrder {
  request: OrderRequest;
  label: string;
}

function Result({ result }: { result: OrderResult }) {
  const { invoice, checkout } = result;
  if (checkout.status === 'paid') {
    return (
      <div className="flex gap-3" role="status">
        <CheckCircleRounded className="text-success-strong" aria-hidden />
        <div>
          <p className="font-semibold text-text">Paid. Your order is active.</p>
          <p className="text-sm text-text-muted">
            Invoice {invoice.number} for {formatMoney(invoice.total, invoice.currency)} is in your
            transaction history.
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="grid gap-3" role="status">
      <div className="flex gap-3">
        <ReceiptLongRounded className="text-warning-strong" aria-hidden />
        <div>
          <p className="font-semibold text-text">
            Invoice {invoice.number} is awaiting payment:{' '}
            {formatMoney(invoice.total, invoice.currency)}
          </p>
          <p className="text-sm text-text-muted">
            Your order activates as soon as the payment arrives. We emailed the invoice to the
            owners and billing members.
          </p>
        </div>
      </div>
      {checkout.instructions.length ? (
        <div className="rounded-xl bg-primary-soft p-4">
          <p className="mb-1 text-sm font-semibold text-text">How to pay</p>
          <ul className="list-disc pl-5 text-sm text-text">
            {checkout.instructions.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export function OrderDialog({
  pending,
  onClose,
}: {
  pending: PendingOrder | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const quote = useQuote(pending?.request ?? null);
  const place = usePlaceOrder();
  const result = place.data;

  useEffect(() => {
    if (result?.checkout.status === 'redirect' && result.checkout.redirect_url) {
      window.location.assign(result.checkout.redirect_url);
    }
  }, [result]);

  const close = () => {
    place.reset();
    onClose();
  };
  const q = quote.data;
  const errors = [quote.error, place.error]
    .filter((e): e is ApiError => e instanceof ApiError)
    .map((e) => e.message);

  return (
    <Dialog
      open={!!pending}
      onClose={close}
      title={result ? 'Order placed' : (pending?.label ?? '')}
      description={result ? undefined : q?.summary}
      maxWidth="sm"
      actions={
        result ? (
          <>
            <ExternalButton variant="ghost" href={result.invoice.print_url}>
              Print invoice
            </ExternalButton>
            <Button onClick={close}>Done</Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button
              disabled={!q}
              loading={place.isPending}
              onClick={() =>
                pending &&
                place.mutate(pending.request, {
                  onSuccess: (r) =>
                    toast.success(
                      r.checkout.status === 'paid'
                        ? 'Payment complete.'
                        : `Invoice ${r.invoice.number} created.`,
                    ),
                })
              }
            >
              Place order
            </Button>
          </>
        )
      }
    >
      <FormAlert messages={errors} />
      {result ? (
        <Result result={result} />
      ) : quote.isPending ? (
        <SkeletonText lines={4} />
      ) : q ? (
        <div className="grid gap-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">
            {ACTION_LABEL[q.action] ?? q.action}
          </p>
          <table className="w-full text-sm">
            <caption className="sr-only">Order summary</caption>
            <tbody>
              {q.lines.map((line) => (
                <tr key={line.description} className="border-b border-border">
                  <td className="py-2 pr-4 text-text">
                    {line.description}
                    {line.quantity !== 1 ? ` × ${line.quantity}` : ''}
                  </td>
                  <td className="py-2 text-right tabular-nums">
                    {formatMoney(line.amount, q.currency)}
                  </td>
                </tr>
              ))}
              <tr>
                <td className="py-2 pr-4 text-text-muted">{q.tax_label}</td>
                <td className="py-2 text-right tabular-nums text-text-muted">
                  {formatMoney(q.tax, q.currency)}
                </td>
              </tr>
              <tr>
                <td className="py-2 pr-4 font-semibold text-text">Total</td>
                <td className="py-2 text-right font-semibold tabular-nums text-text">
                  {formatMoney(q.total, q.currency)}
                </td>
              </tr>
            </tbody>
          </table>
          <p className="text-xs text-text-muted">
            Nothing is charged automatically. You pay this invoice once; overage is never billed.
          </p>
        </div>
      ) : null}
    </Dialog>
  );
}
