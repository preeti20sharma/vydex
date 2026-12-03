/** Small pieces shared by the library grid, list and drawer. */
import ContentCopyRounded from '@mui/icons-material/ContentCopyRounded';
import MovieRounded from '@mui/icons-material/MovieRounded';
import IconButton from '@mui/material/IconButton';
import { Badge, copyText, Tooltip, useToast, type Tone } from '@vaultstream/ui';

import type { Video, VideoStatus } from '../../lib/api';
import { formatDuration, STATUS_LABEL } from '../../lib/videos';

const STATUS_TONE: Record<VideoStatus, Tone> = {
  uploading: 'primary',
  queued: 'neutral',
  processing: 'accent',
  ready: 'success',
  failed: 'danger',
};

export function StatusPill({ status, progress }: { status: VideoStatus; progress: number }) {
  const label =
    status === 'processing' && progress > 0
      ? `${STATUS_LABEL.processing} ${Math.floor(progress)}%`
      : STATUS_LABEL[status];
  return <Badge dot tone={STATUS_TONE[status]} label={label} />;
}

export function CopyId({ id, compact = false }: { id: string; compact?: boolean }) {
  const toast = useToast();
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1">
      <code
        className={`truncate font-mono text-text-muted ${compact ? 'text-[11px]' : 'text-xs'}`}
        title={id}
      >
        {id}
      </code>
      <Tooltip title="Copy video ID">
        <IconButton
          size="small"
          aria-label="Copy video ID"
          onClick={async (e) => {
            e.stopPropagation();
            if (await copyText(id)) toast.info('Video ID copied.');
          }}
        >
          <ContentCopyRounded sx={{ fontSize: 14 }} />
        </IconButton>
      </Tooltip>
    </span>
  );
}

/** 16:9 poster with the duration in the corner; a neutral tile until a poster exists. */
export function Poster({
  video,
  className = '',
  showDuration = true,
}: {
  video: Pick<Video, 'thumbnail_url' | 'duration' | 'title'>;
  className?: string;
  showDuration?: boolean;
}) {
  const duration = formatDuration(video.duration);
  return (
    <div className={`relative aspect-video overflow-hidden bg-primary-soft ${className}`}>
      {video.thumbnail_url ? (
        <img
          src={video.thumbnail_url}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-primary/60">
          <MovieRounded aria-hidden />
        </div>
      )}
      {showDuration && duration ? (
        <span className="absolute bottom-1.5 right-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-white">
          {duration}
        </span>
      ) : null}
    </div>
  );
}
