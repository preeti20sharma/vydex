/**
 * Code samples for the Embed page. Every sample is built from the real video id and the
 * configured API and player URLs, with the API secret left as a placeholder.
 */
import { brand, type CodeSample } from '@vaultstream/ui';

import { API_URL, PLAYER_URL } from '../../lib/links';

export const SECRET_PLACEHOLDER = '<API_SECRET>';
const GLOBAL = brand.playerGlobal;

export function otpUrl(videoId: string): string {
  return `${API_URL}/v1/videos/${videoId}/otp`;
}

export function liveOtpUrl(streamId: string): string {
  return `${API_URL}/v1/live/${streamId}/otp`;
}

const BODY = {
  ttl: 300,
  userId: 'user-1042',
  name: 'Sam Viewer',
  email: 'sam@example.com',
  annotate: [{ type: 'moving', text: '{email} {ip}', opacity: 0.5, size: 15, interval: 5000 }],
};

/** `url` defaults to the video OTP endpoint; live streams pass `liveOtpUrl(streamId)`. */
export function otpRequestSamples(videoId: string, url = otpUrl(videoId)): CodeSample[] {
  const json = JSON.stringify(BODY, null, 2);
  const jsonInline = JSON.stringify(BODY);
  const indent = (text: string, spaces: number) => text.split('\n').join(`\n${' '.repeat(spaces)}`);
  return [
    {
      label: 'cURL',
      language: 'bash',
      code: `curl -X POST '${url}' \\
  -H 'Authorization: Apisecret ${SECRET_PLACEHOLDER}' \\
  -H 'Content-Type: application/json' \\
  -d '${jsonInline}'`,
    },
    {
      label: 'Node.js',
      language: 'javascript',
      code: `// Runs on your server. Never send the API secret to a browser.
const response = await fetch('${url}', {
  method: 'POST',
  headers: {
    Authorization: \`Apisecret \${process.env.API_SECRET}\`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify(${indent(json, 2)}),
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
    headers={"Authorization": f"Apisecret {os.environ['API_SECRET']}"},
    json=${indent(json.replace(/: true/g, ': True'), 4)},
    timeout=10,
)
response.raise_for_status()
otp, playback_info = response.json()["otp"], response.json()["playbackInfo"]`,
    },
    {
      label: 'PHP',
      language: 'php',
      code: `<?php
$curl = curl_init('${url}');
curl_setopt_array($curl, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => [
        'Authorization: Apisecret ' . getenv('API_SECRET'),
        'Content-Type: application/json',
    ],
    CURLOPT_POSTFIELDS => json_encode(${indent(phpArray(BODY), 4)}),
]);
$result = json_decode(curl_exec($curl), true);
curl_close($curl);
$otp = $result['otp'];
$playbackInfo = $result['playbackInfo'];`,
    },
    {
      label: 'Java',
      language: 'java',
      code: `HttpClient client = HttpClient.newHttpClient();
String body = """
    ${indent(json, 4)}
    """;
HttpRequest request = HttpRequest.newBuilder()
    .uri(URI.create("${url}"))
    .header("Authorization", "Apisecret " + System.getenv("API_SECRET"))
    .header("Content-Type", "application/json")
    .POST(HttpRequest.BodyPublishers.ofString(body))
    .build();
HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());
// Parse response.body() with your JSON library: {"otp": "...", "playbackInfo": "..."}`,
    },
    {
      label: 'C#',
      language: 'csharp',
      code: `using var http = new HttpClient();
http.DefaultRequestHeaders.Add(
    "Authorization", $"Apisecret {Environment.GetEnvironmentVariable("API_SECRET")}");
var body = new StringContent("""
    ${indent(json, 4)}
    """, System.Text.Encoding.UTF8, "application/json");
var response = await http.PostAsync("${url}", body);
response.EnsureSuccessStatusCode();
using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
var otp = doc.RootElement.GetProperty("otp").GetString();
var playbackInfo = doc.RootElement.GetProperty("playbackInfo").GetString();`,
    },
  ];
}

function phpArray(value: unknown, depth = 0): string {
  const pad = '    '.repeat(depth + 1);
  const end = '    '.repeat(depth);
  if (Array.isArray(value))
    return `[\n${value.map((v) => `${pad}${phpArray(v, depth + 1)}`).join(',\n')},\n${end}]`;
  if (value && typeof value === 'object')
    return `[\n${Object.entries(value)
      .map(([k, v]) => `${pad}'${k}' => ${phpArray(v, depth + 1)}`)
      .join(',\n')},\n${end}]`;
  return typeof value === 'string' ? `'${value.replace(/'/g, "\\'")}'` : String(value);
}

export function playerSrc(otp: string, playbackInfo: string, extra = ''): string {
  return `${PLAYER_URL}/v1/?otp=${encodeURIComponent(otp)}&playbackInfo=${encodeURIComponent(playbackInfo)}${extra}`;
}

/** Responsive 16:9 iframe. `src` may contain template placeholders. */
export function iframeCode(src: string, id = 'video-player'): string {
  return `<div style="position:relative;padding-top:56.25%">
  <iframe
    id="${id}"
    src="${src}"
    style="position:absolute;inset:0;width:100%;height:100%;border:0"
    allow="encrypted-media; autoplay; fullscreen; picture-in-picture"
    allowfullscreen
  ></iframe>
</div>`;
}

export const TEMPLATE_SRC = `${PLAYER_URL}/v1/?otp={{otp}}&playbackInfo={{playbackInfo}}`;

export function playerJsCode(id = 'video-player'): string {
  return `<script src="${PLAYER_URL}/v1/player.js"></script>
<script>
  const player = ${GLOBAL}.getInstance(document.getElementById('${id}'));
  player.on('ready', ({ duration }) => console.log('Ready, length', duration));
  player.on('timeupdate', ({ currentTime }) => console.log('At', currentTime));
  player.on('ended', () => console.log('Finished'));
  // player.play(); player.pause(); player.seek(90); player.setSpeed(1.5);
  // player.setQuality(720); await player.getCurrentTime(); await player.getDuration();
</script>`;
}

export function reactCode(videoId: string): string {
  return `import { useEffect, useRef, useState } from 'react';

// Your backend calls ${otpUrl(videoId)} and returns { otp, playbackInfo }.
async function fetchPlayback(videoId: string) {
  const response = await fetch(\`/api/video-otp?video=\${videoId}\`);
  return (await response.json()) as { otp: string; playbackInfo: string };
}

export function SecureVideo({ videoId }: { videoId: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [src, setSrc] = useState<string>();

  useEffect(() => {
    fetchPlayback(videoId).then(({ otp, playbackInfo }) =>
      setSrc(\`${PLAYER_URL}/v1/?otp=\${otp}&playbackInfo=\${playbackInfo}\`),
    );
  }, [videoId]);

  useEffect(() => {
    // Load ${PLAYER_URL}/v1/player.js once in your index.html for the control API.
    const sdk = (window as any).${GLOBAL};
    if (!src || !frame.current || !sdk) return;
    const player = sdk.getInstance(frame.current);
    const stop = player.on('ended', () => console.log('Finished'));
    return () => stop();
  }, [src]);

  if (!src) return <div style={{ aspectRatio: '16 / 9', background: '#000' }} />;
  return (
    <iframe
      ref={frame}
      src={src}
      style={{ width: '100%', aspectRatio: '16 / 9', border: 0 }}
      allow="encrypted-media; autoplay; fullscreen; picture-in-picture"
      allowFullScreen
    />
  );
}`;
}

export function appWebViewCode(): string {
  return `// Android (Kotlin): your app asks your server for { otp, playbackInfo }, then:
webView.settings.javaScriptEnabled = true
webView.settings.mediaPlaybackRequiresUserGesture = false
webView.loadUrl("${PLAYER_URL}/v1/?otp=$otp&playbackInfo=$playbackInfo")

// iOS (Swift)
let config = WKWebViewConfiguration()
config.allowsInlineMediaPlayback = true
let webView = WKWebView(frame: .zero, configuration: config)
webView.load(URLRequest(url: URL(string:
  "${PLAYER_URL}/v1/?otp=\\(otp)&playbackInfo=\\(playbackInfo)")!))`;
}

export function wordpressCode(videoId: string): string {
  return `<?php
// functions.php: [secure_video] shortcode. Store API_SECRET in wp-config.php, not in the post.
add_shortcode('secure_video', function () {
    $user = wp_get_current_user();
    $response = wp_remote_post('${otpUrl(videoId)}', [
        'headers' => [
            'Authorization' => 'Apisecret ' . API_SECRET,
            'Content-Type' => 'application/json',
        ],
        'body' => wp_json_encode([
            'ttl' => 300,
            'userId' => (string) $user->ID,
            'name' => $user->display_name,
            'email' => $user->user_email,
            'annotate' => '[{"type":"moving","text":"{email}","opacity":0.5}]',
        ]),
    ]);
    $data = json_decode(wp_remote_retrieve_body($response), true);
    if (empty($data['otp'])) return '<p>Video unavailable.</p>';
    $src = '${PLAYER_URL}/v1/?otp=' . rawurlencode($data['otp'])
        . '&playbackInfo=' . rawurlencode($data['playbackInfo']);
    return '<div style="position:relative;padding-top:56.25%"><iframe src="' . esc_url($src)
        . '" style="position:absolute;inset:0;width:100%;height:100%;border:0"'
        . ' allow="encrypted-media; autoplay; fullscreen; picture-in-picture" allowfullscreen>'
        . '</iframe></div>';
});`;
}

export const PLAYER_PARAMS: { name: string; text: string }[] = [
  { name: 'primaryColor', text: 'Hex color for the controls, e.g. %2314B8A6 (# encoded).' },
  { name: 'autoplay=1', text: 'Start muted as soon as the page loads.' },
  { name: 'controls=off|native', text: 'Hide the controls (use player.js) or use the browser’s.' },
  { name: 'loop=1', text: 'Start again at the end.' },
  { name: 't=90', text: 'Start at 90 seconds.' },
  { name: 'speed=1.25', text: 'Initial playback speed.' },
  { name: 'ccLanguage=en', text: 'Turn on captions in this language.' },
  { name: 'litemode=1', text: 'Fewer controls, for small embeds.' },
  { name: 'player=<id>', text: 'Use a player profile from Player studio.' },
];

export const OTP_OPTIONS: { name: string; text: string }[] = [
  { name: 'ttl', text: 'Seconds the OTP can start playback (30 to 604800, default 300).' },
  { name: 'whitelisthref', text: 'Domains allowed to embed: "example.com,*.example.org".' },
  { name: 'ipGeo', text: '{"allow": ["IN"], "block": [], "except": [IPs], "ips": [IPs]}.' },
  {
    name: 'annotate',
    text: 'Watermark layers (JSON). Variables: {name} {email} {userId} {ip} {date}.',
  },
  { name: 'watermarkTemplateId', text: 'Use a saved watermark template instead of annotate.' },
  { name: 'userId, name, email', text: 'Who is watching, for the watermark variables.' },
  { name: 'player', text: 'Player profile id (otherwise your default profile).' },
];
