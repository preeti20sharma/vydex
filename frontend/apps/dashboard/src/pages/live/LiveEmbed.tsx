/**
 * Embed code for a live stream: the same OTP flow as videos, from `POST /v1/live/{id}/otp`. The
 * stream's own domains, watermark and player fill in whatever the request leaves out.
 */
import { Card, CardHeader, CodeBlock } from '@vaultstream/ui';
import type { ReactNode } from 'react';

import {
  iframeCode,
  liveOtpUrl,
  OTP_OPTIONS,
  otpRequestSamples,
  playerJsCode,
  TEMPLATE_SRC,
} from '../videos/embedSnippets';
import { DocsLink } from '../developers/shared';

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="grid gap-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-text">
        <span className="grid h-6 w-6 place-items-center rounded-full bg-primary-soft text-xs text-primary">
          {n}
        </span>
        {title}
      </h3>
      {children}
    </section>
  );
}

export function LiveEmbed({ streamId }: { streamId: string }) {
  return (
    <Card>
      <CardHeader
        title="Embed the stream"
        description="Each viewer gets a one-time OTP from your server, exactly like a video. The stream’s domain list, watermark and player apply unless the request overrides them."
        action={<DocsLink page="live">Live streaming guide</DocsLink>}
      />
      <div className="grid gap-6">
        <Step n={1} title="Request a live OTP from your server">
          <CodeBlock
            samples={otpRequestSamples(streamId, liveOtpUrl(streamId))}
            storageKey="vs-embed-language"
          />
          <details className="rounded-xl border border-border p-3 text-sm">
            <summary className="cursor-pointer font-semibold text-text">Request options</summary>
            <dl className="grid gap-x-4 gap-y-2 pt-3 text-sm sm:grid-cols-[minmax(9rem,auto)_1fr]">
              {OTP_OPTIONS.map((r) => (
                <div key={r.name} className="contents">
                  <dt className="font-mono text-xs text-text">{r.name}</dt>
                  <dd className="text-text-muted">{r.text}</dd>
                </div>
              ))}
            </dl>
          </details>
          <p className="text-sm text-text-muted">
            With authenticated chat, pass <code>userId</code> and <code>name</code>: only viewers
            with a userId can send messages, under that name.
          </p>
        </Step>
        <Step n={2} title="Put the player on the page">
          <CodeBlock
            title="HTML"
            samples={[
              { label: 'HTML', language: 'html', code: iframeCode(TEMPLATE_SRC, 'live-player') },
            ]}
          />
          <p className="text-sm text-text-muted">
            Replace <code>{'{{otp}}'}</code> and <code>{'{{playbackInfo}}'}</code> with the values
            from step 1. The player shows the LIVE badge, the DVR scrubber, chat and polls on its
            own. Before the stream starts it says so, and after it ends it says that too.
          </p>
        </Step>
        <Step n={3} title="Control it from your page (optional)">
          <CodeBlock
            title="player.js"
            samples={[{ label: 'HTML', language: 'html', code: playerJsCode('live-player') }]}
          />
        </Step>
      </div>
    </Card>
  );
}
