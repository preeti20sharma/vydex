/**
 * What a plan doesn't include: the made-up sample the API sends, blurred and inert, under an
 * upgrade prompt that links to Billing.
 */
import LockRounded from '@mui/icons-material/LockRounded';
import { Badge } from '@vaultstream/ui';
import type { ReactNode } from 'react';

import { featureLabel, type RequiredPlan } from '../lib/analytics';
import { ButtonLink } from './ButtonLink';

export function GatedSample({
  feature,
  plan,
  children,
}: {
  feature: string | null | undefined;
  plan: RequiredPlan | null | undefined;
  children: ReactNode;
}) {
  const label = featureLabel(feature);
  return (
    <div className="relative">
      <div
        aria-hidden
        inert
        className="pointer-events-none select-none opacity-70 blur-[3px]"
        data-testid="gated-sample"
      >
        {children}
      </div>
      <div className="absolute inset-0 flex items-start justify-center p-4 pt-10">
        <section
          aria-label="Upgrade to unlock"
          className="grid max-w-md justify-items-center gap-3 rounded-2xl border border-border bg-card p-6 text-center shadow-lg"
        >
          <span
            aria-hidden
            className="inline-flex size-11 items-center justify-center rounded-2xl bg-primary-soft text-primary"
          >
            <LockRounded />
          </span>
          <Badge tone="accent" label="Sample data" />
          <h3 className="font-heading text-lg font-bold text-text">
            {label} {plan ? `comes with the ${plan.name} plan` : 'is not in your plan'}
          </h3>
          <p className="text-sm text-text-muted">
            What you see behind this note is made-up sample data. Upgrade to see your own viewers’
            numbers here.
          </p>
          <ButtonLink to="/billing" size="sm">
            {plan ? `Upgrade to ${plan.name}` : 'See plans'}
          </ButtonLink>
        </section>
      </div>
    </div>
  );
}
