/**
 * Code samples for the Integrations page, built from the configured API and player URLs. The API
 * secret is always a placeholder.
 */
import { brand } from '@vaultstream/ui';

import { API_URL, PLAYER_URL } from '../../lib/links';

const SLUG = brand.name.toLowerCase();

export const SHORTCODES = [
  { code: `[${SLUG} id="VIDEO_ID"]`, text: 'The video with your default settings.' },
  {
    code: `[${SLUG} id="VIDEO_ID" player="3" title="Lesson 1"]`,
    text: 'Use a player profile from Player studio and an accessible title.',
  },
  {
    code: `[${SLUG} id="VIDEO_ID" watermark="off" ratio="9:16"]`,
    text: 'No viewer watermark, in a vertical frame.',
  },
  {
    code: `[${SLUG} id="VIDEO_ID" ttl="900" autoplay="on" primarycolor="#4f46e5"]`,
    text: 'A longer OTP lifetime, muted autoplay and your brand color.',
  },
];

export const SHORTCODE_OPTIONS: { name: string; text: string }[] = [
  { name: 'id', text: 'Required. The video id from Videos.' },
  { name: 'player', text: 'A player profile id from Player studio.' },
  { name: 'ttl', text: 'OTP lifetime in seconds, 30 to 86400.' },
  { name: 'watermark', text: 'on or off, overriding the plugin setting.' },
  { name: 'ratio', text: 'Aspect ratio: 16:9 (default), 4:3, 1:1, 9:16.' },
  { name: 'title', text: 'The iframe title for screen readers.' },
  { name: 'autoplay', text: 'on starts muted playback when the page loads.' },
  { name: 'primarycolor', text: 'Hex color for the controls.' },
  { name: 'class', text: 'An extra CSS class on the wrapper.' },
];

/** The "own server" mode: the plugin posts here instead of to the API. */
export function serverModeCode(): string {
  return `<?php
// otp.php on your server. The plugin posts the OTP body (ttl, userId, name, email, annotate,
// whitelisthref) plus videoId, with "Authorization: Bearer <token>" if you set one.
$token = getenv('WP_OTP_TOKEN');
if ($token && ($_SERVER['HTTP_AUTHORIZATION'] ?? '') !== 'Bearer ' . $token) {
    http_response_code(401);
    exit;
}
$body = json_decode(file_get_contents('php://input'), true) ?: [];
$videoId = preg_replace('/[^A-Za-z0-9_-]/', '', $body['videoId'] ?? '');
unset($body['videoId']);

$ch = curl_init('${API_URL}/v1/videos/' . $videoId . '/otp');
curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => [
        'Authorization: Apisecret ' . getenv('API_SECRET'),
        'Content-Type: application/json',
    ],
    CURLOPT_POSTFIELDS => json_encode($body),
]);
$answer = curl_exec($ch);
http_response_code(curl_getinfo($ch, CURLINFO_RESPONSE_CODE));
header('Content-Type: application/json');
echo $answer; // {"otp": "...", "playbackInfo": "..."}`;
}

/** A watch page a Moodle URL resource opens with the learner's details. */
export function moodleWatchCode(): string {
  return `<?php
// watch.php on your server, opened by a Moodle URL resource with these URL variables:
//   uid = "User id", name = "User full name", email = "User email", code = "Encrypted code"
// The encrypted code is md5(viewer IP + the URL module's secret phrase): it shows the link came
// from your Moodle, for this viewer's address.
$phrase = getenv('MOODLE_URL_SECRET_PHRASE');
if (!$phrase || !hash_equals(md5($_SERVER['REMOTE_ADDR'] . $phrase), $_GET['code'] ?? '')) {
    http_response_code(403);
    exit('Open this video from your course.');
}
$videoId = preg_replace('/[^A-Za-z0-9_-]/', '', $_GET['video'] ?? '');
$ch = curl_init('${API_URL}/v1/videos/' . $videoId . '/otp');
curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => [
        'Authorization: Apisecret ' . getenv('API_SECRET'),
        'Content-Type: application/json',
    ],
    CURLOPT_POSTFIELDS => json_encode([
        'ttl' => 300,
        'userId' => substr($_GET['uid'] ?? '', 0, 128),
        'name' => substr($_GET['name'] ?? '', 0, 100),
        'email' => substr($_GET['email'] ?? '', 0, 254),
        'annotate' => [['type' => 'rtext', 'text' => '{name} {email}', 'alpha' => '0.6']],
    ]),
]);
$data = json_decode(curl_exec($ch), true);
if (empty($data['otp'])) {
    exit('This video can\\'t be played right now.');
}
$src = '${PLAYER_URL}/v1/?otp=' . rawurlencode($data['otp'])
    . '&playbackInfo=' . rawurlencode($data['playbackInfo']);
header('Cache-Control: no-store');
?>
<!doctype html>
<meta name="viewport" content="width=device-width, initial-scale=1">
<iframe src="<?= htmlspecialchars($src) ?>" style="width:100%;aspect-ratio:16/9;border:0"
  allow="encrypted-media; autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>`;
}

export function reactNativeCode(): string {
  return `import { useRef } from 'react';
import {
  VaultstreamPlayer,
  type VaultstreamPlayerHandle,
} from '@vaultstream/mobile-sdk-react-native';

// Your server mints { otp, playbackInfo } with the API secret; the app never sees the secret.
export function Lesson({ otp, playbackInfo }: { otp: string; playbackInfo: string }) {
  const player = useRef<VaultstreamPlayerHandle>(null);
  return (
    <VaultstreamPlayer
      ref={player}
      style={{ width: '100%', aspectRatio: 16 / 9 }}
      otp={otp}
      playbackInfo={playbackInfo}
      baseUrl="https://app.example.com"
      player="3"
      onReady={({ duration }) => console.log('ready', duration)}
      onError={({ code, message }) => console.warn(code, message)}
    />
  );
}`;
}

export function flutterCode(): string {
  return `import 'package:vaultstream_player/vaultstream_player.dart';

// Your server mints { otp, playbackInfo } with the API secret; the app never sees the secret.
final controller = VaultstreamPlayerController();

VaultstreamPlayer(
  otp: otp,
  playbackInfo: playbackInfo,
  baseUrl: 'https://app.example.com',
  player: '3',
  controller: controller,
  onReady: (duration, qualities) => debugPrint('ready $duration'),
  onError: (code, message) => debugPrint('$code $message'),
);`;
}
