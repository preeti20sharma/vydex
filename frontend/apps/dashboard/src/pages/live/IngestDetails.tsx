/**
 * Where encoders publish: the RTMP server and stream key, and the SRT URL. The real key is only
 * known right after creating the stream or rotating the key; otherwise the API sends it masked.
 */
import ContentCopyRounded from '@mui/icons-material/ContentCopyRounded';
import WarningAmberRounded from '@mui/icons-material/WarningAmberRounded';
import Alert from '@mui/material/Alert';
import IconButton from '@mui/material/IconButton';
import { copyText, Tooltip, useToast } from '@vaultstream/ui';

import type { Ingest } from '../../lib/live';

export function CopyField({
  label,
  value,
  copyable = true,
  hint,
}: {
  label: string;
  value: string;
  copyable?: boolean;
  hint?: string;
}) {
  const toast = useToast();
  const id = `copy-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <div className="grid gap-1">
      <span id={id} className="text-xs font-semibold uppercase tracking-wide text-text-muted">
        {label}
      </span>
      <div className="flex items-center gap-1 rounded-xl border border-border bg-bg px-3 py-1.5">
        <code
          aria-labelledby={id}
          className="min-w-0 flex-1 break-all font-mono text-sm text-text"
          data-testid={id}
        >
          {value}
        </code>
        {copyable ? (
          <Tooltip title={`Copy ${label.toLowerCase()}`}>
            <IconButton
              size="small"
              aria-label={`Copy ${label.toLowerCase()}`}
              onClick={() =>
                void copyText(value).then((ok) =>
                  ok ? toast.success(`${label} copied.`) : toast.error('Copy failed.'),
                )
              }
            >
              <ContentCopyRounded fontSize="small" />
            </IconButton>
          </Tooltip>
        ) : null}
      </div>
      {hint ? <span className="text-xs text-text-muted">{hint}</span> : null}
    </div>
  );
}

/** RTMP server, stream key and SRT URL. `revealed` is the real key, shown once. */
export function IngestDetails({
  ingest,
  revealedKey,
}: {
  ingest: Ingest;
  revealedKey?: string | null;
}) {
  const key = revealedKey ?? ingest.rtmp.stream_key;
  return (
    <div className="grid gap-3">
      {revealedKey ? (
        <Alert severity="warning" icon={<WarningAmberRounded />}>
          Copy the stream key now and paste it into your encoder. It is not shown again; if you lose
          it, rotate the key.
        </Alert>
      ) : null}
      <CopyField
        label="RTMP server"
        value={ingest.rtmp.server}
        hint="OBS: Settings, Stream, Server"
      />
      <CopyField
        label="Stream key"
        value={key}
        copyable={!!revealedKey}
        hint={
          revealedKey
            ? 'OBS: Settings, Stream, Stream key'
            : 'Hidden for safety. Rotate the key to see a new one.'
        }
      />
      <CopyField
        label="SRT URL"
        value={ingest.srt.url}
        copyable={!!revealedKey}
        hint={
          revealedKey
            ? 'For encoders that publish over SRT (it includes the key).'
            : 'Includes the key, so it is shown in full only after creating or rotating.'
        }
      />
    </div>
  );
}
