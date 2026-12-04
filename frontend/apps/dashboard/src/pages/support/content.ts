/**
 * Static Support page content: troubleshooting guides for playback and upload problems, and the
 * tutorial library (each tutorial opens a page of the docs site). Edit here; no API involved.
 */
import type { DOCS } from '../../lib/links';

export interface Guide {
  id: string;
  title: string;
  /** Checks to run, in order. */
  steps: string[];
  docs?: keyof typeof DOCS;
}

export const PLAYBACK_GUIDES: Guide[] = [
  {
    id: 'black-screen',
    title: 'The player stays black or shows "This video can’t be played right now"',
    steps: [
      'Check that your plan is in force: the banner at the top of the dashboard says if it ended. An ended plan stops every video.',
      'Check this month’s bandwidth on the Billing page. Past the allowance plus the grace margin, new views pause until you add a top-up pack or the next month starts.',
      'Open the video in the library and confirm its status is Ready.',
      'Mint a fresh OTP: OTPs expire (5 minutes by default) and a reused page may hold an old one.',
    ],
    docs: 'quickstart',
  },
  {
    id: 'domain',
    title: 'It plays on one site but not on another',
    steps: [
      'Add the site to the domain whitelist (Security → Domain whitelist), or to the OTP’s whitelisthref.',
      'Make sure the page sends a Referer: a strict Referrer-Policy (no-referrer) can hide the site, and playback is then refused.',
    ],
    docs: 'accountSecurity',
  },
  {
    id: 'geo',
    title: 'Some viewers are refused (country or IP)',
    steps: [
      'Look up the viewer in the Piracy tracker: blocked sessions show the reason.',
      'Check Security → Countries and IPs and the OTP’s ipGeo rules.',
      'Viewers on a VPN appear in the VPN’s country.',
    ],
    docs: 'policies',
  },
  {
    id: 'safari',
    title: 'Playback fails on iPhone, iPad or Safari',
    steps: [
      'Safari uses encrypted HLS. Make sure the embed has allow="encrypted-media" and allowfullscreen.',
      'Low Power Mode and content blockers can stop autoplay: ask the viewer to press play.',
      'For FairPlay, see Security → iOS/Safari playback.',
    ],
    docs: 'playerParameters',
  },
  {
    id: 'buffering',
    title: 'Videos buffer or look blurry',
    steps: [
      'The player picks a quality from the viewer’s connection. Check the quality menu.',
      'Test the stream on another network to rule out the viewer’s connection.',
      'Very long first loads usually mean the viewer is far from a CDN edge; contact us with the viewer’s country.',
    ],
  },
];

export const UPLOAD_GUIDES: Guide[] = [
  {
    id: 'stuck',
    title: 'An upload is stuck or fails part way',
    steps: [
      'Keep the tab open until the upload finishes. If it fails, start the upload again from the library.',
      'Very large files on slow connections take a while at 99% while the browser completes the upload.',
      'Corporate proxies sometimes block direct uploads to storage. Try another network.',
    ],
    docs: 'uploading',
  },
  {
    id: 'storage',
    title: '"Your storage is full" or "This file is larger than your remaining storage"',
    steps: [
      'Storage counts every encoded rendition, usually 2 to 4 times the source file.',
      'Empty the trash: trashed videos keep using storage until they are purged after 7 days.',
      'Add a storage top-up pack on the Billing page, or move to a larger plan.',
    ],
  },
  {
    id: 'processing',
    title: 'A video failed processing',
    steps: [
      'Open the video: the error message says what went wrong (for example a file with no video track).',
      'Re-export the file as MP4 (H.264 and AAC) and upload it again.',
    ],
    docs: 'uploading',
  },
  {
    id: 'import',
    title: 'Importing from a URL does not start',
    steps: [
      'The URL must be publicly reachable (no sign-in) and point at the video file itself.',
      'Links to private network addresses are refused for security.',
    ],
    docs: 'uploading',
  },
];

export interface Tutorial {
  title: string;
  description: string;
  docs: keyof typeof DOCS;
  minutes: number;
}

export const TUTORIALS: Tutorial[] = [
  {
    title: 'Quickstart',
    description: 'Upload a video, mint an OTP on your server and embed the player.',
    docs: 'quickstart',
    minutes: 10,
  },
  {
    title: 'Uploading from your server',
    description: 'Multipart uploads, URL imports and the upload webhooks.',
    docs: 'uploading',
    minutes: 8,
  },
  {
    title: 'OTPs and security policies',
    description: 'TTL, domains, IP and country rules, and dynamic watermarks per viewer.',
    docs: 'policies',
    minutes: 12,
  },
  {
    title: 'Customising the player',
    description: 'URL parameters, themes and the player profile options.',
    docs: 'playerParameters',
    minutes: 6,
  },
  {
    title: 'Controlling the player with player.js',
    description: 'Play, pause, seek and listen to events from your page.',
    docs: 'playerSdk',
    minutes: 7,
  },
  {
    title: 'Captions and chapters',
    description: 'Upload subtitles, generate them automatically, add chapter markers.',
    docs: 'captions',
    minutes: 5,
  },
  {
    title: 'Webhooks',
    description: 'Get told when videos are ready, with signed, retried deliveries.',
    docs: 'webhooks',
    minutes: 6,
  },
  {
    title: 'Analytics and piracy tracking',
    description: 'Read the reports and act on flagged viewers.',
    docs: 'piracy',
    minutes: 8,
  },
];
