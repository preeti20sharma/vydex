/** Small pieces the Live pages share: status and sample badges, plan gates and upgrade hints. */
import LiveTvRounded from '@mui/icons-material/LiveTvRounded';
import LockRounded from '@mui/icons-material/LockRounded';
import { Badge, Card, ErrorState, Skeleton } from '@vaultstream/ui';
import type { ReactNode } from 'react';
import { Link } from 'react-router';

import { ButtonLink } from '../../components/ButtonLink';
import { PageHeader } from '../../components/PageHeader';
import { ApiError } from '../../lib/api';
import {
  FEATURE_LABEL,
  STATUS_LABEL,
  STATUS_TONE,
  useLiveAccess,
  type LiveAccess,
  type LiveFeatures,
  type LiveStatus,
} from '../../lib/live';

export function StatusBadge({ status }: { status: LiveStatus }) {
  return (
    <Badge
      tone={STATUS_TONE[status]}
      label={
        status === 'live' ? (
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-2 animate-pulse rounded-full bg-current" />
            {STATUS_LABEL[status]}
          </span>
        ) : (
          STATUS_LABEL[status]
        )
      }
    />
  );
}

export function SampleBadge() {
  return <Badge tone="accent" label="Sample" />;
}

/** The page-level gate: no live plan (402 `live_unavailable` or `allowed: false`). */
export function UpgradeCard({ access }: { access?: LiveAccess }) {
  const plan = access?.required_plan;
  return (
    <Card className="mx-auto max-w-xl text-center">
      <section aria-label="Upgrade to go live" className="grid justify-items-center gap-3">
        <span
          aria-hidden
          className="inline-flex size-12 items-center justify-center rounded-2xl bg-primary-soft text-primary"
        >
          <LiveTvRounded />
        </span>
        <h2 className="font-heading text-h3 text-text">Live streaming isn’t in your plan</h2>
        <p className="text-sm text-text-muted">
          Live plans add encrypted live streams with domain restriction, chat, polls and quizzes,
          DVR, and recordings that become protected videos in your library.
        </p>
        <ButtonLink to="/billing">{plan ? `Upgrade to ${plan.name}` : 'See live plans'}</ButtonLink>
      </section>
    </Card>
  );
}

/** A note next to a control the plan doesn't include. */
export function FeatureHint({
  feature,
  access,
}: {
  feature: keyof LiveFeatures;
  access: LiveAccess | undefined;
}) {
  if (!access || access.features[feature]) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-xs text-text-muted">
      <LockRounded sx={{ fontSize: 14 }} aria-hidden />
      {FEATURE_LABEL[feature]} needs a higher live plan.{' '}
      <Link to="/billing" className="font-semibold text-primary hover:underline">
        Upgrade
      </Link>
    </span>
  );
}

/**
 * Loads plan access, then renders the page, the upgrade card, or the loading and error states.
 */
export function LiveGate({
  title,
  lede,
  children,
}: {
  title: string;
  lede?: ReactNode;
  children: (access: LiveAccess) => ReactNode;
}) {
  const access = useLiveAccess();
  if (access.isPending) {
    return (
      <>
        <PageHeader title={title} lede={lede} />
        <Skeleton variant="rounded" height={320} />
      </>
    );
  }
  const refused = access.error instanceof ApiError && access.error.code === 'live_unavailable';
  if (refused || (access.data && !access.data.allowed)) {
    return (
      <>
        <PageHeader title={title} lede={lede} />
        <UpgradeCard access={access.data} />
      </>
    );
  }
  if (access.isError || !access.data) {
    return (
      <>
        <PageHeader title={title} lede={lede} />
        <ErrorState description={access.error?.message} onRetry={() => void access.refetch()} />
      </>
    );
  }
  return <>{children(access.data)}</>;
}
