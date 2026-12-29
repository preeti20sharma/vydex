/** Builds the code shown on the Embed tab. */
import { brand } from '@vaultstream/ui';

export interface PlayerOptions {
  autoplay: boolean;
  loop: boolean;
  /** Seconds. */
  startTime: number;
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function withOptions(playerUrl: string, options: PlayerOptions): string {
  const url = new URL(playerUrl);
  if (options.autoplay) url.searchParams.set('autoplay', 'true');
  if (options.loop) url.searchParams.set('loop', 'true');
  if (options.startTime > 0) url.searchParams.set('t', String(options.startTime));
  return url.toString();
}

/** A responsive 16:9 iframe. Sending the page's origin lets the allowed-sites rule work. */
export function iframeCode(src: string, title: string): string {
  return `<iframe
  src="${escapeHtml(src)}"
  title="${escapeHtml(title)}"
  allow="autoplay; fullscreen; encrypted-media"
  referrerpolicy="origin"
  style="width: 100%; aspect-ratio: 16 / 9; border: 0"
></iframe>`;
}

/** Lets the customer's page control the player. Goes after the iframe, whichever way it was made. */
export function pageControlCode(playerUrl: string): string {
  const base = playerUrl.replace(/\/$/, '');
  return `<script src="${base}/v1/player.js"></script>
<script>
  const player = ${brand.playerGlobal}.getInstance(
    document.querySelector('iframe[src^="${base}/"]'),
  );

  player.on('ready', ({ duration }) => console.log('Ready', duration));
  player.on('timeupdate', ({ currentTime }) => console.log('At', currentTime));
  player.on('ended', () => console.log('Finished'));
  player.on('error', ({ message }) => console.log(message));

  // Also: player.play(), player.pause(), player.seek(60), player.setSpeed(1.5)
</script>`;
}

/** Server-side samples: one fresh link per viewer. */
export function serverSamples(apiUrl: string, videoId: string) {
  const url = `${apiUrl.replace(/\/$/, '')}/v1/videos/${videoId}/otp`;
  return [
    {
      label: 'cURL',
      language: 'bash',
      code: `curl -X POST "${url}" \\
  -H "Authorization: Apisecret $VIDEO_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"ttl": 300, "email": "viewer@example.com", "annotate": [{"type": "rtext", "text": "{email}"}]}'`,
    },
    {
      label: 'Node.js',
      language: 'js',
      code: `const response = await fetch('${url}', {
  method: 'POST',
  headers: {
    Authorization: \`Apisecret \${process.env.VIDEO_API_KEY}\`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    ttl: 300,
    email: user.email,
    annotate: [{ type: 'rtext', text: '{email}' }],
  }),
});
const { otp, playbackInfo } = await response.json();`,
    },
    {
      label: 'Python',
      language: 'python',
      code: `import os
import requests

response = requests.post(
    "${url}",
    headers={"Authorization": f"Apisecret {os.environ['VIDEO_API_KEY']}"},
    json={
        "ttl": 300,
        "email": user.email,
        "annotate": [{"type": "rtext", "text": "{email}"}],
    },
    timeout=10,
)
response.raise_for_status()
grant = response.json()  # {"otp": ..., "playbackInfo": ...}`,
    },
  ];
}
