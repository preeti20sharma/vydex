/**
 * Copy for the one-off pages (home, developers, about, affiliate, download challenge, contact).
 * Collections such as features and solutions live in their own files.
 */
import { brand } from '@vaultstream/ui/brand';

import type { IconName } from './schema';

const name = brand.name;

export const home = {
  seo: {
    title: `${name}: secure video hosting with DRM and dynamic watermarking`,
    description:
      'Host, encrypt and stream your videos with multi-DRM, a moving viewer watermark and a piracy tracker that shows who is sharing. Start a 30-day free trial.',
  },
  hero: {
    eyebrow: 'Secure video hosting',
    title: 'Your videos play where you allow. Nowhere else.',
    lede: 'Multi-DRM encryption, a watermark with each viewer’s identity and a piracy tracker that shows who is sharing, all behind one embed code.',
  },
  logos: [
    'Brightpath Tutors',
    'Northgate Medical',
    'Arcline Sports',
    'Lumen Labs',
    'Orbit Academy',
    'Kestrel Media',
    'Fieldnote',
    'Quanta Prep',
  ],
  bento: {
    title: 'Everything between your upload and a viewer you trust',
    lede: 'Each layer works on its own. Together they make leaks rare and traceable.',
    tiles: [
      {
        slug: 'drm',
        size: 'lg',
        surface: 'ink',
        title: 'Multi-DRM encryption',
        body: 'Widevine, FairPlay and PlayReady. Licences are issued per session and expire in minutes, so a copied link plays nothing.',
        icon: 'shield',
      },
      {
        slug: 'dynamic-watermarking',
        size: 'md',
        title: 'Dynamic watermark',
        body: 'Name, email, user ID and IP drift across the frame. A screen recording points straight back to the account that made it.',
        icon: 'watermark',
      },
      {
        slug: 'piracy-detection',
        size: 'sm',
        title: 'Piracy analytics',
        body: 'Blocked sessions per viewer, scored and ranked.',
        icon: 'radar',
      },
      {
        slug: 'custom-player',
        size: 'sm',
        title: 'Custom player',
        body: 'Your colours, controls and logo, on web and in apps.',
        icon: 'palette',
      },
      {
        slug: 'mobile-sdks',
        size: 'sm',
        title: 'SDKs and plugins',
        body: 'Android, iOS, React Native, Flutter and WordPress.',
        icon: 'code',
      },
      {
        slug: 'live-streaming',
        size: 'sm',
        title: 'Live streaming',
        body: 'RTMP and SRT in, encrypted recording out.',
        icon: 'live',
      },
      {
        slug: 'subtitles',
        size: 'sm',
        title: 'AI captions',
        body: 'Captions generated on upload, ready to edit.',
        icon: 'captions',
      },
      {
        slug: 'video-hosting',
        size: 'sm',
        title: 'Global CDN',
        body: 'Adaptive streaming from edges near your viewers.',
        icon: 'globe',
      },
      {
        slug: 'drm',
        size: 'md',
        title: 'Access restrictions',
        body: 'Domain whitelists, country and IP rules, and one-time playback tokens tied to your logged-in user.',
        icon: 'block',
      },
    ] as {
      slug: string;
      size: 'sm' | 'md' | 'lg';
      surface?: 'ink';
      title: string;
      body: string;
      icon: IconName;
    }[],
  },
  metrics: [
    { value: 2400000, compact: true, suffix: '+', label: 'Videos protected' },
    { value: 98.6, decimals: 1, suffix: '%', label: 'Download attempts blocked' },
    { value: 120, suffix: '+', label: 'Countries reached' },
    { value: 300, suffix: ' s', label: 'Default playback token lifetime' },
  ],
  challenge: {
    title: 'Think you can download it? Try.',
    body: 'We host a protected sample video and invite you to use any downloader, extension or developer tool you like. See for yourself what an attacker gets.',
  },
  scorecard: {
    title: 'How the approaches compare',
    lede: 'A side-by-side score across the five things that decide whether paid video leaks.',
    columns: [`${name}`, 'Self-hosted HLS', 'General video platforms'],
    rows: [
      { label: 'Encryption keys protected', scores: [9.5, 4, 6] },
      { label: 'Leaks traceable to an account', scores: [9, 1, 2] },
      { label: 'Sharing detected and ranked', scores: [9, 0, 2] },
      { label: 'Works in your own apps', scores: [9, 5, 6] },
      { label: 'Time to set up', scores: [8.5, 3, 9] },
    ],
  },
  faqCategories: ['getting-started', 'security', 'pricing-billing'],
};

export const developers = {
  seo: {
    title: 'Developers: video API, player SDKs and DRM playback',
    description:
      'Request a one-time playback token from your server, embed the player and react to webhooks. REST API, player.js, Android, iOS, React Native and Flutter SDKs.',
  },
  hero: {
    eyebrow: 'For developers',
    title: 'Two API calls between upload and protected playback',
    lede: 'Your server asks for a short-lived OTP, your page embeds the player with it, and licence keys only ever reach that session.',
  },
  sdks: ['JavaScript (player.js)', 'React Native', 'Flutter', 'Android', 'iOS'],
  flow: [
    { title: 'Viewer opens a lesson', body: 'Your page or app knows who is signed in.' },
    {
      title: 'Your server requests an OTP',
      body: `POST /v1/videos/{id}/otp with your API secret, user ID and watermark.`,
    },
    {
      title: 'Player starts a session',
      body: 'The embed sends the OTP and playbackInfo; we check domain, IP and expiry.',
    },
    {
      title: 'Licence service issues keys',
      body: 'Widevine, FairPlay or PlayReady keys, bound to this session only.',
    },
    {
      title: 'CDN streams encrypted segments',
      body: 'Signed, short-lived URLs from the nearest edge.',
    },
  ],
  integrations: [
    {
      title: 'WordPress',
      body: 'Shortcode plugin that fetches OTPs from your own site, so the API secret never reaches the browser.',
      icon: 'plugin',
      href: '/features/wordpress-plugin/',
    },
    {
      title: 'Moodle',
      body: 'Step-by-step setup to embed protected lessons in Moodle courses.',
      icon: 'school',
      href: '/solutions/elearning/',
    },
    {
      title: 'WordPress LMS plugins',
      body: 'Works inside LearnDash, LifterLMS and Tutor LMS lessons through the same shortcode.',
      icon: 'school',
      href: '/features/wordpress-plugin/',
    },
    {
      title: 'Your own LMS',
      body: 'REST API for uploads, OTPs and policies, plus signed webhooks for every video event.',
      icon: 'webhook',
      href: '/features/video-api/',
    },
    {
      title: 'Mobile apps',
      body: 'Native players with offline downloads and app integrity checks.',
      icon: 'phone',
      href: '/features/mobile-sdks/',
    },
    {
      title: 'Any website',
      body: 'An iframe embed with a one-time token. No player code to host.',
      icon: 'globe',
      href: '/features/custom-player/',
    },
  ] as { title: string; body: string; icon: IconName; href: string }[],
};

export const about = {
  seo: {
    title: `About ${name}`,
    description: `${name} builds secure video hosting for course creators, media companies and enterprises: encrypted playback, viewer watermarks and piracy tracking.`,
  },
  hero: {
    eyebrow: 'About us',
    title: 'We protect the videos people pay for',
    lede: 'Creators, schools and studios spend months on a course or a season. We make sure the people watching it are the people who paid.',
  },
  principles: [
    {
      title: 'Security viewers never notice',
      body: 'Protection should not cost a single extra click or a slower start. If it hurts playback, we have not finished the job.',
      icon: 'speed',
    },
    {
      title: 'Evidence, not guesses',
      body: 'When something leaks, you should know which account it came from and what to do next, without a forensic lab.',
      icon: 'search',
    },
    {
      title: 'Pricing you can predict',
      body: 'Plans in plain numbers, warnings at 80% and 100%, and no overage charged without your say.',
      icon: 'payments',
    },
    {
      title: 'Your content stays yours',
      body: 'Export your videos and data at any time. We never use your content to train anything.',
      icon: 'lock',
    },
  ] as { title: string; body: string; icon: IconName }[],
};

export const affiliate = {
  seo: {
    title: 'Affiliate program: earn by referring video creators',
    description: `Refer course creators, schools and media teams to ${name} and earn a share of their payments for their first year. Free to join, paid monthly.`,
  },
  hero: {
    eyebrow: 'Affiliate program',
    title: 'Recommend secure video hosting. Get paid for it.',
    lede: 'If your audience sells courses or runs a video business, they need their content protected. Refer them and earn a share of every payment in their first year.',
  },
  // Placeholder programme terms: confirm with finance and legal before launch.
  terms: [
    { value: '20%', label: 'of payments in a referred customer’s first year' },
    { value: '90 days', label: 'referral cookie window' },
    { value: 'Monthly', label: 'payouts once you pass $50' },
  ],
  steps: [
    { title: 'Apply', body: 'Tell us about your audience. We reply within two business days.' },
    {
      title: 'Share your link',
      body: 'Use it in reviews, tutorials, newsletters or client recommendations.',
    },
    {
      title: 'Get paid',
      body: 'Track sign-ups and earnings in your partner dashboard; payouts arrive monthly.',
    },
  ],
  faqs: [
    {
      q: 'Who can join?',
      a: 'Educators, agencies, consultants, reviewers and communities with an audience that publishes paid video. You do not need to be a customer.',
    },
    {
      q: 'Can I refer my own clients?',
      a: 'Yes. Agencies often refer the course businesses they build sites for, and can be added to their client’s team as well.',
    },
    {
      q: 'Are there things I cannot do?',
      a: 'No paid search ads on our brand name, no coupon sites and no misleading claims about what the product does.',
    },
  ],
};

export const downloadChallenge = {
  seo: {
    title: 'Download challenge: try to download our protected video',
    description:
      'Use any downloader, browser extension or developer tool to try to save our DRM-protected sample video. See what the encryption and watermark do in practice.',
  },
  hero: {
    eyebrow: 'Download challenge',
    title: 'Try to download this video',
    lede: 'It is protected the same way your videos would be: DRM encryption, a short-lived playback token and a watermark with your session details.',
  },
  tries: [
    {
      title: 'Download managers and extensions',
      body: 'They find the stream but get encrypted segments with no keys to open them.',
    },
    {
      title: 'Developer tools',
      body: 'Copying the manifest or segment URLs fails: they are signed, short-lived and bound to this session.',
    },
    {
      title: 'Sharing the page link',
      body: 'The playback token expires in minutes and only works on whitelisted domains.',
    },
    {
      title: 'Screen recording',
      body: 'No website can fully stop a camera or capture card. The moving watermark puts the viewer’s identity on every frame, and our mobile SDKs block capture apps.',
    },
  ],
};

export const contact = {
  seo: {
    title: 'Contact sales and support',
    description: `Talk to the ${name} team about secure video hosting, DRM, pricing or a migration. We reply within one business day, by email, phone or WhatsApp.`,
  },
  hero: {
    eyebrow: 'Contact',
    title: 'Talk to a person who knows video security',
    lede: 'Questions about DRM, pricing, a migration or a large launch? Send a message and we reply within one business day.',
  },
  topics: [
    { value: 'sales', label: 'Pricing and plans' },
    { value: 'demo', label: 'Book a demo' },
    { value: 'support', label: 'Help with my account' },
    { value: 'migration', label: 'Moving videos from another platform' },
    { value: 'partnership', label: 'Partnerships and affiliates' },
    { value: 'other', label: 'Something else' },
  ],
};
