/** One viewer's sessions, findings and the team's actions, newest first, with the actions. */
import BlockRounded from '@mui/icons-material/BlockRounded';
import FlagRounded from '@mui/icons-material/FlagRounded';
import GavelRounded from '@mui/icons-material/GavelRounded';
import PlayCircleRounded from '@mui/icons-material/PlayCircleRounded';
import ReportRounded from '@mui/icons-material/ReportRounded';
import { Badge, Button, Drawer, EmptyState, ErrorState, SkeletonText } from '@vaultstream/ui';
import type { ReactNode } from 'react';

import { useTimeline, type BlockedEntity, type TimelineItem } from '../../lib/analytics';
import { countryName, formatDateTime } from '../../lib/format';
import type { BlockTarget } from './actions';
import { PRIORITY, viewerLabel } from './helpers';

const KIND_ICON: Record<TimelineItem['kind'], ReactNode> = {
  finding: <ReportRounded fontSize="small" />,
  session: <PlayCircleRounded fontSize="small" />,
  action: <GavelRounded fontSize="small" />,
};

function Detail({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) {
  if (children === '' || children == null) return null;
  return (
    <div className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-2">
      <dt className="text-text-muted">{label}</dt>
      <dd className={`m-0 break-words text-text ${mono ? 'font-mono text-xs' : ''}`}>{children}</dd>
    </div>
  );
}

function Item({ item }: { item: TimelineItem }) {
  const tone = item.kind === 'finding' ? 'warning' : item.kind === 'action' ? 'accent' : 'neutral';
  return (
    <li className="relative grid grid-cols-[2rem_minmax(0,1fr)] gap-3 pb-5">
      <span
        aria-hidden
        className="z-10 inline-flex size-8 items-center justify-center rounded-full border border-border bg-card text-text-muted"
      >
        {KIND_ICON[item.kind]}
      </span>
      <div className="grid gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-text">{item.label}</span>
          <Badge
            tone={tone}
            label={
              item.kind === 'finding' ? 'Finding' : item.kind === 'action' ? 'Action' : 'Session'
            }
          />
          {item.blocked ? <Badge tone="danger" label="Refused" /> : null}
          {item.kind === 'finding' && item.weight ? (
            <span className="text-xs text-text-muted">+{item.weight} score</span>
          ) : null}
        </div>
        <time className="text-xs text-text-muted" dateTime={item.at}>
          {formatDateTime(item.at)}
          {item.actor ? ` · by ${item.actor}` : ''}
        </time>
        <dl className="m-0 grid gap-1 text-sm">
          <Detail label="Video">{item.video_title}</Detail>
          <Detail label="IP address" mono>
            {item.ip}
          </Detail>
          <Detail label="Country">{item.country ? countryName(item.country) : ''}</Detail>
          <Detail label="Device">{item.device}</Detail>
          <Detail label="Device fingerprint" mono>
            {item.device_fingerprint}
          </Detail>
          <Detail label="User agent" mono>
            {item.user_agent}
          </Detail>
          <Detail label="Reason code" mono>
            {item.kind === 'finding' ? item.code : ''}
          </Detail>
          <Detail label="Session" mono>
            {item.session_id}
          </Detail>
        </dl>
      </div>
    </li>
  );
}

export function ViewerDrawer({
  viewer,
  latestIp,
  canManage,
  onClose,
  onBlock,
  onWarn,
  onUnblock,
}: {
  viewer: string | null;
  latestIp?: string;
  canManage: boolean;
  onClose: () => void;
  onBlock: (target: BlockTarget) => void;
  onWarn: (viewer: string) => void;
  onUnblock: (block: BlockedEntity) => void;
}) {
  const timeline = useTimeline(viewer);
  const data = timeline.data;
  const ip =
    latestIp ||
    data?.items.find((i) => i.ip)?.ip ||
    (viewer?.startsWith('ip:') ? viewer.slice(3) : '');
  const userId = data?.user_id ?? (viewer && !viewer.startsWith('ip:') ? viewer : '');
  const labels = new Map(data?.items.map((i) => [i.code, i.label]));
  const activeBlocks = data?.blocks.filter((b) => b.active) ?? [];

  return (
    <Drawer
      open={!!viewer}
      onClose={onClose}
      title={viewer ? viewerLabel(viewer) : ''}
      description={userId ? 'Viewer by userId' : 'Anonymous viewer, by IP address'}
      width={620}
      actions={
        canManage && viewer ? (
          <>
            <Button variant="ghost" startIcon={<FlagRounded />} onClick={() => onWarn(viewer)}>
              Warn
            </Button>
            {ip ? (
              <Button
                variant="outline"
                startIcon={<BlockRounded />}
                onClick={() => onBlock({ type: 'ip', value: ip })}
              >
                Block IP
              </Button>
            ) : null}
            {userId ? (
              <Button
                variant="destructive"
                startIcon={<BlockRounded />}
                onClick={() => onBlock({ type: 'user_id', value: userId })}
              >
                Block user ID
              </Button>
            ) : null}
          </>
        ) : undefined
      }
    >
      {timeline.isPending ? (
        <SkeletonText lines={8} />
      ) : timeline.isError || !data ? (
        <ErrorState description={timeline.error?.message} onRetry={() => void timeline.refetch()} />
      ) : (
        <div className="grid gap-6">
          <section aria-label="Risk" className="grid gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-heading text-h3 tabular-nums text-text">{data.score}</span>
              <span className="text-sm text-text-muted">severity score</span>
              <Badge
                tone={PRIORITY[data.priority].tone}
                appearance="solid"
                label={`${PRIORITY[data.priority].label} priority`}
              />
            </div>
            {Object.keys(data.reasons).length ? (
              <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                {Object.entries(data.reasons)
                  .sort((a, b) => b[1] - a[1])
                  .map(([code, count]) => (
                    <li key={code}>
                      <Badge
                        label={`${labels.get(code) ?? code} × ${count}`}
                        appearance="outline"
                      />
                    </li>
                  ))}
              </ul>
            ) : null}
            <p className="text-xs text-text-muted">
              Findings from the last 30 days; each rule counts at most 3 times towards the score.
            </p>
          </section>

          {activeBlocks.length ? (
            <section aria-label="Active blocks" className="grid gap-2">
              <h3 className="text-sm font-semibold text-text">Active blocks</h3>
              <ul className="m-0 grid list-none gap-2 p-0">
                {activeBlocks.map((b) => (
                  <li
                    key={b.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-border p-3"
                  >
                    <span className="grid text-sm">
                      <span className="font-medium text-text">
                        {b.type === 'ip' ? 'IP' : 'User ID'}{' '}
                        <span className="font-mono">{b.value}</span>
                      </span>
                      <span className="text-xs text-text-muted">
                        {b.expires_at ? `Until ${formatDateTime(b.expires_at)}` : 'Until unblocked'}
                        {b.reason ? ` · ${b.reason}` : ''}
                      </span>
                    </span>
                    {canManage ? (
                      <Button size="sm" variant="outline" onClick={() => onUnblock(b)}>
                        Unblock
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-label="Timeline">
            <h3 className="mb-3 text-sm font-semibold text-text">Timeline</h3>
            {data.items.length ? (
              <ol className="relative m-0 list-none p-0 before:absolute before:bottom-5 before:left-4 before:top-4 before:w-px before:bg-border">
                {data.items.map((item, i) => (
                  <Item key={`${item.at}-${item.kind}-${item.code}-${i}`} item={item} />
                ))}
              </ol>
            ) : (
              <EmptyState compact title="Nothing in this period" />
            )}
          </section>
        </div>
      )}
    </Drawer>
  );
}
