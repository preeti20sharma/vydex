import Alert from '@mui/material/Alert';

import { ButtonLink } from '../components/ButtonLink';
import type { Me } from '../lib/api';
import { can } from '../lib/permissions';

/** Trial countdown, an ended trial or plan, a plan about to end, or no plan at all. */
function PlanStatus({ me }: { me: Me }) {
  const sub = me.active?.subscription;
  const billing = can(me, 'manage_billing');
  const action = billing ? (
    <ButtonLink to="/billing" size="sm" variant="outline">
      {sub?.is_trial ? 'See plans' : 'Renew'}
    </ButtonLink>
  ) : undefined;

  if (!sub) {
    return (
      <Alert severity="info" className="rounded-none" action={action}>
        This organization has no plan yet. The free trial comes with your first organization only.
      </Alert>
    );
  }
  const date = new Date(sub.expires_at).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
  });
  if (!sub.is_current) {
    return (
      <Alert severity="warning" className="rounded-none" action={action}>
        {sub.is_trial ? 'Your free trial' : 'Your plan'} ended on {date}. Videos stop playing until
        you choose a plan.
        {billing ? '' : ' Ask an owner or billing member to renew it.'}
      </Alert>
    );
  }
  if (sub.is_trial) {
    return (
      <Alert
        severity={sub.days_left <= 5 ? 'warning' : 'info'}
        className="rounded-none"
        action={action}
      >
        Free trial: {sub.days_left} {sub.days_left === 1 ? 'day' : 'days'} left (until {date}).{' '}
        {sub.bandwidth_gb} GB of bandwidth
        {sub.max_videos ? ` and up to ${sub.max_videos} videos` : ''}. Every feature except
        FairPlay.
      </Alert>
    );
  }
  if (sub.days_left <= 7) {
    return (
      <Alert severity="warning" className="rounded-none" action={action}>
        Your plan ends in {sub.days_left} {sub.days_left === 1 ? 'day' : 'days'} (on {date}). Videos
        stop playing when it ends.
        {billing ? '' : ' Ask an owner or billing member to renew it.'}
      </Alert>
    );
  }
  return null;
}

/** Usage warnings raised this month (80 % and 100 % of an allowance), then the plan status. */
export function PlanBanner({ me }: { me: Me }) {
  const warnings = me.active?.usage?.warnings ?? [];
  const billing = can(me, 'manage_billing');
  return (
    <>
      {warnings.map((w) => (
        <Alert
          key={`${w.metric}-${w.threshold}`}
          severity={w.level === 'exceeded' ? 'error' : 'warning'}
          className="rounded-none"
          action={
            billing ? (
              <ButtonLink to="/billing" size="sm" variant="outline">
                Add a top-up
              </ButtonLink>
            ) : undefined
          }
        >
          {w.message}
        </Alert>
      ))}
      <PlanStatus me={me} />
    </>
  );
}
