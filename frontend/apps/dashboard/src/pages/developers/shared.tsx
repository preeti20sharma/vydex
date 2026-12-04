/** Small pieces the Developers tabs share. */
import OpenInNewRounded from '@mui/icons-material/OpenInNewRounded';
import WarningAmberRounded from '@mui/icons-material/WarningAmberRounded';
import Alert from '@mui/material/Alert';
import { CodeBlock } from '@vaultstream/ui';
import type { ReactNode } from 'react';

import { docsUrl, type DOCS } from '../../lib/links';

/** A secret shown once, with a warning and a copy button. */
export function SecretBox({
  secret,
  title,
  children,
}: {
  secret: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="grid gap-3">
      <Alert severity="warning" icon={<WarningAmberRounded />}>
        {children ??
          'Copy the secret now and keep it in your server’s secret store. It is not shown again.'}
      </Alert>
      <CodeBlock title={title} samples={[{ label: 'Secret', language: 'text', code: secret }]} />
    </div>
  );
}

/** A link to a page on the docs site, opening in a new tab. */
export function DocsLink({
  page,
  hash,
  children,
}: {
  page: keyof typeof DOCS;
  hash?: string;
  children: ReactNode;
}) {
  return (
    <a
      href={docsUrl(page, hash)}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
    >
      {children}
      <OpenInNewRounded sx={{ fontSize: 14 }} aria-hidden />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}
