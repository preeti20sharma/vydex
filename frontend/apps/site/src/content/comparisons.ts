import { brand } from '@vaultstream/ui/brand';

import type { Comparison } from './schema';

export const comparisons: Comparison[] = [
  {
    slug: 'self-hosted-hls',
    alternative: 'Self-hosted HLS on S3',
    hero: {
      eyebrow: 'Comparison',
      title: `${brand.name} or self-hosted HLS on S3`,
      lede: 'Running FFmpeg, an S3 bucket and a CDN gives you full control and raw cloud prices. It also leaves DRM, playback authorisation, watermarking and the player for your team to build and maintain. Here is what each route covers.',
    },
    sections: [
      {
        title: 'Security',
        rows: [
          {
            label: 'Segment encryption',
            tooltip:
              'Whether video segments are stored and delivered encrypted, so a copied file will not play on its own.',
            us: 'Every video, automatically',
            them: 'AES-128 if you set it up',
          },
          {
            label: 'Licence service for keys',
            tooltip:
              'A service that releases decryption keys only to playback sessions your server approved, instead of leaving them at a public URL.',
            us: true,
            them: 'Build it yourself',
          },
          {
            label: 'Per-viewer playback tokens',
            tooltip:
              'Short-lived tokens your server issues for one viewer, so a shared link or key URL stops working after a few minutes.',
            us: true,
            them: 'Build it yourself',
          },
          {
            label: 'Dynamic watermark',
            tooltip:
              'The viewer’s name, email or ID drawn over the video, so a screen recording can be traced to an account.',
            us: true,
            them: false,
          },
          {
            label: 'Piracy tracker',
            tooltip:
              'A list of viewers with blocked sessions, severity scores and actions such as blocking a user or IP.',
            us: true,
            them: false,
          },
        ],
      },
      {
        title: 'Encoding and delivery',
        rows: [
          {
            label: 'Adaptive bitrate transcoding',
            tooltip:
              'Turning each upload into several qualities, packaged as HLS and DASH, so playback adapts to each connection.',
            us: 'Automatic, up to 4K',
            them: 'Your own FFmpeg or cloud pipeline',
          },
          {
            label: 'Signed CDN URLs',
            tooltip:
              'URLs that expire and carry a signature, so segments cannot be hotlinked indefinitely. Major CDNs support this.',
            us: true,
            them: true,
          },
          {
            label: 'CDN setup',
            tooltip:
              'How segments reach viewers around the world, and who configures caching and routing.',
            us: 'Multi-CDN, managed',
            them: 'One CDN you configure',
          },
          {
            label: 'Files stay in your own cloud account',
            tooltip:
              'Whether source files and renditions live in storage you own and can access directly.',
            us: false,
            them: true,
          },
        ],
      },
      {
        title: 'Player and operations',
        rows: [
          {
            label: 'Branded player',
            tooltip: 'Controls, colours, logo and speed options that match your product.',
            us: 'Player studio, no code',
            them: 'Open-source player you maintain',
          },
          {
            label: 'Mobile SDKs and offline downloads',
            tooltip:
              'Native players for Android and iOS that can save encrypted videos for offline viewing with an expiry date.',
            us: true,
            them: 'Build it yourself',
          },
          {
            label: 'Per-viewer analytics',
            tooltip:
              'Watch time by user ID, devices, countries and blocked playback, without processing raw logs.',
            us: true,
            them: 'From logs you process',
          },
          {
            label: 'Cost model',
            tooltip:
              'How you pay for storage and bandwidth, and whether a traffic spike can raise the bill without warning.',
            us: 'Plan allowance, no automatic overage',
            them: 'Usage-based cloud bill',
          },
          {
            label: 'Ongoing maintenance',
            tooltip:
              'Who updates encoders, players, DRM integrations and browser support as platforms change.',
            us: 'Handled for you',
            them: 'Your engineering team',
          },
        ],
      },
    ],
    whenAlternativeFits: [
      'Your videos are free or low-value, and encrypted HLS behind signed URLs is enough protection.',
      'You already run a video pipeline and have engineers whose job includes maintaining it.',
      'Policy requires every file to stay in a cloud account your organisation owns.',
      'You serve very large, steady volumes where raw cloud prices outweigh the cost of building and running the extra pieces.',
    ],
    seo: {
      title: 'Secure video hosting vs self-hosted HLS on S3',
      description:
        'Compare self-hosted HLS on S3 and a CDN with managed encrypted hosting: encryption, playback tokens, watermarking, players, cost and upkeep.',
    },
  },
  {
    slug: 'general-video-platforms',
    alternative: 'General video platforms',
    hero: {
      eyebrow: 'Comparison',
      title: `${brand.name} or a general video platform`,
      lede: 'General video platforms are built to help videos get watched and shared. That is the right goal for marketing content. For paid courses and private libraries, the question is who can watch and what happens when access is shared.',
    },
    sections: [
      {
        title: 'Protection',
        rows: [
          {
            label: 'Encryption with session keys',
            tooltip:
              'Streams are encrypted and keys go only to approved sessions, so ordinary download tools do not get a playable copy.',
            us: true,
            them: 'Rare, or top tiers only',
          },
          {
            label: 'Domain restriction',
            tooltip:
              'Embeds only play on the websites you list. Most platforms in this category offer it.',
            us: true,
            them: true,
          },
          {
            label: 'Playback approved by your server',
            tooltip:
              'Each playback starts with a short-lived token your server issues after checking the viewer is signed in and has access.',
            us: true,
            them: 'Sometimes, via signed embeds',
          },
          {
            label: 'Watermark with viewer identity',
            tooltip:
              'The viewer’s name, email or ID shown over the video during playback, which makes recordings traceable.',
            us: true,
            them: 'Rare',
          },
          {
            label: 'Piracy tracker',
            tooltip:
              'Blocked sessions per viewer with a severity score, a timeline and actions such as block, warn or export.',
            us: true,
            them: false,
          },
        ],
      },
      {
        title: 'Viewing and marketing',
        rows: [
          {
            label: 'Branded player',
            tooltip: 'Your colours, logo and controls on the player.',
            us: true,
            them: true,
          },
          {
            label: 'Captions',
            tooltip: 'Uploaded caption files and automatically generated captions.',
            us: 'Upload or AI captions',
            them: true,
          },
          {
            label: 'Lead capture and marketing tools',
            tooltip:
              'Email gates, calls to action and integrations with marketing software, used to turn viewers into leads.',
            us: false,
            them: 'Common',
          },
          {
            label: 'Public discovery',
            tooltip:
              'Whether the platform can help new audiences find your videos through search or recommendations.',
            us: false,
            them: 'Some platforms',
          },
        ],
      },
      {
        title: 'Apps and operations',
        rows: [
          {
            label: 'Native mobile SDKs',
            tooltip:
              'Players for your own Android and iOS apps that keep the same security settings as the web player.',
            us: 'Android, iOS, React Native, Flutter',
            them: 'Varies',
          },
          {
            label: 'Encrypted offline downloads',
            tooltip:
              'Viewers save videos inside your app; the files stay encrypted and expire on the date you set.',
            us: true,
            them: 'Rare',
          },
          {
            label: 'App integrity checks',
            tooltip:
              'Refusing playback on rooted or jailbroken devices, emulators and tampered app builds, and blocking screen capture in apps.',
            us: true,
            them: false,
          },
          {
            label: 'Overage billing',
            tooltip: 'What happens when you use more bandwidth than your plan includes.',
            us: 'Never automatic',
            them: 'Varies by provider',
          },
        ],
      },
    ],
    whenAlternativeFits: [
      'Your videos are marketing content you want people to share and embed freely.',
      'You need lead capture, calls to action or marketing software integrations around the player.',
      'Being found by new audiences through a public platform matters more than controlling access.',
      'You host a small free library and a free or low-cost tier covers it.',
    ],
    seo: {
      title: 'Secure video hosting vs general video platforms',
      description:
        'How a security-first video host compares with general video platforms on DRM, viewer watermarks, playback control, apps and marketing features.',
    },
  },
  {
    slug: 'unlisted-video-links',
    alternative: 'Unlisted video links',
    hero: {
      eyebrow: 'Comparison',
      title: `${brand.name} or unlisted video links`,
      lede: 'An unlisted link keeps a video out of search results, but anyone who has the link can watch it and pass it on. That is fine for some videos and a problem for paid ones. Here is how the two approaches differ.',
    },
    sections: [
      {
        title: 'Access control',
        rows: [
          {
            label: 'Who can watch',
            tooltip: 'What a person needs in order to start playback.',
            us: 'Viewers your server approves',
            them: 'Anyone with the link',
          },
          {
            label: 'Shared links stop working',
            tooltip:
              'Whether a link or embed copied by one viewer stops working for others. Playback tokens expire after a few minutes.',
            us: true,
            them: false,
          },
          {
            label: 'Domain and country rules',
            tooltip:
              'Limiting playback to your own site or app, or to certain countries and IP ranges.',
            us: true,
            them: 'Not usually',
          },
          {
            label: 'Protection against downloaders',
            tooltip:
              'Whether common download tools and browser extensions can save a playable copy.',
            us: 'Encrypted, with session keys',
            them: 'Little or none',
          },
        ],
      },
      {
        title: 'Knowing your viewers',
        rows: [
          {
            label: 'Watermark with viewer identity',
            tooltip:
              'Each viewer sees their own name, email or ID over the video, so a recording points back to an account.',
            us: true,
            them: false,
          },
          {
            label: 'Watch time per viewer',
            tooltip: 'Minutes watched by each of your users, per video and per course.',
            us: true,
            them: false,
          },
          {
            label: 'Remove one viewer’s access',
            tooltip:
              'Cutting off a single person without affecting everyone else who should still watch.',
            us: 'Block the user',
            them: 'Replace the link for everyone',
          },
        ],
      },
      {
        title: 'Cost and setup',
        rows: [
          {
            label: 'Price',
            tooltip: 'What it costs to host and stream the videos.',
            us: 'Paid plans, 30-day free trial',
            them: 'Often free',
          },
          {
            label: 'Setup',
            tooltip: 'What you need to do before the first viewer can watch.',
            us: 'Server issues a token, or use the WordPress plugin',
            them: 'Paste a link',
          },
          {
            label: 'Player branding',
            tooltip: 'Whose logo, colours and suggestions appear around your video.',
            us: 'Yours only',
            them: 'The platform’s',
          },
        ],
      },
    ],
    whenAlternativeFits: [
      'You are sharing with a small, trusted group, such as colleagues reviewing a draft.',
      'The video is free or promotional and it does no harm if the link spreads.',
      'You need something today, with no budget and no developer available.',
    ],
    seo: {
      title: 'Secure video hosting vs unlisted video links',
      description:
        'Unlisted links hide videos from search but not from anyone holding the link. Compare access control, watermarking, viewer data and cost.',
    },
  },
];
