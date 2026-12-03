import { brand } from '@vaultstream/ui/brand';

import type { Solution } from './schema';

export const solutions: Solution[] = [
  {
    slug: 'elearning',
    name: 'E-learning',
    summary: 'Protect paid courses, stop login sharing and track what each student watched.',
    icon: 'school',
    hero: {
      eyebrow: 'For course businesses',
      title: 'Keep paid courses inside your platform',
      lede: `${brand.name} encrypts your lessons, marks each one with the student’s details and shows you when an account is being shared. Plug it into WordPress, Moodle or your own LMS.`,
    },
    badge: 'Built for course businesses and LMS platforms',
    problems: [
      {
        problem: 'Our course videos get downloaded and resold in chat groups.',
        solution:
          'DRM encryption stops download tools from saving the files, and a dynamic watermark puts each student’s name and email on screen so recordings can be traced.',
        icon: 'lock',
      },
      {
        problem: 'One student buys the course and shares the login with ten friends.',
        solution:
          'Piracy detection flags concurrent sessions from many places, and watch-time rules per course can block accounts that watch far more than one person could.',
        icon: 'radar',
      },
      {
        problem: 'We have no idea who actually finishes the lessons.',
        solution:
          'Video analytics records watch time per student and shows where people drop off, so you can follow up or fix the lesson.',
        icon: 'analytics',
      },
    ],
    features: [
      'drm',
      'dynamic-watermarking',
      'piracy-detection',
      'wordpress-plugin',
      'video-analytics',
      'subtitles',
    ],
    testimonials: ['elearning-1', 'elearning-2', 'anti-piracy-1'],
    seo: {
      title: 'Secure video hosting for online courses and LMS platforms',
      description: `Protect paid course videos with DRM, per-student watermarks and login-sharing detection. ${brand.name} works with WordPress, Moodle and custom LMSs.`,
    },
  },
  {
    slug: 'media-ott',
    name: 'Media and OTT',
    summary: 'Multi-DRM streaming, apps and offline rentals for subscription video services.',
    icon: 'movie',
    hero: {
      eyebrow: 'For OTT and media',
      title: 'Stream your catalogue to every screen with DRM',
      lede: `${brand.name} packages each title for Widevine, FairPlay and PlayReady, delivers it over multiple CDNs and powers your web and mobile players from one setup.`,
    },
    badge: 'Built for subscription and rental services',
    problems: [
      {
        problem: 'Our content licences require studio-approved DRM on every device.',
        solution:
          'Multi-DRM encryption covers Widevine, FairPlay and PlayReady from one upload, with AES-128 encrypted HLS for devices without DRM.',
        icon: 'lock',
      },
      {
        problem: 'Viewers want to download episodes, but we cannot let files live forever.',
        solution:
          'The mobile SDKs store encrypted downloads that stop playing when the offline rental duration you set on the OTP ends.',
        icon: 'download-off',
      },
      {
        problem: 'Building separate players for web, Android and iOS takes too long.',
        solution:
          'The custom player and mobile SDKs share one player profile, so colours, controls and captions match across every app.',
        icon: 'devices',
      },
    ],
    features: [
      'drm',
      'mobile-sdks',
      'custom-player',
      'video-hosting',
      'app-integrity',
      'subtitles',
    ],
    testimonials: ['media-ott-1', 'media-ott-2'],
    seo: {
      title: 'DRM video streaming platform for OTT and media services',
      description: `Run your OTT service on ${brand.name}: Widevine, FairPlay and PlayReady, multi-CDN delivery, mobile SDKs and encrypted offline rentals.`,
    },
  },
  {
    slug: 'developers',
    name: 'Developers',
    summary: 'A REST API, signed webhooks and SDKs to add protected video to your product.',
    icon: 'code',
    hero: {
      eyebrow: 'For developers',
      title: 'Protected video behind one API call',
      lede: `Your server asks ${brand.name} for a short-lived OTP, and the player or SDK does the rest. Webhooks keep your backend in sync with every upload and stream.`,
    },
    badge: 'REST API, webhooks and SDKs',
    problems: [
      {
        problem: 'We do not want to run our own DRM licence server and packaging pipeline.',
        solution:
          'The video API handles upload, transcoding, encryption and licences. You call POST /v1/videos/{id}/otp and pass the result to the player.',
        icon: 'code',
      },
      {
        problem: 'We need to know the moment a video is ready or a stream ends.',
        solution:
          'HMAC-signed webhooks fire for video, caption and live events, with a delivery log, retries and manual replay.',
        icon: 'webhook',
      },
      {
        problem: 'Our app runs on Android, iOS and Flutter and we want one integration.',
        solution:
          'Native Android and iOS SDKs, plus React Native and Flutter wrappers, use the same OTP flow and player profile as the web.',
        icon: 'phone',
      },
    ],
    features: [
      'video-api',
      'mobile-sdks',
      'custom-player',
      'drm',
      'wordpress-plugin',
      'live-streaming',
    ],
    testimonials: ['developers-1', 'media-ott-2'],
    seo: {
      title: 'Video API and SDKs for secure playback',
      description: `Add DRM-protected video to your product with the ${brand.name} REST API, HMAC-signed webhooks and SDKs for web, Android, iOS, React Native and Flutter.`,
    },
  },
  {
    slug: 'enterprise',
    name: 'Enterprise',
    summary: 'Keep internal video on approved domains, with roles, watermarks and reports.',
    icon: 'business',
    hero: {
      eyebrow: 'For internal communications',
      title: 'Share internal video without it leaving the company',
      lede: `Host town halls, training and product briefings on ${brand.name}. Videos play only on your approved domains, each viewer is watermarked and every team member gets the right role.`,
    },
    badge: 'Built for internal training and communications',
    problems: [
      {
        problem: 'Confidential briefings end up forwarded to people outside the company.',
        solution:
          'Domain whitelists, IP allow lists and short-lived OTPs keep playback on your intranet, and the dynamic watermark shows each employee’s email.',
        icon: 'shield',
      },
      {
        problem: 'Too many people have admin access to our video library.',
        solution:
          'Team roles separate Owner, Admin, Uploader, Analyst and Billing, and API keys can be limited to creating OTPs or uploading.',
        icon: 'team',
      },
      {
        problem: 'We have to prove staff watched mandatory training.',
        solution:
          'Video analytics records watch time per employee ID and exports reports to CSV for HR and compliance.',
        icon: 'verified',
      },
    ],
    features: [
      'video-hosting',
      'dynamic-watermarking',
      'video-analytics',
      'live-streaming',
      'drm',
      'subtitles',
    ],
    testimonials: ['enterprise-1', 'finance-1'],
    seo: {
      title: 'Secure internal video hosting for enterprises',
      description: `Host town halls and training on ${brand.name}: domain and IP restrictions, viewer watermarks, team roles and per-employee watch reports.`,
    },
  },
  {
    slug: 'healthcare',
    name: 'Healthcare',
    summary: 'Controlled access to clinical training video for students and staff.',
    icon: 'health',
    hero: {
      eyebrow: 'For medical education',
      title: 'Clinical training video that stays with your trainees',
      lede: `Medical schools and hospitals use ${brand.name} to share procedure recordings and lectures with enrolled trainees only, with each trainee’s name on screen.`,
    },
    badge: 'Built for medical schools and hospital training',
    problems: [
      {
        problem: 'Procedure recordings must not be shared outside our training programme.',
        solution:
          'DRM encryption, domain restriction and per-trainee watermarks keep recordings on your learning platform and make any leak traceable.',
        icon: 'lock',
      },
      {
        problem: 'Trainees on night shifts need to watch lectures on their phones offline.',
        solution:
          'The mobile SDKs offer encrypted downloads with an expiry, and app integrity checks refuse playback on rooted or jailbroken phones.',
        icon: 'phone',
      },
      {
        problem: 'Accreditation reviews ask us to show who completed each module.',
        solution:
          'Per-viewer watch time and per-video reports export to CSV, ready to attach to your records.',
        icon: 'analytics',
      },
    ],
    features: [
      'drm',
      'dynamic-watermarking',
      'mobile-sdks',
      'app-integrity',
      'video-analytics',
      'subtitles',
    ],
    testimonials: ['healthcare-1', 'elearning-2'],
    seo: {
      title: 'Secure video hosting for medical education and training',
      description: `Share clinical training videos with enrolled trainees only. ${brand.name} adds DRM, per-trainee watermarks, offline mobile viewing and watch reports.`,
    },
  },
  {
    slug: 'sports',
    name: 'Sports',
    summary: 'Live matches and replays for paying fans, with restream detection.',
    icon: 'sports',
    hero: {
      eyebrow: 'For leagues and clubs',
      title: 'Stream matches to paying fans, not restreamers',
      lede: `Send your feed to ${brand.name} over RTMP or SRT. Fans watch in low-latency HLS, rights stay within your territories and suspicious accounts surface in the piracy tracker.`,
    },
    badge: 'Built for leagues, clubs and sports broadcasters',
    problems: [
      {
        problem: 'Our matches get restreamed on free sites while the game is still on.',
        solution:
          'Live streaming with a dynamic watermark ties any restream to an account, and piracy detection shows which viewers to block mid-match.',
        icon: 'radar',
      },
      {
        problem: 'We only hold broadcast rights in certain countries.',
        solution:
          'Country allow and block lists, domain restriction and short-lived OTPs keep playback within your licensed territories.',
        icon: 'globe',
      },
      {
        problem: 'Fans want full replays and highlights after the final whistle.',
        solution:
          'Each live recording becomes an encrypted, watermarked video, ready to publish as a replay through the custom player.',
        icon: 'live',
      },
    ],
    features: [
      'live-streaming',
      'piracy-detection',
      'dynamic-watermarking',
      'drm',
      'custom-player',
      'video-analytics',
    ],
    testimonials: ['sports-1', 'media-ott-1'],
    seo: {
      title: 'Secure live sports streaming with geo restriction',
      description: `Stream matches over RTMP or SRT with ${brand.name}. Low-latency HLS, country restrictions, viewer watermarks and restream detection.`,
    },
  },
  {
    slug: 'finance',
    name: 'Finance',
    summary: 'Members-only market briefings and training with audit-ready viewing records.',
    icon: 'finance',
    hero: {
      eyebrow: 'For financial services',
      title: 'Members-only video with a clear audit trail',
      lede: `Research houses, trading educators and banks use ${brand.name} to share briefings and training with the right people, and to show exactly who watched them.`,
    },
    badge: 'Built for research, training and member briefings',
    problems: [
      {
        problem: 'Our paid analyst briefings get passed around for free.',
        solution:
          'DRM encryption and a watermark showing each member’s name and email discourage sharing and identify the source of any leak.',
        icon: 'watermark',
      },
      {
        problem: 'Compliance asks who watched what, and when.',
        solution:
          'Per-viewer watch time, session timelines and CSV exports give you records you can file.',
        icon: 'gavel',
      },
      {
        problem: 'Some content may only be shown in certain regions.',
        solution:
          'Country and IP allow lists, domain whitelists and short OTP lifetimes control where each video can play.',
        icon: 'globe',
      },
    ],
    features: [
      'drm',
      'dynamic-watermarking',
      'video-analytics',
      'live-streaming',
      'video-api',
      'piracy-detection',
    ],
    testimonials: ['finance-1', 'enterprise-1'],
    seo: {
      title: 'Secure video for financial research and training',
      description: `Share members-only briefings and compliance training with ${brand.name}: DRM, viewer watermarks, geo rules and per-viewer watch records.`,
    },
  },
  {
    slug: 'anti-piracy',
    name: 'Anti-piracy',
    summary: 'Encrypt, watermark, detect and act on video piracy from one dashboard.',
    icon: 'gavel',
    hero: {
      eyebrow: 'For any paid video',
      title: 'Find leaks, trace them and shut them down',
      lede: `${brand.name} layers DRM, viewer watermarks, app checks and session analysis. You see who is sharing or ripping your video, and you can block them from the same screen.`,
    },
    badge: 'Layered protection for paid video',
    problems: [
      {
        problem: 'Download tools save our videos in a couple of clicks.',
        solution:
          'Multi-DRM and AES-128 encryption mean the stream is useless without keys, and keys are only released to sessions your server approved.',
        icon: 'lock',
      },
      {
        problem: 'People screen-record and upload our content elsewhere.',
        solution:
          'Dynamic watermarking puts the viewer’s identity on every frame, and the mobile SDKs block or pause screen capture.',
        icon: 'watermark',
      },
      {
        problem: 'We know accounts are shared but cannot prove which ones.',
        solution:
          'Piracy detection scores each viewer from 0 to 100, shows their session timeline and lets you block the user or IP, warn them or export the evidence.',
        icon: 'radar',
      },
    ],
    features: [
      'drm',
      'dynamic-watermarking',
      'piracy-detection',
      'app-integrity',
      'mobile-sdks',
      'video-analytics',
    ],
    testimonials: ['anti-piracy-1', 'elearning-1', 'sports-1'],
    seo: {
      title: 'Video anti-piracy: DRM, watermarking and leak detection',
      description: `Protect paid video with ${brand.name}: multi-DRM, viewer watermarks, app integrity checks and a piracy tracker that scores and blocks suspicious accounts.`,
    },
  },
];
