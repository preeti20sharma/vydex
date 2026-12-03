import { brand } from '@vaultstream/ui/brand';

import type { Feature } from './schema';

export const features: Feature[] = [
  // ------------------------------------------------------------------------- protect
  {
    slug: 'drm',
    name: 'DRM encryption',
    summary: 'Widevine, FairPlay and PlayReady, with keys released only to valid sessions.',
    icon: 'lock',
    group: 'protect',
    mock: 'player',
    hero: {
      eyebrow: 'Multi-DRM',
      title: 'Encrypted video that only plays for approved viewers',
      lede: `${brand.name} encrypts every video with Widevine, FairPlay and PlayReady. Decryption keys are released only to a playback session your server has approved.`,
    },
    highlights: [
      {
        title: 'Three DRM systems, one upload',
        body: 'Each video is packaged for Widevine, FairPlay and PlayReady, so Chrome, Firefox, Edge, Safari, Android and iOS each get the system they support.',
        icon: 'lock',
      },
      {
        title: 'Keys tied to a session',
        body: 'The licence server hands out keys only when the request carries a valid, unexpired OTP. A copied video URL on its own does not play.',
        icon: 'key',
      },
      {
        title: 'Fallback for older devices',
        body: 'Devices without DRM support receive AES-128 encrypted HLS, so the stream stays encrypted in transit and at rest.',
        icon: 'devices',
      },
      {
        title: 'Short-lived playback tokens',
        body: 'Your server requests an OTP for each viewer. It expires after 300 seconds by default, and you can set a shorter or longer lifetime per request.',
        icon: 'timer',
      },
      {
        title: 'Rules attached to each OTP',
        body: 'Add a watermark template, a user ID, IP or country limits, allowed domains and an expiry to any OTP before you hand it to the player.',
        icon: 'shield',
      },
      {
        title: 'Offline rentals on mobile',
        body: 'Set an offline rental duration on the OTP and the mobile SDKs store an encrypted copy that stops playing when the rental ends.',
        icon: 'download-off',
      },
    ],
    steps: [
      {
        title: 'Upload and encrypt',
        body: 'Upload a video. It is transcoded and encrypted for each DRM system before it reaches the CDN.',
      },
      {
        title: 'Request an OTP from your server',
        body: 'When a signed-in viewer opens a lesson or title, your server calls POST /v1/videos/{id}/otp with its API secret.',
      },
      {
        title: 'Play in an approved session',
        body: 'The player sends the OTP to the licence server, receives the keys for that session only and starts playback.',
      },
    ],
    specs: [
      { label: 'DRM systems', value: 'Widevine, FairPlay, PlayReady' },
      { label: 'Fallback', value: 'AES-128 encrypted HLS' },
      { label: 'Default OTP lifetime', value: '300 seconds' },
      {
        label: 'Per-OTP rules',
        value: 'Watermark, user ID, IP, country, domain, expiry, offline rental',
      },
      { label: 'Delivery formats', value: 'HLS, DASH' },
    ],
    faqs: [
      {
        q: 'Do I need my own DRM licence server?',
        a: `No. ${brand.name} connects to a DRM provider through its own adapter and runs the licence exchange for you. You only call the OTP endpoint from your server.`,
      },
      {
        q: 'What happens on a device that does not support DRM?',
        a: 'The player falls back to AES-128 encrypted HLS. The video is still encrypted, and the key is still released only to a valid playback session.',
      },
      {
        q: 'Does DRM stop screen recording?',
        a: 'DRM protects the stream and its keys. Screen recording is deterred by the dynamic watermark, which puts the viewer’s details on every frame so a leaked copy can be traced.',
      },
      {
        q: 'Can someone reuse an OTP from another page?',
        a: 'An OTP expires after its lifetime, and you can lock it to a user ID, an IP address and a list of allowed domains so it does not work elsewhere.',
      },
    ],
    related: ['dynamic-watermarking', 'piracy-detection', 'video-api'],
    seo: {
      title: 'Multi-DRM video encryption: Widevine, FairPlay, PlayReady',
      description: `Protect your videos with Widevine, FairPlay and PlayReady DRM. ${brand.name} releases keys only to playback sessions your server approves.`,
    },
  },

  // ------------------------------------------------------------------------- build
  {
    slug: 'video-api',
    name: 'Video API',
    summary: 'REST API, signed webhooks and licence policies to build video into your product.',
    icon: 'code',
    group: 'build',
    mock: 'code',
    hero: {
      eyebrow: 'REST API and webhooks',
      title: 'Upload, protect and play video from your own code',
      lede: `The ${brand.name} REST API covers uploads, playback OTPs, captions and licence policies. Signed webhooks tell your backend the moment something changes.`,
    },
    highlights: [
      {
        title: 'Playback OTPs in one call',
        body: 'POST /v1/videos/{id}/otp returns a short-lived OTP and playbackInfo for the player. Add watermark, user, IP, geo and domain rules in the same request.',
        icon: 'key',
      },
      {
        title: 'Signed webhooks',
        body: 'Receive video:ready, video:error, video:updated, video:deleted, caption and live events. Every payload is signed with HMAC so you can verify it came from us.',
        icon: 'webhook',
      },
      {
        title: 'Delivery log with replay',
        body: 'See every webhook delivery, its response code and its payload. Failed deliveries are retried, and you can replay any event by hand.',
        icon: 'search',
      },
      {
        title: 'Reusable licence policies',
        body: 'Define TTL, allowed countries, IP addresses, domains and offline rules once as a policy, then reuse it across OTP requests.',
        icon: 'shield',
      },
      {
        title: 'Scoped API keys',
        body: 'Issue keys with viewer, otpCreator, uploader or editor permissions, so a web server that only creates OTPs cannot delete your library.',
        icon: 'verified',
      },
      {
        title: 'Upload from anywhere',
        body: 'Upload files through the API, import from a public URL or pull a whole folder from an AWS S3 bucket.',
        icon: 'upload',
      },
    ],
    steps: [
      {
        title: 'Create an API key',
        body: 'Pick the permission level the key needs and store the secret on your server.',
      },
      {
        title: 'Upload and listen',
        body: 'Upload or import a video, then wait for the video:ready webhook before you publish it.',
      },
      {
        title: 'Issue OTPs at play time',
        body: 'When a viewer presses play, your server requests an OTP and passes it to the embed or the mobile SDK.',
      },
    ],
    specs: [
      { label: 'API style', value: 'REST, JSON, versioned at /v1' },
      { label: 'Webhook signing', value: 'HMAC' },
      { label: 'Key permissions', value: 'viewer, otpCreator, uploader, editor' },
      {
        label: 'Webhook events',
        value: 'video, poster, caption and live events (9 in total)',
      },
      { label: 'Default OTP lifetime', value: '300 seconds' },
    ],
    faqs: [
      {
        q: 'Can I call the API from the browser?',
        a: 'No. The API secret must stay on your server. Your server creates the OTP and sends only the OTP and playbackInfo to the browser.',
      },
      {
        q: 'What happens if my webhook endpoint is down?',
        a: 'Failed deliveries are retried automatically. You can also open the delivery log and replay any event once your endpoint is back.',
      },
      {
        q: 'How do licence policies relate to OTP options?',
        a: 'A policy is a saved, reusable set of playback rules. Use it to apply the same TTL, geo, IP, domain and offline settings everywhere instead of repeating them in each request.',
      },
    ],
    related: ['mobile-sdks', 'drm', 'wordpress-plugin'],
    seo: {
      title: 'Video API with signed webhooks and playback OTPs',
      description: `Use the ${brand.name} REST API to upload video, issue short-lived playback OTPs, manage captions and receive HMAC-signed webhooks.`,
    },
  },
  {
    slug: 'mobile-sdks',
    name: 'Mobile SDKs',
    summary:
      'Native Android and iOS players, plus React Native and Flutter, with offline downloads.',
    icon: 'phone',
    group: 'build',
    mock: 'devices',
    hero: {
      eyebrow: 'Android, iOS, cross-platform',
      title: 'Protected playback and offline viewing inside your app',
      lede: `Add the ${brand.name} player to native Android and iOS apps, or to React Native and Flutter projects. Viewers can download encrypted copies that expire on schedule.`,
    },
    highlights: [
      {
        title: 'Native and cross-platform',
        body: 'Use the native Android and iOS SDKs directly, or the React Native and Flutter wrappers that sit on top of them.',
        icon: 'devices',
      },
      {
        title: 'Encrypted offline downloads',
        body: 'Downloads are stored encrypted on the device and play only inside your app. Set how long a download stays playable with the offline rental duration.',
        icon: 'download-off',
      },
      {
        title: 'Same player profile as the web',
        body: 'The colours, controls, speed options and caption style you set in the player studio apply to your app as well.',
        icon: 'palette',
      },
      {
        title: 'Screen capture blocking',
        body: 'On Android the SDK sets FLAG_SECURE. On iOS it detects screen capture and pauses playback while recording is active.',
        icon: 'block',
      },
      {
        title: 'Device and app checks',
        body: 'Optional checks flag rooted or jailbroken devices, emulators, attached debuggers and modified app builds before playback starts.',
        icon: 'verified',
      },
    ],
    steps: [
      {
        title: 'Add the SDK',
        body: 'Install the Android, iOS, React Native or Flutter package and add the player view to a screen.',
      },
      {
        title: 'Fetch an OTP from your backend',
        body: 'Your backend calls the OTP endpoint for the signed-in user and returns the OTP and playbackInfo to the app.',
      },
      {
        title: 'Play or download',
        body: 'Pass both values to the player to stream, or start an encrypted download that expires after the rental period.',
      },
    ],
    specs: [
      { label: 'Native SDKs', value: 'Android, iOS' },
      { label: 'Cross-platform', value: 'React Native, Flutter' },
      { label: 'Offline', value: 'Encrypted downloads with expiry' },
      { label: 'Capture protection', value: 'Android FLAG_SECURE, iOS capture detection' },
      { label: 'DRM', value: 'Widevine on Android, FairPlay on iOS' },
    ],
    faqs: [
      {
        q: 'Can downloaded videos be copied off the phone?',
        a: 'Downloads are encrypted and only play inside your app through the SDK. A copied file has no keys and will not play elsewhere.',
      },
      {
        q: 'What happens when a rental expires?',
        a: 'The SDK stops playing the download once the offline rental duration set on the OTP has passed. The viewer needs a new OTP to watch again.',
      },
      {
        q: 'Do I need to build my own player controls?',
        a: 'No. The SDK ships a full player that follows your player profile. You can still listen to player events to update your own UI.',
      },
    ],
    related: ['app-integrity', 'custom-player', 'drm'],
    seo: {
      title: 'Secure video SDKs for Android, iOS, React Native and Flutter',
      description: `Add DRM playback and encrypted offline downloads to your app with the ${brand.name} SDKs for Android, iOS, React Native and Flutter.`,
    },
  },

  // ------------------------------------------------------------------------- stream
  {
    slug: 'custom-player',
    name: 'Custom player',
    summary: 'Design your player once in the player studio and use it on web and mobile.',
    icon: 'palette',
    group: 'stream',
    mock: 'player',
    hero: {
      eyebrow: 'Player studio',
      title: 'A video player that looks like your product',
      lede: 'Set colours, controls, captions, chapters and your logo in the player studio. The same profile drives the web embed and the mobile SDKs.',
    },
    highlights: [
      {
        title: 'Your colours and logo',
        body: 'Match the controls to your brand colours, place your logo and choose an end screen that points viewers to the next step.',
        icon: 'palette',
      },
      {
        title: 'Controls you choose',
        body: 'Show or hide each control, set the playback speed list, rename quality labels and turn keyboard shortcuts and AirPlay on or off.',
        icon: 'speed',
      },
      {
        title: 'Chapters and resume',
        body: 'Split long videos into chapters viewers can jump between, and offer to resume from where they stopped last time.',
        icon: 'chapters',
      },
      {
        title: 'Caption styling',
        body: 'Pick caption font size, colour and background so subtitles stay readable on any video.',
        icon: 'captions',
      },
      {
        title: 'Control it from your page',
        body: 'The player.js SDK uses postMessage to play, pause, seek and read events from the embedded iframe player.',
        icon: 'code',
      },
    ],
    steps: [
      {
        title: 'Build a profile',
        body: 'Open the player studio, adjust the look and controls and watch the preview update.',
      },
      {
        title: 'Assign it',
        body: 'Set the profile as your account default or pick it for specific videos or embeds.',
      },
      {
        title: 'Embed or ship',
        body: 'Use the iframe embed on the web or the mobile SDKs in your app. Both read the same profile.',
      },
    ],
    specs: [
      {
        label: 'Customisable',
        value: 'Colours, controls, speeds, captions, chapters, quality labels, logo, end screen',
      },
      { label: 'Platforms', value: 'Web iframe, Android, iOS, React Native, Flutter' },
      { label: 'Page control', value: 'player.js postMessage SDK' },
      { label: 'Extras', value: 'Resume prompt, keyboard shortcuts, AirPlay' },
    ],
    faqs: [
      {
        q: 'Do I need to write code to customise the player?',
        a: 'No. Everything in the player studio is point and click. Code is only needed if you want your page to control the player through player.js.',
      },
      {
        q: 'Can I use different players for different courses or shows?',
        a: 'Yes. Create as many profiles as you need and choose one per video or per embed.',
      },
      {
        q: 'Does customising the player weaken protection?',
        a: 'No. DRM, the dynamic watermark and domain rules apply whatever profile you use.',
      },
    ],
    related: ['subtitles', 'mobile-sdks', 'dynamic-watermarking'],
    seo: {
      title: 'Customisable secure video player for web and mobile',
      description: `Design a branded video player in the ${brand.name} player studio: colours, controls, chapters, captions and logo, shared by web and mobile.`,
    },
  },

  // ------------------------------------------------------------------------- protect
  {
    slug: 'dynamic-watermarking',
    name: 'Dynamic watermarking',
    summary: 'Show each viewer’s name, email or IP over the video to deter and trace leaks.',
    icon: 'watermark',
    group: 'protect',
    mock: 'watermark',
    hero: {
      eyebrow: 'Dynamic watermark',
      title: 'Put the viewer’s identity on every frame they watch',
      lede: 'Overlay each viewer’s name, email, user ID or IP address on the video. Screen recordings carry that mark, so a leaked copy points back to its source.',
    },
    highlights: [
      {
        title: 'Viewer details as variables',
        body: 'Write text layers using {name}, {email}, {userId}, {ip} and {date}. Each viewer sees their own values.',
        icon: 'fingerprint',
      },
      {
        title: 'Static or moving',
        body: 'Pin text to a corner or move it around the frame at an interval you set, so it cannot simply be cropped out.',
        icon: 'watermark',
      },
      {
        title: 'Style that fits the content',
        body: 'Set colour, opacity and size for each layer, so the mark is visible without getting in the way of the lesson or film.',
        icon: 'palette',
      },
      {
        title: 'Templates per OTP',
        body: 'Save watermark templates and choose one when your server creates the OTP. Different courses or tiers can use different marks.',
        icon: 'key',
      },
      {
        title: 'Works on web and mobile',
        body: 'The watermark is drawn on a canvas over the video in the web player and in the mobile SDKs.',
        icon: 'devices',
      },
    ],
    steps: [
      {
        title: 'Design a template',
        body: 'Add one or more text layers, choose variables and set style and movement.',
      },
      {
        title: 'Pass viewer details',
        body: 'When your server creates an OTP, include the template and the viewer’s user ID, name and email.',
      },
      {
        title: 'Every session is marked',
        body: 'The player draws the viewer’s own details over the video for the whole session.',
      },
    ],
    specs: [
      { label: 'Variables', value: '{name}, {email}, {userId}, {ip}, {date}' },
      { label: 'Modes', value: 'Static, moving' },
      { label: 'Styling', value: 'Colour, opacity, size, movement interval' },
      { label: 'Rendering', value: 'Canvas layer over the video' },
    ],
    faqs: [
      {
        q: 'Does a watermark stop screen recording?',
        a: 'It does not block recording on desktop. It deters it, because anyone sharing a recording also shares their own name or email, and it lets you trace a leak to an account.',
      },
      {
        q: 'Where does the viewer information come from?',
        a: 'Your server passes it when it creates the OTP. The IP and date are filled in automatically at playback.',
      },
      {
        q: 'Will the watermark distract viewers?',
        a: 'You control opacity, size and movement, so you can keep it light. Many teams use a faint moving mark that is easy to ignore while watching.',
      },
    ],
    related: ['drm', 'piracy-detection', 'app-integrity'],
    seo: {
      title: 'Dynamic video watermarking with viewer name, email and IP',
      description: `Overlay each viewer’s name, email, user ID or IP on your videos with ${brand.name}. Recordings carry the mark, so leaks can be traced.`,
    },
  },

  // ------------------------------------------------------------------------- stream
  {
    slug: 'video-hosting',
    name: 'Video hosting',
    summary: 'Upload, transcode to HLS and DASH up to 4K, organise and deliver over multiple CDNs.',
    icon: 'cloud',
    group: 'stream',
    mock: 'upload',
    hero: {
      eyebrow: 'Upload and hosting',
      title: 'Upload once and stream in every quality',
      lede: `Upload from your browser, a URL or an AWS S3 bucket. ${brand.name} transcodes each video into adaptive HLS and DASH and serves it from the CDN edge.`,
    },
    highlights: [
      {
        title: 'Resumable browser uploads',
        body: 'Large files upload in parts straight to storage. If the connection drops, the upload picks up where it stopped.',
        icon: 'upload',
      },
      {
        title: 'Import in bulk',
        body: 'Import a single file from a URL, or point to an AWS S3 bucket and bring in a whole library at once.',
        icon: 'cloud',
      },
      {
        title: 'Adaptive streaming up to 4K',
        body: 'Every video is transcoded into a ladder of qualities in HLS and DASH, so viewers on slow connections still get smooth playback.',
        icon: 'speed',
      },
      {
        title: 'Folders and tags',
        body: 'Organise videos by course, show or team with folders and tags, and set posters for each title.',
        icon: 'folder',
      },
      {
        title: 'Access rules at the edge',
        body: 'Signed CDN URLs, domain whitelists at account, video and API level, and country or IP allow and block lists.',
        icon: 'globe',
      },
      {
        title: 'Seven-day trash',
        body: 'Deleted videos stay in the trash for seven days, so a mistaken delete can be undone.',
        icon: 'timer',
      },
    ],
    steps: [
      {
        title: 'Upload or import',
        body: 'Drag files into the dashboard, paste a URL, connect an S3 bucket or upload through the API.',
      },
      {
        title: 'Automatic processing',
        body: 'Each file is transcoded, encrypted and given a poster. You get a video:ready webhook when it is done.',
      },
      {
        title: 'Embed and play',
        body: 'Embed the player on your site or use the SDKs. Video is delivered from multiple CDNs.',
      },
    ],
    specs: [
      { label: 'Upload methods', value: 'Browser, URL import, AWS S3 bulk import, API' },
      { label: 'Output formats', value: 'HLS, DASH' },
      { label: 'Maximum resolution', value: '4K' },
      { label: 'Delivery', value: 'Multi-CDN with signed URLs' },
      { label: 'Trash retention', value: '7 days' },
    ],
    faqs: [
      {
        q: 'Is there a file size limit for browser uploads?',
        a: 'Browser uploads use resumable multipart transfers, which are built for large files. Very large libraries are usually faster to bring in through an S3 bulk import.',
      },
      {
        q: 'Do I need to transcode videos before uploading?',
        a: 'No. Upload your source file and the qualities, formats and encryption are produced for you.',
      },
      {
        q: 'Can I restrict where my videos play?',
        a: 'Yes. Whitelist domains for the account, a single video or an API key, and allow or block countries and IP addresses.',
      },
    ],
    related: ['custom-player', 'drm', 'video-analytics'],
    seo: {
      title: 'Secure video hosting with HLS and DASH up to 4K',
      description: `Host your video library on ${brand.name}: resumable uploads, S3 bulk import, adaptive HLS and DASH up to 4K, and multi-CDN delivery.`,
    },
  },
  {
    slug: 'live-streaming',
    name: 'Live streaming',
    summary: 'RTMP and SRT ingest, low-latency HLS, chat and polls, recorded as protected VOD.',
    icon: 'live',
    group: 'stream',
    mock: 'live',
    hero: {
      eyebrow: 'Live',
      title: 'Run live classes and events with the same protection',
      lede: 'Stream from OBS, vMix or a hardware encoder over RTMP or SRT. Viewers get low-latency HLS, chat and polls, and the recording becomes an encrypted video.',
    },
    highlights: [
      {
        title: 'Ingest from your encoder',
        body: 'Send RTMP or SRT from OBS, vMix or a hardware encoder. Copy the stream URL and key from the dashboard.',
        icon: 'live',
      },
      {
        title: 'Low-latency HLS with DVR',
        body: 'Viewers stay close to real time, and can rewind within the stream if they join late or miss a point.',
        icon: 'speed',
      },
      {
        title: 'Live chat with moderation',
        body: 'Allow anonymous or signed-in chat, with moderation so hosts can keep the conversation on topic.',
        icon: 'chat',
      },
      {
        title: 'Polls and quizzes',
        body: 'Ask questions during the stream and show results to the audience.',
        icon: 'poll',
      },
      {
        title: 'Recording becomes protected VOD',
        body: 'When the stream ends, the recording is saved as an encrypted, watermarked video in your library.',
        icon: 'lock',
      },
      {
        title: 'Domain restriction',
        body: 'Live embeds respect your domain whitelist, so the stream only plays on your own site.',
        icon: 'globe',
      },
    ],
    steps: [
      {
        title: 'Create a stream',
        body: 'Create a live stream in the dashboard and copy the RTMP or SRT ingest details into your encoder.',
      },
      {
        title: 'Go live',
        body: 'Start the encoder. You get a live:started webhook and viewers on your page see the stream.',
      },
      {
        title: 'Publish the recording',
        body: 'When you stop, a live:ended webhook fires and the recording is processed into a protected video.',
      },
    ],
    specs: [
      { label: 'Ingest', value: 'RTMP, SRT' },
      { label: 'Playback', value: 'Low-latency HLS with DVR' },
      { label: 'Encoders', value: 'OBS, vMix, hardware encoders' },
      { label: 'Interaction', value: 'Chat, polls, quizzes' },
      { label: 'Recording', value: 'Encrypted, watermarked VOD' },
    ],
    faqs: [
      {
        q: 'Which encoder should I use?',
        a: 'Any encoder that sends RTMP or SRT works. OBS is free and a good place to start. vMix and hardware encoders suit larger productions.',
      },
      {
        q: 'Can only paying users watch my live class?',
        a: 'Yes. Restrict the stream to your domains and let only signed-in users into authenticated chat, the same way you protect recorded videos.',
      },
      {
        q: 'How soon is the recording available?',
        a: 'The recording is processed after the stream ends. You receive a webhook when it is ready, just like a normal upload.',
      },
    ],
    related: ['video-hosting', 'dynamic-watermarking', 'video-analytics'],
    seo: {
      title: 'Secure live streaming with RTMP, SRT and low-latency HLS',
      description: `Stream live classes and events with ${brand.name}: RTMP and SRT ingest, low-latency HLS, chat, polls and protected recordings.`,
    },
  },

  // ------------------------------------------------------------------------- build
  {
    slug: 'wordpress-plugin',
    name: 'WordPress plugin',
    summary: 'Embed protected videos with a shortcode. The API secret stays on your server.',
    icon: 'plugin',
    group: 'build',
    mock: 'code',
    hero: {
      eyebrow: 'WordPress and LMS',
      title: 'Protected video on WordPress with a shortcode',
      lede: `Install the ${brand.name} plugin, add your API secret and place a shortcode in any post or lesson. Signed-in users see their own details in the watermark.`,
    },
    highlights: [
      {
        title: 'Shortcode embeds',
        body: 'Paste a shortcode with the video ID into a post, page or lesson. No player code to write.',
        icon: 'code',
      },
      {
        title: 'Secret stays server-side',
        body: 'The plugin asks your own WordPress server for an OTP, so the API secret is never sent to the browser.',
        icon: 'lock',
      },
      {
        title: 'Watermark from the logged-in user',
        body: 'The plugin fills the watermark with the signed-in user’s name, email and ID, so every session is traceable.',
        icon: 'watermark',
      },
      {
        title: 'Works with course plugins',
        body: 'Shortcodes work inside the lesson content of WordPress course plugins, so videos follow your existing access rules.',
        icon: 'school',
      },
      {
        title: 'Moodle and other LMS guides',
        body: 'Step-by-step guides cover Moodle and other learning platforms.',
        icon: 'support',
      },
    ],
    steps: [
      {
        title: 'Install the plugin',
        body: 'Add the plugin from your WordPress admin and paste in an API key with otpCreator permission.',
      },
      {
        title: 'Add a shortcode',
        body: `Place [${brand.name.toLowerCase()} id="..."] where the video should appear.`,
      },
      {
        title: 'Viewers watch',
        body: 'On each page view the plugin fetches an OTP for the signed-in user and the player starts with their watermark.',
      },
    ],
    specs: [
      { label: 'Embed method', value: 'Shortcode with video ID' },
      { label: 'OTP source', value: 'Your WordPress server' },
      { label: 'Watermark data', value: 'Logged-in user name, email, ID' },
      { label: 'LMS guides', value: 'Moodle and others' },
    ],
    faqs: [
      {
        q: 'Do I need a developer to set this up?',
        a: 'No. Installing the plugin, pasting the key and adding shortcodes takes a few minutes in the WordPress admin.',
      },
      {
        q: 'What do visitors who are not logged in see?',
        a: 'Access is controlled by your site. If your course or membership plugin hides the lesson from logged-out visitors, the video is hidden too.',
      },
      {
        q: 'Is my API secret safe in WordPress?',
        a: 'It is stored in your WordPress settings on the server and used only for server-side OTP requests. It never appears in page source.',
      },
    ],
    related: ['dynamic-watermarking', 'video-api', 'custom-player'],
    seo: {
      title: 'WordPress plugin for DRM-protected video',
      description: `Embed encrypted, watermarked videos in WordPress posts and lessons with the ${brand.name} plugin. The API secret never reaches the browser.`,
    },
  },

  // ------------------------------------------------------------------------- stream
  {
    slug: 'subtitles',
    name: 'Subtitles and captions',
    summary: 'Upload SRT or WebVTT files, or generate AI captions on upload and edit them.',
    icon: 'captions',
    group: 'stream',
    mock: 'captions',
    hero: {
      eyebrow: 'Captions',
      title: 'Captions in every language your viewers need',
      lede: 'Upload subtitle files in as many languages as you like, or let speech recognition draft captions when a video is uploaded. Edit them, style them and let viewers search them.',
    },
    highlights: [
      {
        title: 'AI captions on upload',
        body: 'Whisper-based speech recognition generates a caption track when each video is processed. Review and correct it in the editor.',
        icon: 'bolt',
      },
      {
        title: 'Many languages',
        body: 'Upload SRT or WebVTT files for each language. Viewers pick the one they want in the player.',
        icon: 'translate',
      },
      {
        title: 'Search inside a video',
        body: 'Viewers can search the captions from the player and jump to the moment a word is spoken.',
        icon: 'search',
      },
      {
        title: 'Readable styling',
        body: 'Set caption size, colour and background in your player profile.',
        icon: 'palette',
      },
    ],
    steps: [
      {
        title: 'Upload the video',
        body: 'Speech recognition creates a draft caption track as part of processing.',
      },
      {
        title: 'Edit or add languages',
        body: 'Correct the draft in the editor and upload extra SRT or WebVTT files for other languages.',
      },
      {
        title: 'Publish',
        body: 'Captions appear in the player straight away. A caption:generated or caption:uploaded webhook lets your system know.',
      },
    ],
    specs: [
      { label: 'Caption formats', value: 'SRT, WebVTT' },
      { label: 'Automatic captions', value: 'Whisper-based speech recognition' },
      { label: 'Player features', value: 'Language menu, caption search, styling' },
      { label: 'Webhooks', value: 'caption:uploaded, caption:generated' },
    ],
    faqs: [
      {
        q: 'How accurate are AI captions?',
        a: 'Accuracy depends on audio quality, accents and specialist terms. Treat the AI track as a first draft and review it before publishing.',
      },
      {
        q: 'Can I add captions through the API?',
        a: 'Yes. Upload caption files with the API and listen for the caption webhooks to know when they are live.',
      },
      {
        q: 'Do captions work in the mobile SDKs?',
        a: 'Yes. Caption tracks and styling from your player profile apply in the mobile SDKs too.',
      },
    ],
    related: ['custom-player', 'video-hosting', 'video-api'],
    seo: {
      title: 'Video subtitles and AI captions in many languages',
      description: `Add captions to protected videos with ${brand.name}: upload SRT or WebVTT, generate AI captions on upload, edit them and let viewers search.`,
    },
  },

  // ------------------------------------------------------------------------- insights
  {
    slug: 'video-analytics',
    name: 'Video analytics',
    summary: 'Views, watch time per viewer, devices, countries and drop-off for every video.',
    icon: 'analytics',
    group: 'insights',
    mock: 'analytics',
    hero: {
      eyebrow: 'Analytics',
      title: 'See who watched, for how long and where',
      lede: 'Track views and watch time for each video and each viewer. See where people stop watching, which devices they use and which playback attempts were blocked.',
    },
    highlights: [
      {
        title: 'Watch time per viewer',
        body: 'See how long each user ID spent on each video, which helps with course completion and engagement reviews.',
        icon: 'timer',
      },
      {
        title: 'Drop-off heatmap',
        body: 'Spot the exact part of a video where viewers leave or rewatch, and fix the content that loses them.',
        icon: 'analytics',
      },
      {
        title: 'Devices, browsers and countries',
        body: 'Break down views by device type, browser and country to plan formats and support.',
        icon: 'globe',
      },
      {
        title: 'Blocked playback',
        body: 'See playback attempts that were stopped by domain, geo, IP or OTP rules.',
        icon: 'block',
      },
      {
        title: 'Bandwidth and storage',
        body: 'Follow bandwidth and storage use over time so there are no surprises on your bill.',
        icon: 'cloud',
      },
      {
        title: 'CSV export',
        body: 'Export any report to CSV to use in your own spreadsheets or BI tools.',
        icon: 'folder',
      },
    ],
    steps: [
      {
        title: 'Pass a user ID',
        body: 'Include the viewer’s user ID in each OTP so watch time is recorded per person.',
      },
      {
        title: 'Viewers watch',
        body: 'The player reports views, watch time and progress as people watch.',
      },
      {
        title: 'Review and export',
        body: 'Open account-wide or per-video reports in the dashboard and export them to CSV.',
      },
    ],
    specs: [
      { label: 'Metrics', value: 'Views, watch time, per-viewer watch time, drop-off' },
      { label: 'Breakdowns', value: 'Device, browser, country' },
      { label: 'Usage', value: 'Bandwidth, storage' },
      { label: 'Security', value: 'Blocked playback attempts' },
      { label: 'Export', value: 'CSV' },
    ],
    faqs: [
      {
        q: 'Can I see what a single student watched?',
        a: 'Yes, if you pass a user ID when creating the OTP. Per-viewer reports then show watch time for each video.',
      },
      {
        q: 'Who on my team can see analytics?',
        a: 'Owners and Admins see everything. The Analyst role gives access to reports without upload or billing rights.',
      },
      {
        q: 'Can I get the data into my own tools?',
        a: 'Export any report as CSV from the dashboard.',
      },
    ],
    related: ['piracy-detection', 'video-hosting', 'custom-player'],
    seo: {
      title: 'Video analytics: watch time per viewer and drop-off',
      description: `Track views, per-viewer watch time, drop-off, devices, countries and blocked playback for every video in ${brand.name}, with CSV export.`,
    },
  },

  // ------------------------------------------------------------------------- protect
  {
    slug: 'piracy-detection',
    name: 'Piracy detection',
    summary: 'Find accounts sharing logins or ripping video, scored by severity, then act.',
    icon: 'radar',
    group: 'protect',
    mock: 'piracy',
    hero: {
      eyebrow: 'Piracy tracker',
      title: 'Find the accounts behind suspicious playback',
      lede: 'The piracy tracker groups blocked and suspicious sessions by viewer, scores each one and shows the timeline. Block a user or IP, send a warning or export the evidence.',
    },
    highlights: [
      {
        title: 'Reasons you can read',
        body: 'Each blocked session lists why: sessions from many countries at once, a headless browser, a domain not on your whitelist, or screen capture tools on mobile.',
        icon: 'search',
      },
      {
        title: 'Severity score and priority',
        body: 'Every viewer gets a score from 0 to 100 and a Low, Medium or High priority, so you review the worst cases first.',
        icon: 'radar',
      },
      {
        title: 'Session timeline',
        body: 'See each session’s IP address, device fingerprint, user agent and country in order.',
        icon: 'fingerprint',
      },
      {
        title: 'Act from one screen',
        body: 'Block the user ID, block the IP, send a warning or export the record as CSV.',
        icon: 'gavel',
      },
      {
        title: 'Watch-time rules',
        body: 'Give each folder or course a watch-time allowance over a window, 180 days by default, and block accounts that exceed it automatically if you choose.',
        icon: 'timer',
      },
    ],
    steps: [
      {
        title: 'Sessions are checked',
        body: 'Every playback request is checked against your OTP, domain, geo and device rules.',
      },
      {
        title: 'Suspicious viewers are scored',
        body: 'Blocked and unusual sessions are grouped by viewer and given a severity score and priority.',
      },
      {
        title: 'You decide',
        body: 'Review the timeline, then block, warn or export. Auto-block rules can handle clear cases for you.',
      },
    ],
    specs: [
      { label: 'Severity score', value: '0 to 100' },
      { label: 'Priority levels', value: 'Low, Medium, High' },
      { label: 'Session data', value: 'IP, device fingerprint, user agent, country' },
      { label: 'Actions', value: 'Block user ID, block IP, warn, export CSV' },
      { label: 'Default watch-time window', value: '180 days' },
    ],
    faqs: [
      {
        q: 'Will this block honest users who travel?',
        a: 'The flag is for concurrent sessions from many countries, not one person changing location. You can review every case before acting, and auto-block is optional.',
      },
      {
        q: 'How do watch-time rules work?',
        a: 'Set how many hours a viewer may watch a folder or course within a window. Accounts that go over are flagged, or blocked if you turn on auto-block.',
      },
      {
        q: 'Can I prove an account was shared?',
        a: 'The timeline shows the IPs, devices and countries used by each account. Export it as CSV to keep a record or share with your support team.',
      },
    ],
    related: ['dynamic-watermarking', 'drm', 'video-analytics'],
    seo: {
      title: 'Video piracy detection and account sharing alerts',
      description: `Spot shared logins, headless browsers and screen capture tools with the ${brand.name} piracy tracker. Score, review and block suspicious viewers.`,
    },
  },
  {
    slug: 'app-integrity',
    name: 'App integrity',
    summary: 'Stop playback on rooted devices, emulators, debuggers and tampered app builds.',
    icon: 'verified',
    group: 'protect',
    mock: 'app-integrity',
    hero: {
      eyebrow: 'Mobile app security',
      title: 'Only play video in your genuine app on trusted devices',
      lede: 'The mobile SDKs check the device and the app before playback. Rooted phones, emulators, debuggers and modified builds can be refused, and screen capture is blocked or paused.',
    },
    highlights: [
      {
        title: 'Rooted and jailbroken devices',
        body: 'Detect devices where the operating system’s protections have been removed and refuse playback on them.',
        icon: 'phone',
      },
      {
        title: 'Emulator detection',
        body: 'Recognise playback running in an emulator, a common setup for automated ripping.',
        icon: 'devices',
      },
      {
        title: 'Signature and tamper checks',
        body: 'Verify that the app’s signature matches your release build, so repackaged copies of your app cannot play.',
        icon: 'verified',
      },
      {
        title: 'Debugger detection',
        body: 'Stop playback when a debugger is attached to the app process.',
        icon: 'search',
      },
      {
        title: 'Screen capture protection',
        body: 'Android uses FLAG_SECURE to block screenshots and recordings. On iOS, playback pauses while screen capture is active.',
        icon: 'block',
      },
    ],
    steps: [
      {
        title: 'Turn on the checks',
        body: 'Enable the integrity checks you need when you set up the mobile SDK.',
      },
      {
        title: 'Checks run before play',
        body: 'The SDK inspects the device and the app each time playback starts.',
      },
      {
        title: 'Failures are blocked and logged',
        body: 'Playback is refused and the session appears in the piracy tracker with the reason.',
      },
    ],
    specs: [
      { label: 'Device checks', value: 'Root, jailbreak, emulator, debugger' },
      { label: 'App checks', value: 'Signature and tamper verification' },
      { label: 'Android capture', value: 'FLAG_SECURE' },
      { label: 'iOS capture', value: 'Capture detection, playback pauses' },
      { label: 'Platforms', value: 'Android, iOS, React Native, Flutter' },
    ],
    faqs: [
      {
        q: 'Do the checks work in React Native and Flutter apps?',
        a: 'Yes. The React Native and Flutter wrappers sit on top of the native Android and iOS SDKs, so the same checks run underneath.',
      },
      {
        q: 'Why does iOS pause rather than block recording?',
        a: 'iOS lets apps detect screen capture but not prevent it. The SDK pauses playback while capture is active and resumes when it stops.',
      },
      {
        q: 'Where do I see failed checks?',
        a: 'Blocked sessions appear in the piracy tracker with the check that failed, along with the device and app details.',
      },
    ],
    related: ['mobile-sdks', 'piracy-detection', 'drm'],
    seo: {
      title: 'Mobile app integrity checks for secure video playback',
      description: `Refuse playback on rooted devices, emulators, debuggers and tampered builds with the ${brand.name} mobile SDKs, and block screen capture.`,
    },
  },
];
