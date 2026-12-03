import ChevronRightRounded from '@mui/icons-material/ChevronRightRounded';
import {
  Button,
  Card,
  CardHeader,
  EmptyState,
  KpiSparklineCard,
  SkeletonText,
  Stepper,
} from '@vaultstream/ui';
import { Link, useNavigate } from 'react-router';

import { PageHeader } from '../components/PageHeader';
import { can } from '../lib/permissions';
import { useMe } from '../lib/queries';
import { formatDate, useVideos } from '../lib/videos';
import { Poster, StatusPill } from './videos/parts';

function RecentUploads({ canUpload }: { canUpload: boolean }) {
  const { data, isPending } = useVideos({ sort: 'newest', limit: 5 });
  const navigate = useNavigate();
  if (isPending) return <SkeletonText lines={4} />;
  if (!data?.results.length)
    return (
      <EmptyState
        compact
        title="No videos yet"
        description="Uploads appear here as they process."
        action={
          canUpload ? (
            <Button size="sm" onClick={() => navigate('/videos?upload=1')}>
              Upload video
            </Button>
          ) : undefined
        }
      />
    );
  return (
    <ul className="flex min-w-0 flex-col gap-1">
      {data.results.map((v) => (
        <li key={v.id}>
          <Link
            to={`/videos?video=${v.id}`}
            className="flex items-center gap-3 rounded-lg p-1.5 hover:bg-primary-soft"
          >
            <Poster video={v} className="w-20 shrink-0 rounded-md" showDuration={false} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-text">{v.title}</span>
              <span className="block text-xs text-text-muted">
                {formatDate(v.uploaded_at ?? v.created_at)}
              </span>
            </span>
            <span className="shrink-0">
              <StatusPill status={v.status} progress={v.progress} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Sample KPIs until analytics land; the checklist and recent uploads are live. */
export function OverviewPage() {
  const { data: me } = useMe();
  const navigate = useNavigate();
  const first = me?.user.full_name?.split(' ')[0];
  const canUpload = can(me, 'upload');
  const videoCount = me?.active?.usage.videos ?? 0;

  return (
    <>
      <PageHeader
        title={first ? `Welcome, ${first}` : 'Overview'}
        lede="Sample data until your first viewer plays a video."
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiSparklineCard
          sample
          label="Views"
          value="12,480"
          delta={8.4}
          series={[3, 4, 3.5, 5, 6, 5.5, 7, 8]}
        />
        <KpiSparklineCard
          sample
          label="Watch hours"
          value="1,902"
          delta={4.1}
          series={[5, 5.4, 5.1, 6, 6.2, 6.8, 7]}
        />
        <KpiSparklineCard
          sample
          label="Bandwidth used"
          value="1.2 GB"
          delta={2.3}
          series={[1, 1.3, 1.2, 1.6, 1.9, 2.2]}
        />
        <KpiSparklineCard
          sample
          label="Piracy attempts blocked"
          value="37"
          delta={12}
          higherIsBetter={false}
          series={[1, 2, 1, 3, 2, 4, 5, 4]}
        />
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <CardHeader
            title="Get started"
            description="Four steps to your first protected embed."
            action={
              canUpload ? (
                <Button size="sm" onClick={() => navigate('/videos?upload=1')}>
                  Upload video
                </Button>
              ) : undefined
            }
          />
          <Stepper
            activeStep={videoCount > 0 ? 1 : 0}
            steps={[
              { label: 'Upload a video' },
              { label: 'Embed it' },
              { label: 'Whitelist your domain' },
              { label: 'Create an API key' },
            ]}
          />
        </Card>
        <Card>
          <CardHeader
            title="Recent uploads"
            action={
              <Link
                to="/videos"
                className="inline-flex items-center text-sm font-semibold text-primary"
              >
                All videos <ChevronRightRounded fontSize="small" />
              </Link>
            }
          />
          <RecentUploads canUpload={canUpload} />
        </Card>
      </div>
    </>
  );
}
