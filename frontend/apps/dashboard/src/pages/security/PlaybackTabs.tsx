/** iOS/Safari playback (FairPlay status and certificate) and Advanced (original downloads). */
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import Alert from '@mui/material/Alert';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ErrorState,
  FileDropzone,
  SkeletonText,
  useToast,
} from '@vaultstream/ui';
import { useState } from 'react';

import { ConfirmDialog } from '../../components/ConfirmDialog';
import {
  useDeleteFairPlay,
  useFairPlay,
  useSetOriginalDownload,
  useUploadFairPlay,
  type SecuritySettings,
} from '../../lib/analytics';
import { formatDateTime } from '../../lib/format';
import { daysUntil, formatTimeLeft, useTimeLeft } from './helpers';

// ----------------------------------------------------------------------------- FairPlay

const FAIRPLAY_STATUS: Record<string, string> = {
  provider_required: 'Provider required',
  plan_excluded: 'Not in your plan',
  certificate_required: 'Certificate required',
  ready: 'Available',
};

const SYSTEM_LABELS: Record<string, string> = {
  widevine: 'Widevine',
  playready: 'PlayReady',
  fairplay: 'FairPlay',
};

const STEPS = [
  {
    title: 'Join the Apple Developer Program',
    text: 'FairPlay Streaming credentials are issued to the account holder of an Apple Developer Program membership.',
  },
  {
    title: 'Request the FairPlay Streaming deployment package',
    text: 'In your Apple Developer account, request FPS credentials. Apple reviews the request and sends the deployment package.',
  },
  {
    title: 'Create the certificate',
    text: 'Follow Apple’s steps to make a certificate signing request and download the FairPlay certificate (a .cer file). Keep the private key and the application secret key (ASk) safe; you will need them when FairPlay is switched on.',
  },
  {
    title: 'Upload the certificate here',
    text: 'DER or PEM, up to 64 KB. It is checked and stored encrypted. We show its subject, serial and expiry so you can renew in time.',
  },
];

function Step({ n, title, text }: { n: number; title: string; text: string }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-bold text-primary"
      >
        {n}
      </span>
      <span className="grid gap-0.5">
        <span className="text-sm font-semibold text-text">{title}</span>
        <span className="text-sm text-text-muted">{text}</span>
      </span>
    </li>
  );
}

export function FairPlayTab({ planExcludes }: { planExcludes: boolean }) {
  const toast = useToast();
  const status = useFairPlay();
  const upload = useUploadFairPlay();
  const remove = useDeleteFairPlay();
  const [deleting, setDeleting] = useState(false);
  const [rejected, setRejected] = useState<string | null>(null);

  if (status.isPending) return <SkeletonText lines={8} />;
  if (status.isError || !status.data)
    return <ErrorState description={status.error?.message} onRetry={() => void status.refetch()} />;
  const fp = status.data;
  const cert = fp.certificate;
  const days = cert ? daysUntil(cert.expires_at) : null;

  return (
    <div className="grid max-w-3xl gap-6">
      <Card padding="md">
        <CardHeader
          title="FairPlay status"
          action={
            <Badge
              tone={fp.available ? 'success' : 'warning'}
              dot
              label={FAIRPLAY_STATUS[fp.status] ?? fp.status}
            />
          }
        />
        <div className="grid gap-3 text-sm text-text-muted">
          {fp.message ? (
            <p>{fp.message}</p>
          ) : fp.status === 'provider_required' ? (
            <p>
              FairPlay is Apple’s DRM for Safari and iOS. It needs a multi-DRM license provider,
              which this deployment doesn’t have yet. Until one is configured, Safari and iPhone
              viewers play the AES-128 encrypted HLS stream, with the same watermark, domain and
              session checks. You can upload your Apple certificate now so FairPlay can start as
              soon as a provider is in place.
            </p>
          ) : null}
          <dl
            className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1"
            aria-label="DRM provider"
          >
            <dt className="font-semibold text-text">DRM provider</dt>
            <dd>{fp.provider.name ? (fp.provider.label ?? fp.provider.name) : 'None'}</dd>
            <dt className="font-semibold text-text">Provider status</dt>
            <dd>
              {!fp.provider.name
                ? 'Not set for this deployment'
                : fp.provider.configured
                  ? 'Configured'
                  : 'Not configured (settings missing)'}
            </dd>
            <dt className="font-semibold text-text">DRM systems</dt>
            <dd>
              {fp.provider.systems.length
                ? fp.provider.systems.map((s) => SYSTEM_LABELS[s] ?? s).join(', ')
                : 'None'}
            </dd>
          </dl>
          {planExcludes && fp.status !== 'plan_excluded' ? (
            <Alert severity="info">
              Your current plan doesn’t include FairPlay. You can still upload the certificate; it
              is used once you’re on a plan with FairPlay.
            </Alert>
          ) : null}
        </div>
      </Card>

      <Card padding="md">
        <CardHeader title="Apple FairPlay certificate" />
        {cert ? (
          <div className="grid gap-4">
            {days !== null && days < 0 ? (
              <Alert severity="error">This certificate has expired. Upload a current one.</Alert>
            ) : days !== null && days <= 30 ? (
              <Alert severity="warning">
                This certificate expires in {days} {days === 1 ? 'day' : 'days'}. Renew it with
                Apple and upload the new one.
              </Alert>
            ) : null}
            <dl className="m-0 grid gap-2 text-sm" aria-label="Certificate details">
              {[
                ['File', cert.filename],
                ['Subject', cert.subject],
                ['Serial number', cert.serial],
                ['Expires', formatDateTime(cert.expires_at)],
                ['Uploaded', formatDateTime(cert.uploaded_at)],
                ['SHA-256', cert.sha256],
              ].map(([label, value]) => (
                <div key={label} className="grid gap-1 sm:grid-cols-[9rem_minmax(0,1fr)]">
                  <dt className="text-text-muted">{label}</dt>
                  <dd className="m-0 break-all font-mono text-xs text-text">{value}</dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                startIcon={<DeleteOutlineRounded />}
                onClick={() => setDeleting(true)}
              >
                Delete certificate
              </Button>
            </div>
          </div>
        ) : (
          <ol className="m-0 grid list-none gap-4 p-0">
            {STEPS.map((s, i) => (
              <Step key={s.title} n={i + 1} title={s.title} text={s.text} />
            ))}
          </ol>
        )}
        <div className="mt-5 grid gap-3">
          {upload.error ? <Alert severity="error">{upload.error.message}</Alert> : null}
          {rejected ? <Alert severity="error">{rejected}</Alert> : null}
          <FileDropzone
            multiple={false}
            accept={['.cer', '.der', '.pem', '.crt']}
            maxSize={64 * 1024}
            disabled={upload.isPending}
            title={
              upload.isPending
                ? 'Uploading…'
                : cert
                  ? 'Replace the certificate: drop a .cer file or click'
                  : 'Drop your FairPlay .cer file here or click to browse'
            }
            hint="DER or PEM, up to 64 KB"
            onFiles={(accepted, bad) => {
              setRejected(bad[0] ? `${bad[0].file.name}: ${bad[0].reason}.` : null);
              const file = accepted[0];
              if (!file) return;
              upload.mutate(file, {
                onSuccess: () => toast.success('Certificate uploaded.'),
              });
            }}
          />
        </div>
      </Card>

      <ConfirmDialog
        open={deleting}
        onClose={() => {
          setDeleting(false);
          remove.reset();
        }}
        title="Delete the FairPlay certificate?"
        description="The stored certificate is removed. FairPlay can’t be used until you upload one again."
        confirmLabel="Delete certificate"
        variant="destructive"
        loading={remove.isPending}
        error={remove.error?.message}
        onConfirm={() =>
          remove.mutate(undefined, {
            onSuccess: () => {
              toast.success('Certificate deleted.');
              setDeleting(false);
            },
          })
        }
      />
    </div>
  );
}

// ----------------------------------------------------------------------------- advanced

export function AdvancedTab({ settings }: { settings: SecuritySettings }) {
  const toast = useToast();
  const set = useSetOriginalDownload();
  const [confirming, setConfirming] = useState(false);
  const od = settings.original_download;
  const left = useTimeLeft(od.enabled ? od.expires_at : null);

  const turnOff = () =>
    set.mutate(false, {
      onSuccess: () => toast.success('Original-file downloads are off.'),
      onError: (e) => toast.error(e.message),
    });

  return (
    <div className="grid max-w-3xl gap-6">
      <Card padding="md">
        <CardHeader
          title="Original-file download"
          description="Lets the original uploaded files be downloaded, for 24 hours at a time. Keep it off unless you need a copy."
        />
        <div className="grid gap-4">
          <FormControlLabel
            control={
              <Switch
                checked={od.enabled}
                disabled={set.isPending}
                onChange={(e) => (e.target.checked ? setConfirming(true) : turnOff())}
              />
            }
            label="Allow original-file downloads"
          />
          {od.enabled ? (
            <Alert severity="warning">
              <span role="timer" aria-live="off">
                On{od.enabled_by ? ` (turned on by ${od.enabled_by})` : ''}. Turns off automatically
                in {left === null ? '24 h' : formatTimeLeft(left)}
                {od.expires_at ? `, at ${formatDateTime(od.expires_at)}` : ''}.
              </span>
            </Alert>
          ) : (
            <p className="text-sm text-text-muted">
              Off. Original files never leave storage while this is off; viewers only ever get the
              encrypted stream.
            </p>
          )}
        </div>
      </Card>
      <ConfirmDialog
        open={confirming}
        onClose={() => {
          setConfirming(false);
          set.reset();
        }}
        title="Allow original-file downloads for 24 hours?"
        description="Every owner and admin gets an email saying who turned this on. It switches itself off after 24 hours, and the change is recorded in the audit log."
        confirmLabel="Turn on for 24 hours"
        loading={set.isPending}
        error={set.error?.message}
        onConfirm={() =>
          set.mutate(true, {
            onSuccess: () => {
              toast.success('Original-file downloads are on for 24 hours.');
              setConfirming(false);
            },
          })
        }
      >
        <p className="text-sm text-text-muted">
          Original files have no encryption or watermark. Turn this on only when you need a copy,
          and turn it off again when you’re done.
        </p>
      </ConfirmDialog>
    </div>
  );
}
