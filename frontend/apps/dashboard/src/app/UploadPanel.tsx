/**
 * Floating panel listing this tab's uploads, from bytes sent through to processing done. It lives
 * in the shell so uploads keep their progress while you move around the dashboard, and it warns
 * before the tab is closed mid-upload.
 */
import CheckCircleRounded from '@mui/icons-material/CheckCircleRounded';
import CloseRounded from '@mui/icons-material/CloseRounded';
import ErrorRounded from '@mui/icons-material/ErrorRounded';
import ExpandLessRounded from '@mui/icons-material/ExpandLessRounded';
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded';
import ReplayRounded from '@mui/icons-material/ReplayRounded';
import IconButton from '@mui/material/IconButton';
import LinearProgress from '@mui/material/LinearProgress';
import { formatBytes, Tooltip } from '@vaultstream/ui';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';

import { cancelUpload, retryUpload, useUploads, type UploadItem } from '../lib/uploads';

function describe(item: UploadItem): string {
  switch (item.phase) {
    case 'uploading':
      return `Uploading ${Math.floor(item.uploaded * 100)}% of ${formatBytes(item.size)}`;
    case 'processing':
      return item.processing > 0
        ? `Processing ${Math.floor(item.processing)}%`
        : 'Uploaded, waiting to process';
    case 'ready':
      return 'Ready to play';
    case 'failed':
      return 'Processing failed';
    case 'cancelled':
      return 'Cancelled';
    case 'error':
      return item.error ?? 'Upload failed';
  }
}

function Row({ item }: { item: UploadItem }) {
  const navigate = useNavigate();
  const active = item.phase === 'uploading' || item.phase === 'processing';
  const value = item.phase === 'uploading' ? item.uploaded * 100 : item.processing;

  return (
    <li className="grid gap-1 border-t border-border px-4 py-2.5 first:border-t-0">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1">
          {item.videoId && item.phase !== 'cancelled' ? (
            <button
              type="button"
              className="block max-w-full truncate text-left text-sm font-medium text-text hover:text-primary"
              onClick={() => navigate(`/videos?video=${item.videoId}`)}
              title={item.name}
            >
              {item.name}
            </button>
          ) : (
            <span className="block truncate text-sm font-medium text-text" title={item.name}>
              {item.name}
            </span>
          )}
          <span
            className={`block truncate text-xs ${
              item.phase === 'error' || item.phase === 'failed'
                ? 'text-danger-strong'
                : 'text-text-muted'
            }`}
          >
            {describe(item)}
          </span>
        </span>
        {item.phase === 'ready' ? (
          <CheckCircleRounded fontSize="small" className="text-success-strong" aria-hidden />
        ) : null}
        {item.phase === 'failed' ? (
          <ErrorRounded fontSize="small" className="text-danger-strong" aria-hidden />
        ) : null}
        {item.phase === 'error' ? (
          <Tooltip title="Try again">
            <IconButton
              size="small"
              aria-label={`Retry ${item.name}`}
              onClick={() => retryUpload(item.fileId)}
            >
              <ReplayRounded fontSize="small" />
            </IconButton>
          </Tooltip>
        ) : null}
        {item.phase === 'uploading' ? (
          <Tooltip title="Cancel upload">
            <IconButton
              size="small"
              aria-label={`Cancel ${item.name}`}
              onClick={() => cancelUpload(item.fileId)}
            >
              <CloseRounded fontSize="small" />
            </IconButton>
          </Tooltip>
        ) : null}
      </div>
      {active ? (
        <LinearProgress
          variant={item.phase === 'processing' && value === 0 ? 'indeterminate' : 'determinate'}
          value={value}
          aria-label={`${item.name} progress`}
          sx={{ height: 4, borderRadius: 2, backgroundColor: 'var(--border)' }}
        />
      ) : null}
    </li>
  );
}

export function UploadPanel() {
  const items = useUploads((s) => s.items);
  const open = useUploads((s) => s.panelOpen);
  const setOpen = useUploads((s) => s.setPanelOpen);
  const clearFinished = useUploads((s) => s.clearFinished);
  const [collapsed, setCollapsed] = useState(false);

  const uploading = items.filter((i) => i.phase === 'uploading').length;
  const processing = items.filter((i) => i.phase === 'processing').length;

  useEffect(() => {
    if (!uploading) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [uploading]);

  if (!open || items.length === 0) return null;

  const summary = uploading
    ? `Uploading ${uploading} file${uploading === 1 ? '' : 's'}`
    : processing
      ? `Processing ${processing} video${processing === 1 ? '' : 's'}`
      : 'Uploads finished';

  return (
    <section
      aria-label="Uploads"
      className="fixed bottom-4 right-4 z-[1200] w-[min(380px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-border bg-card shadow-xl"
    >
      <header className="flex items-center gap-1 border-b border-border px-4 py-2">
        <h2 className="flex-1 text-sm font-semibold text-text" aria-live="polite">
          {summary}
        </h2>
        <IconButton
          size="small"
          aria-label={collapsed ? 'Expand uploads' : 'Collapse uploads'}
          onClick={() => setCollapsed((c) => !c)}
        >
          {collapsed ? (
            <ExpandLessRounded fontSize="small" />
          ) : (
            <ExpandMoreRounded fontSize="small" />
          )}
        </IconButton>
        <Tooltip title={uploading ? 'Uploads in progress' : 'Close'}>
          <span>
            <IconButton
              size="small"
              aria-label="Close uploads"
              disabled={uploading > 0}
              onClick={() => {
                // Processing carries on server-side; its progress shows in the library.
                clearFinished();
                setOpen(false);
              }}
            >
              <CloseRounded fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
      </header>
      {collapsed ? null : (
        <ul className="max-h-[320px] overflow-y-auto">
          {items.map((item) => (
            <Row key={item.fileId} item={item} />
          ))}
        </ul>
      )}
    </section>
  );
}
