/**
 * "Download original": a 5-minute link to the uploaded file, only while original-file downloads
 * are switched on under Security, Advanced (24 hours at a time). Each link is audit-logged.
 */
import DownloadRounded from '@mui/icons-material/DownloadRounded';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@vaultstream/ui';
import { Link } from 'react-router';

import { api, ApiError, unwrap, type VideoDetail } from '../../lib/api';

export function OriginalDownload({ video }: { video: VideoDetail }) {
  const link = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/api/app/videos/{video_id}/original/', {
          params: { path: { video_id: video.id } },
        }),
      ),
    onSuccess: (data) => window.location.assign(data.url),
  });
  const error = link.error instanceof ApiError ? link.error : null;

  return (
    <section className="grid gap-3" aria-labelledby={`original-${video.id}`}>
      <h3 id={`original-${video.id}`} className="text-sm font-semibold text-text">
        Original file
      </h3>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-sm text-text-muted">
          {video.source_filename || 'The uploaded file'}, without encryption or a watermark.
        </p>
        <Button
          size="sm"
          variant="outline"
          startIcon={<DownloadRounded />}
          loading={link.isPending}
          onClick={() => link.mutate()}
        >
          Download original
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-danger-strong">
          {error.message}{' '}
          {error.code === 'original_download_disabled' ? (
            <Link className="font-medium text-primary underline" to="/security?tab=advanced">
              Open Security, Advanced
            </Link>
          ) : null}
        </p>
      ) : null}
    </section>
  );
}
