/**
 * Free tools on the marketing site. Each runs entirely in the visitor's browser. Order here is the
 * order on the tools index, in the menus and in the "More tools" list.
 */
import type { Tool } from './schema';

export const tools: Tool[] = [
  {
    slug: 'vod-bandwidth-calculator',
    name: 'VOD bandwidth calculator',
    summary: 'Estimate the data your on-demand videos use each month',
    icon: 'calculate',
    hero: {
      title: 'Video bandwidth calculator',
      lede: 'Pick a resolution, enter how many people watch and for how long, and see how much data your on-demand videos will use.',
    },
    chips: ['Free', 'No sign-up', 'Instant results'],
    pitch: {
      title: 'Bandwidth is only half the bill',
      body: 'Every plan includes encrypted delivery, a viewer watermark and the custom player, so the number you just worked out is the number you plan around.',
    },
    notes: [
      {
        title: 'How the estimate works',
        body: 'Each viewer downloads the stream at its bitrate for as long as they watch. Bitrate in kilobits per second, times seconds watched, divided by 8 gives kilobytes; we then convert to megabytes and gigabytes.',
      },
      {
        title: 'Choosing a bitrate',
        body: 'The presets are typical averages for H.264 video at each resolution. Fast-moving footage such as sport needs more; slides and talking heads need less. If you know your encoder settings, type the exact number.',
      },
      {
        title: 'Adaptive streaming lowers the real figure',
        body: 'Players switch to lower renditions on slow connections and small screens, so most audiences use less than the top-rendition estimate. Treat the result as a ceiling.',
      },
    ],
    seo: {
      title: 'Video bandwidth calculator for on-demand streaming',
      description:
        'Free calculator: choose a resolution or bitrate, set viewers and minutes watched, and get per-viewer and total data use for your on-demand videos.',
    },
  },
  {
    slug: 'live-bandwidth-calculator',
    name: 'Live bandwidth calculator',
    summary: 'Data use and peak delivery rate for a live stream',
    icon: 'live',
    hero: {
      title: 'Live streaming bandwidth calculator',
      lede: 'Enter your stream quality, the audience you expect at the same moment and how long you will be live. See the data used and the delivery rate you need at peak.',
    },
    chips: ['Free', 'No sign-up', 'Instant results'],
    pitch: {
      title: 'Go live without the guesswork',
      body: 'Live plans include RTMP and SRT ingest, chat, domain restriction and recording to an encrypted video, sized by concurrent viewers.',
    },
    notes: [
      {
        title: 'How the estimate works',
        body: 'Every concurrent viewer is assumed to watch the whole stream at the chosen bitrate. Data per viewer is bitrate times duration; the total multiplies that by the audience.',
      },
      {
        title: 'Peak delivery rate',
        body: 'Bitrate times concurrent viewers is the throughput your delivery network must sustain at the busiest moment. It matters more than total data when you choose an ingest and CDN setup.',
      },
      {
        title: 'Plan for the peak, not the average',
        body: 'Live audiences arrive in waves. Use the largest number you expect to be watching at once, and add headroom for a popular moment.',
      },
    ],
    seo: {
      title: 'Live streaming bandwidth calculator',
      description:
        'Free calculator for live events: set bitrate, concurrent viewers and stream length to see data per viewer, total data and the peak delivery rate.',
    },
  },
  {
    slug: 'video-compressor',
    name: 'Video compressor',
    summary: 'Shrink a video file in your browser, no upload needed',
    icon: 'compress',
    hero: {
      title: 'Compress a video in your browser',
      lede: 'Make a video file smaller before you send or upload it. Pick a quality, start, and download the result. Your file never leaves this device.',
    },
    chips: ['Free', 'Files stay on your device', 'MP4 output'],
    pitch: {
      title: 'Skip compression altogether',
      body: 'Upload the original and we create every rendition for adaptive streaming, then encrypt and watermark it for each viewer.',
    },
    notes: [
      {
        title: 'Private by design',
        body: 'The video is decoded and re-encoded by your browser using its built-in WebCodecs encoders. Nothing is uploaded; closing the tab discards everything.',
      },
      {
        title: 'Picking a setting',
        body: 'High keeps detail for screen recordings and fine text. Medium suits most talks and lessons. Low is for previews and messaging apps. Custom lets you set an exact video bitrate.',
      },
      {
        title: 'Browser support',
        body: 'Compression needs WebCodecs, available in current Chrome, Edge, Opera, Safari and Firefox. Long or high-resolution videos need plenty of memory, so close other heavy tabs first.',
      },
    ],
    seo: {
      title: 'Free online video compressor that runs in your browser',
      description:
        'Reduce video file size without uploading it. Choose high, medium or low quality or an exact bitrate, watch progress and download an MP4.',
    },
  },
  {
    slug: 'caption-generator',
    name: 'AI caption generator',
    summary: 'Transcribe speech to SRT or WebVTT captions, privately',
    icon: 'captions',
    hero: {
      title: 'Generate captions with AI, in your browser',
      lede: 'Drop in a video or audio file and get timed captions you can edit, export as SRT or WebVTT, or burn into the video. Speech recognition runs on your device.',
    },
    chips: ['Free', 'Files stay on your device', 'SRT and WebVTT'],
    pitch: {
      title: 'Captions on every upload, automatically',
      body: 'Turn on auto-captions and each video gets subtitles in the player, with a language menu for viewers and search inside captions.',
    },
    notes: [
      {
        title: 'How it works',
        body: 'An open speech-recognition model (Whisper) downloads once from the public Hugging Face hub and is cached by your browser. Your audio is processed on this device in a background worker.',
      },
      {
        title: 'Choosing a model',
        body: 'Fast is quick and good for clear speech. Balanced handles accents and background noise better. Accurate is the slowest and the largest download, and gives the cleanest text.',
      },
      {
        title: 'Check before you publish',
        body: 'Machine captions get names, jargon and overlapping speech wrong. Edit any cue in the list, then export. Burn-in re-encodes the video with the captions drawn on and is still experimental.',
      },
    ],
    seo: {
      title: 'Free AI caption generator: SRT and VTT subtitles',
      description:
        'Create captions from video or audio with an AI speech model that runs in your browser. Edit cues, translate to English and export SRT or WebVTT.',
    },
  },
  {
    slug: 'hls-player-test',
    name: 'HLS player test',
    summary: 'Play an .m3u8 stream and inspect renditions and buffer',
    icon: 'play',
    hero: {
      title: 'HLS stream tester',
      lede: 'Paste an .m3u8 URL to play it with hls.js and see what the player sees: renditions, bitrate, buffer health, dropped frames, events and the raw playlist.',
    },
    chips: ['Free', 'hls.js', 'Shareable test links'],
    pitch: {
      title: 'Streams that play everywhere',
      body: 'We package every upload as adaptive HLS and DASH with encryption, signed segment URLs and a player that picks the right DRM per device.',
    },
    notes: [
      {
        title: 'What you can test',
        body: 'Video on demand and live playlists, multivariant playlists with several renditions, and single media playlists. Pick a rendition to lock quality or leave it on automatic.',
      },
      {
        title: 'If the stream will not load',
        body: 'The stream server must allow cross-origin requests (CORS) from this page, and an https page cannot load http streams. Encrypted streams need their key server to allow this page too.',
      },
      {
        title: 'Share a test',
        body: 'The share link puts the stream URL in the address, so a colleague opens the same test. Nothing about the stream is stored by us.',
      },
    ],
    seo: {
      title: 'HLS player test: check an m3u8 stream online',
      description:
        'Test any HLS stream with hls.js: live or on demand, renditions, bitrate, segment length, buffer health, dropped frames, events and the raw playlist.',
    },
  },
  {
    slug: 'dash-player-test',
    name: 'DASH player test',
    summary: 'Play an .mpd stream and inspect representations',
    icon: 'devices',
    hero: {
      title: 'MPEG-DASH stream tester',
      lede: 'Paste an .mpd URL to play it with dash.js and inspect representations, throughput, buffer health, dropped frames, player events and the raw manifest.',
    },
    chips: ['Free', 'dash.js', 'Shareable test links'],
    pitch: {
      title: 'DASH and HLS from one upload',
      body: 'Every video is packaged for both formats with multi-DRM, so Android, smart TVs and browsers each get the stream they play best.',
    },
    notes: [
      {
        title: 'What you can test',
        body: 'Static (on demand) and dynamic (live) manifests with SegmentTemplate, SegmentList or SegmentBase addressing. Lock a representation to check each rung of your ladder.',
      },
      {
        title: 'If the stream will not load',
        body: 'The manifest and segments must be served with CORS headers that allow this page, over https. DRM-protected content needs a license server and is not covered by this test.',
      },
      {
        title: 'Share a test',
        body: 'The share link carries the manifest URL in the address, so anyone with the link runs the same test in their own browser.',
      },
    ],
    seo: {
      title: 'DASH player test: check an MPD stream online',
      description:
        'Test any MPEG-DASH stream with dash.js: live or on demand, representations, bitrate, segment length, throughput, buffer, dropped frames and the manifest.',
    },
  },
];

/** Public sample streams suggested on the player test pages. They are never loaded automatically. */
export const sampleStreams = {
  hls: [
    { label: 'On demand', url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8' },
    { label: 'Live', url: 'https://demo.unified-streaming.com/k8s/live/trunk/scte35.isml/.m3u8' },
  ],
  dash: [
    { label: 'On demand', url: 'https://dash.akamaized.net/akamai/bbb_30fps/bbb_30fps.mpd' },
    { label: 'Live', url: 'https://livesim2.dashif.org/livesim2/testpic_2s/Manifest.mpd' },
  ],
} as const;
