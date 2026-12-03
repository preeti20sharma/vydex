'use client';

import { brand } from '@vaultstream/ui/brand';
import { useEffect, useState } from 'react';

import { usePrefersReducedMotion } from '@vaultstream/ui';

import { MockWindow } from './parts';

const SERVER = `// 1. On your server: ask for a one-time playback token
const res = await fetch(\`https://api.${brand.domain}/v1/videos/\${videoId}/otp\`, {
  method: 'POST',
  headers: {
    Authorization: \`Apisecret \${process.env.API_SECRET}\`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    ttl: 300,
    userId: user.id,
    watermark: { text: '{name} · {email}', moving: true },
  }),
});
const { otp, playbackInfo } = await res.json();`;

const EMBED = `<!-- 2. In your page: embed the player with the token -->
<iframe
  src="https://player.${brand.domain}/?otp=\${otp}&playbackInfo=\${playbackInfo}"
  allow="encrypted-media; fullscreen; picture-in-picture"
  style="border:0; width:100%; aspect-ratio:16/9"
></iframe>`;

const CODE = `${SERVER}\n\n${EMBED}`;

/** Types out the OTP request and the embed. Shows the full sample at once with reduced motion. */
export function CodeMock() {
  const reduced = usePrefersReducedMotion();
  const [chars, setChars] = useState(CODE.length);

  useEffect(() => {
    if (reduced) return;
    setChars(0);
    const id = window.setInterval(() => {
      setChars((c) => {
        if (c >= CODE.length + 120) return 0; // pause at the end, then start again
        return c + 3;
      });
    }, 24);
    return () => window.clearInterval(id);
  }, [reduced]);

  const shown = CODE.slice(0, Math.min(chars, CODE.length));
  return (
    <MockWindow title="otp-and-embed.js" dark>
      <pre
        className="m-0 h-[420px] overflow-hidden p-5 font-mono text-[12px] leading-relaxed text-slate-200 sm:text-[13px]"
        aria-label="Code sample: request an OTP and embed the player"
      >
        <code aria-hidden>
          {highlight(shown)}
          <span className="ml-px inline-block h-4 w-[7px] translate-y-0.5 bg-[#5EEAD4] motion-safe:animate-pulse" />
        </code>
        <span className="sr-only">{CODE}</span>
      </pre>
    </MockWindow>
  );
}

/** Minimal colouring: comments, strings and a few keywords. */
function highlight(source: string) {
  return source.split('\n').map((line, i) => {
    const comment = line.match(/^\s*(\/\/|<!--)/);
    return (
      <span key={i} className="block min-h-[1.6em]">
        {comment ? (
          <span className="text-slate-500">{line}</span>
        ) : (
          line.split(/('[^']*'|`[^`]*`|"[^"]*")/g).map((part, j) =>
            /^['`"]/.test(part) ? (
              <span key={j} className="text-[#FCD34D]">
                {part}
              </span>
            ) : (
              <span key={j}>
                {part.split(/\b(const|await|method|headers|body|src|allow|style)\b/g).map((p, k) =>
                  ['const', 'await'].includes(p) ? (
                    <span key={k} className="text-[#5EEAD4]">
                      {p}
                    </span>
                  ) : ['method', 'headers', 'body', 'src', 'allow', 'style'].includes(p) ? (
                    <span key={k} className="text-[#93C5FD]">
                      {p}
                    </span>
                  ) : (
                    p
                  ),
                )}
              </span>
            ),
          )
        )}
      </span>
    );
  });
}
