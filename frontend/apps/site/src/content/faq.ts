import { brand } from '@vaultstream/ui/brand';

import type { FaqCategory } from './schema';

export const faqCategories: FaqCategory[] = [
  {
    id: 'getting-started',
    title: 'Getting started',
    description: 'Creating an account, uploading your first video and putting it on your site.',
    icon: 'rocket',
    items: [
      {
        q: `What is ${brand.name}?`,
        a: `${brand.name} is a video hosting service for content you do not want copied or shared. It encrypts your videos, draws each viewer's identity over the picture, and only plays a video after your own server has approved the viewer.`,
      },
      {
        q: 'How do I upload videos?',
        a: 'You can drag files into the browser uploader, which resumes interrupted uploads, or import from a public URL or an AWS S3 bucket. Developers can also upload through the API.',
      },
      {
        q: 'Which file formats can I upload?',
        a: 'Upload the highest-quality master file you have, such as an MP4 export from your editor. Each video is transcoded into several qualities, up to 4K, and packaged as HLS and DASH for adaptive streaming.',
      },
      {
        q: 'How long does processing take?',
        a: 'It depends on the length and resolution of the file. The dashboard shows the status of each video, and a webhook can tell your server as soon as it is ready to play.',
      },
      {
        q: 'How do I put a video on my website?',
        a: 'Your server asks the API for a one-time playback token for the signed-in viewer, then your page loads the player with that token. If you use WordPress, the plugin does this for you with a shortcode.',
      },
      {
        q: 'Does it work with my LMS?',
        a: 'Yes, as long as the LMS can run a small piece of server code or a plugin to request playback tokens. There is a WordPress plugin and setup guides for Moodle and other learning platforms.',
      },
      {
        q: 'Can I move an existing library?',
        a: 'Yes. You can import from an AWS S3 bucket, pull files from URLs, or script the move with the upload API. Each imported video is transcoded and encrypted like any other upload.',
      },
    ],
  },
  {
    id: 'security',
    title: 'Security and piracy',
    description:
      'Encryption, watermarking, access rules and what happens when someone tries to share a video.',
    icon: 'shield',
    items: [
      {
        q: 'Which DRM do you use?',
        a: 'Our own. Every video is encrypted and our licence service releases keys only to approved playback sessions: ClearKey for DASH in Chrome, Edge and Firefox, and AES-128 for HLS in Safari and on iPhone. We do not use Widevine, FairPlay or PlayReady, so if a content licence names one of them, talk to us first.',
      },
      {
        q: 'Can someone download my videos?',
        a: 'Ordinary download tools do not get a playable file, because the content is encrypted and decryption keys are only released to a valid, short-lived playback session. A determined expert can still get around protection in a browser, which is why the watermark matters. Each session is tied to a token your server created for one viewer.',
      },
      {
        q: 'Can viewers still screen record?',
        a: 'Screen recording cannot be fully prevented in a web browser. A moving watermark with the viewer’s name, email or ID makes a recording traceable and discourages sharing, and the mobile SDKs can block screen capture inside your app.',
      },
      {
        q: 'What does the dynamic watermark show?',
        a: 'Any mix of the viewer’s name, email, user ID, IP address and the date. You choose whether it stays in place or moves across the frame, and set its colour, opacity, size and how often it moves.',
      },
      {
        q: 'Can I limit where videos play?',
        a: 'Yes. A domain whitelist stops playback on sites you have not listed, and country and IP rules allow or block regions and networks. Each playback token can add its own IP, country or domain limits.',
      },
      {
        q: 'How do I find out who is sharing access?',
        a: 'The piracy tracker lists viewers with blocked sessions, the reason for each block, a severity score from 0 to 100 and a session timeline. From there you can block the user or IP, send a warning or export the list as CSV.',
      },
      {
        q: 'What happens when I delete a video?',
        a: 'It stops playing straight away, everywhere it is embedded. The video stays in the trash for 7 days in case you need to restore it.',
      },
    ],
  },
  {
    id: 'playback',
    title: 'Player and playback',
    description: 'Devices, the custom player, mobile apps, offline viewing and captions.',
    icon: 'devices',
    items: [
      {
        q: 'Which browsers and devices are supported?',
        a: 'Current versions of Chrome, Firefox, Edge and Safari on desktop and mobile, plus Android and iOS apps through the native SDKs. Each browser gets the encrypted format it supports.',
      },
      {
        q: 'Can I change how the player looks?',
        a: 'Yes. In the player studio you save player profiles with your colours, logo, controls and speed options. One profile is the default for every embed, and you can pick another per video or per page.',
      },
      {
        q: 'Do you have mobile SDKs?',
        a: 'There are SDKs for Android, iOS, React Native and Flutter. They use the same player profiles and security settings as the web player, and can add app integrity checks.',
      },
      {
        q: 'Can viewers watch offline?',
        a: 'On plans with offline downloads, viewers can save videos inside your app. The files stay encrypted, cannot be opened outside the app and expire on the date you set.',
      },
      {
        q: 'How do captions work?',
        a: 'You can upload SRT or WebVTT files in any language, or have captions generated automatically on upload. AI captions can be edited in the dashboard before or after you publish them.',
      },
      {
        q: 'How do videos load quickly for viewers far away?',
        a: 'Videos are delivered over several CDNs with adaptive bitrate streaming. The player picks the quality that suits each viewer’s connection and switches as conditions change.',
      },
    ],
  },
  {
    id: 'pricing-billing',
    title: 'Pricing and billing',
    description: 'Plans, the free trial, usage limits and how payment works.',
    icon: 'payments',
    items: [
      {
        q: 'Is there a free trial?',
        a: 'Yes. The trial lasts 30 days and includes every feature, with 5 GB of bandwidth and up to 4 videos. No card is needed to start.',
      },
      {
        q: 'How are plans billed?',
        a: 'Plans are paid quarterly or yearly, and yearly billing costs less. Each plan sets your monthly bandwidth, storage and team seats.',
      },
      {
        q: 'What happens if I use more bandwidth than my plan includes?',
        a: 'We never charge overage automatically. You get a warning at 80% and again at 100% of your allowance, and you can buy a top-up pack from the dashboard if you need more.',
      },
      {
        q: 'What counts as storage?',
        a: 'Storage counts every encoded rendition of your videos, which is usually 2 to 4 times the size of the source file. If you go over, existing videos keep playing and new uploads pause until you add space.',
      },
      {
        q: 'Can I change plans later?',
        a: 'Yes, you can move up or down from the billing page. Your videos, players and settings stay as they are.',
      },
      {
        q: 'Who on my team can see invoices?',
        a: 'Owners and people with the Billing role. Other roles are Admin, Uploader and Analyst, and the number of seats depends on your plan.',
      },
    ],
  },
  {
    id: 'developers',
    title: 'Developers and API',
    description: 'Playback tokens, API keys, webhooks and the player SDK.',
    icon: 'code',
    items: [
      {
        q: 'How does playback authorisation work?',
        a: 'Your server calls `POST /v1/videos/{id}/otp` with your API secret and receives a one-time password and playbackInfo. The player needs both to start, and the OTP expires after 300 seconds by default.',
      },
      {
        q: 'What can I set on each OTP?',
        a: 'You can attach the watermark text, the viewer’s user ID, IP, country or domain limits, and a rental period for offline viewing. The TTL is configurable if 300 seconds does not suit your flow.',
      },
      {
        q: 'Which API key levels are there?',
        a: 'Keys can be scoped to viewer, otpCreator, uploader or editor. Give each service the narrowest level it needs, for example an otpCreator key on the server that only starts playback.',
      },
      {
        q: 'How do webhooks work?',
        a: 'Webhooks notify your server about events such as a finished upload. Each request is signed with HMAC so you can verify it, failed deliveries are retried, and you can replay any event from the dashboard.',
      },
      {
        q: 'Can I control the player from my own code?',
        a: 'Yes. The `player.js` SDK talks to the embedded player over postMessage, so you can play, pause, seek and listen for events from your page.',
      },
      {
        q: 'Where is the documentation?',
        a: 'The docs site has quick-start guides for each platform and a full API reference with request and response examples.',
      },
    ],
  },
  {
    id: 'live',
    title: 'Live streaming',
    description: 'Ingest, latency, interaction and recordings for live classes and events.',
    icon: 'live',
    items: [
      {
        q: 'How do I send a live stream?',
        a: 'Point any RTMP or SRT encoder at the ingest URL and stream key from the dashboard. OBS, vMix, hardware encoders and phone apps all work.',
      },
      {
        q: 'How much delay is there?',
        a: 'With low-latency HLS the delay is usually about 3 to 6 seconds from camera to screen. Low-latency mode is included from the Live Growth plan upwards.',
      },
      {
        q: 'Can viewers rewind a live stream?',
        a: 'Yes. DVR lets viewers scrub back during the stream and then return to the live edge.',
      },
      {
        q: 'Are live streams protected?',
        a: 'Live streams can use domain restrictions and the dynamic watermark on every plan, and DRM on higher live plans. Playback still needs an OTP from your server, as with on-demand video.',
      },
      {
        q: 'Can I interact with viewers?',
        a: 'Live chat, polls and quizzes run alongside the player. You can push a question to everyone and show the results while the stream is running.',
      },
      {
        q: 'What happens to the stream afterwards?',
        a: 'Each stream is recorded to an on-demand video with encryption and watermarking applied, so you can publish the replay without another upload.',
      },
    ],
  },
];
