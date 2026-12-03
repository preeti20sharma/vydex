import type { z } from 'zod';

import type { GlossaryTerm, glossaryCategorySchema } from './schema';

export const glossaryCategories: z.infer<typeof glossaryCategorySchema>[] = [
  {
    id: 'drm-encryption',
    title: 'DRM and encryption',
    description:
      'How video is encrypted and how decryption keys reach only the devices that are allowed to play it.',
  },
  {
    id: 'streaming-formats',
    title: 'Streaming formats',
    description:
      'The protocols and file formats that split a video into segments and describe them to the player.',
  },
  {
    id: 'piracy-security',
    title: 'Piracy and access control',
    description:
      'Techniques for deciding who may watch, tracing leaks and limiting what a viewer can capture.',
  },
  {
    id: 'video-encoding',
    title: 'Video encoding',
    description:
      'How source files are compressed and converted into versions that stream well on every device.',
  },
  {
    id: 'playback-delivery',
    title: 'Playback and delivery',
    description:
      'How segments travel from storage to the viewer and how the player adapts to each connection.',
  },
];

export const glossaryTerms: GlossaryTerm[] = [
  // ------------------------------------------------------------------- DRM and encryption
  {
    slug: 'widevine',
    term: 'Widevine',
    category: 'drm-encryption',
    short:
      'A DRM system from Google used by Chrome, Firefox, Chromium-based Edge, Android and many smart TVs to decrypt protected video.',
    body: [
      'Widevine is a digital rights management system owned by Google. A player that meets encrypted content asks the Widevine component on the device for a licence request, sends that request to a licence server, and receives the content keys in a form only that component can use. The keys never pass through page scripts in readable form.',
      'Widevine defines three security levels. At L1, decryption and decoding happen inside a hardware trusted execution environment, which most licence policies require for HD and 4K. At L3, everything runs in software, which is common in desktop browsers. L2 is a mixed mode that is rarely used.',
      'Widevine does not run on Apple platforms such as Safari or iOS, which use FairPlay instead. Services that want to reach every device therefore combine Widevine with FairPlay and usually PlayReady, an approach called multi-DRM.',
    ],
    related: ['multi-drm', 'fairplay', 'playready', 'cenc'],
    feature: 'drm',
  },
  {
    slug: 'fairplay',
    term: 'FairPlay Streaming',
    category: 'drm-encryption',
    short:
      'Apple’s DRM system for HLS video, used by Safari on macOS and by iPhone, iPad and Apple TV apps.',
    body: [
      'FairPlay Streaming (FPS) is the DRM system built into Apple platforms. It protects HLS streams whose segments are encrypted with the cbcs scheme, and it is the only DRM that Safari and native Apple apps support.',
      'To play a FairPlay stream, the player first loads an application certificate issued to the content owner. The device then produces a Server Playback Context (SPC) message, which the licence server answers with a Content Key Context (CKC) containing the key. Apple devices handle decryption inside protected parts of the system.',
      'FairPlay also supports persistent licences, which let an app store encrypted video for offline viewing with an expiry date. Because it only covers Apple devices, services usually pair it with Widevine and PlayReady.',
    ],
    related: ['multi-drm', 'widevine', 'hls', 'cenc'],
    feature: 'drm',
  },
  {
    slug: 'playready',
    term: 'PlayReady',
    category: 'drm-encryption',
    short:
      'Microsoft’s DRM system, built into Windows, Edge, Xbox and many smart TVs and set-top boxes.',
    body: [
      'PlayReady is a DRM technology from Microsoft. It is available in Microsoft Edge on Windows, in Windows apps, on Xbox consoles and in the firmware of many smart TVs and set-top boxes from other manufacturers.',
      'Like other DRM systems, PlayReady keeps content keys inside a protected client component. The player sends a licence challenge to a licence server and receives a licence that can carry rules, such as an expiry time or output restrictions. Security levels SL2000 and SL3000 indicate software and hardware-backed protection respectively.',
      'PlayReady supports Common Encryption, so the same encrypted segments can often be shared with Widevine. It matters most for services that target living-room devices where it is the native DRM.',
    ],
    related: ['multi-drm', 'widevine', 'cenc', 'mpeg-dash'],
    feature: 'drm',
  },
  {
    slug: 'multi-drm',
    term: 'Multi-DRM',
    category: 'drm-encryption',
    short:
      'Protecting one video with several DRM systems, usually Widevine, FairPlay and PlayReady, so it plays securely on every major platform.',
    body: [
      'No single DRM system runs on every device. Chrome and Android use Widevine, Apple devices use FairPlay, and Windows and many TVs use PlayReady. Multi-DRM means encrypting each video once and issuing licences for all three, so the player can use whichever system the device supports.',
      'Common Encryption makes this practical. With the cbcs scheme and CMAF segments, a single set of encrypted files can be decrypted by all three systems, and the manifest lists the details each one needs. Without it, a service must store separate encrypted copies for different platforms.',
      'A multi-DRM setup also needs a licence service for each DRM, plus a way to decide who may receive a licence. That decision is usually tied to a short-lived token that the content owner’s server issues after checking the viewer.',
    ],
    related: ['widevine', 'fairplay', 'playready', 'cenc'],
    feature: 'drm',
  },
  {
    slug: 'aes-128',
    term: 'AES-128 encryption (HLS)',
    category: 'drm-encryption',
    short:
      'An HLS feature that encrypts whole segments with a 128-bit AES key fetched from a URL in the playlist. Simpler than DRM, with weaker key protection.',
    body: [
      'HLS defines an encryption method called AES-128, signalled in the playlist with the EXT-X-KEY tag. Each media segment is encrypted with AES in CBC mode, and the tag gives the URL where the player can fetch the 16-byte key.',
      'Because the key is fetched over HTTPS and used by ordinary player code, it is available to anyone who can inspect the browser or app. Security therefore depends on protecting the key URL, for example by requiring a valid session token, limiting key requests and keeping key URLs short-lived.',
      'AES-128 HLS works in almost any HLS player without a licence server, so it is a common fallback for devices or browsers that do not support DRM. It is not a replacement for DRM where licence terms or high-value content require hardware-backed protection.',
    ],
    related: ['hls', 'multi-drm', 'token-authentication', 'signed-urls'],
    feature: 'drm',
  },
  {
    slug: 'cenc',
    term: 'Common Encryption (CENC)',
    category: 'drm-encryption',
    short:
      'The ISO standard (ISO/IEC 23001-7) that lets the same encrypted media files be decrypted by several DRM systems.',
    body: [
      'Common Encryption, often shortened to CENC, defines how to encrypt ISO base media (MP4) files so that the encryption is independent of any one DRM system. Each DRM adds its own signalling, such as a PSSH box or manifest entry, but the encrypted samples are shared.',
      'The standard defines several schemes. The two in wide use are cenc, which uses AES in counter mode, and cbcs, which uses AES in CBC mode and encrypts only a pattern of blocks. FairPlay requires cbcs, and recent Widevine and PlayReady clients support it too.',
      'Choosing cbcs with CMAF segments lets one set of files serve HLS and DASH players on all major DRM systems. Older devices that only support the cenc scheme may still need a separate copy.',
    ],
    related: ['cmaf', 'multi-drm', 'widevine', 'playready'],
    feature: 'drm',
  },

  // ------------------------------------------------------------------- Streaming formats
  {
    slug: 'hls',
    term: 'HLS (HTTP Live Streaming)',
    category: 'streaming-formats',
    short:
      'A streaming protocol from Apple that splits video into short segments listed in .m3u8 playlists and delivers them over ordinary HTTP.',
    body: [
      'HTTP Live Streaming was introduced by Apple in 2009 and is documented in RFC 8216. A multivariant playlist lists the available qualities, and each media playlist lists the segments for one quality, typically a few seconds long. Segments are MPEG-2 transport stream files or fragmented MP4.',
      'Because HLS uses plain HTTP requests, segments can be cached by any CDN and served from ordinary web servers or object storage. The player downloads playlists, picks a quality and fetches segments one after another, switching quality as network conditions change.',
      'HLS plays natively on Apple devices and in Safari. Other browsers play it through JavaScript players built on Media Source Extensions. It supports AES-128 encryption and, with fMP4 segments, DRM through FairPlay, Widevine and PlayReady.',
    ],
    related: ['mpeg-dash', 'cmaf', 'low-latency-hls', 'abr'],
    feature: 'video-hosting',
  },
  {
    slug: 'mpeg-dash',
    term: 'MPEG-DASH',
    category: 'streaming-formats',
    short:
      'An international standard for adaptive streaming over HTTP that describes segments and qualities in an XML manifest called an MPD.',
    body: [
      'Dynamic Adaptive Streaming over HTTP (DASH) is an ISO standard, ISO/IEC 23009-1. A Media Presentation Description (MPD) file describes periods, adaptation sets and representations, which together tell the player what audio, video and text tracks exist and at which bitrates.',
      'DASH does not mandate a codec or container, though fragmented MP4 is by far the most common choice. It has strong support for Common Encryption, and many Widevine and PlayReady deployments use it.',
      'Browsers play DASH through JavaScript players built on Media Source Extensions, and Android has native support in its media libraries. Apple platforms generally use HLS instead, which is why many services package the same CMAF segments for both formats.',
    ],
    related: ['hls', 'cmaf', 'cenc', 'abr'],
  },
  {
    slug: 'cmaf',
    term: 'CMAF',
    category: 'streaming-formats',
    short:
      'The Common Media Application Format: a fragmented MP4 segment format that both HLS and DASH can reference, so one set of files serves both.',
    body: [
      'CMAF, standardised as ISO/IEC 23000-19, defines a constrained form of fragmented MP4 for streaming. It is not a protocol on its own. HLS playlists and DASH manifests can both point to the same CMAF segments.',
      'Before CMAF, services often stored transport stream segments for HLS and MP4 segments for DASH, doubling storage and reducing CDN cache efficiency. With CMAF, one copy of each rendition is enough, and encryption with the cbcs scheme lets the same files work with all major DRM systems.',
      'CMAF also allows a segment to be split into smaller chunks that can be sent before the whole segment is finished. Chunked transfer of these pieces is one of the building blocks of low-latency streaming.',
    ],
    related: ['hls', 'mpeg-dash', 'cenc', 'low-latency-hls'],
  },
  {
    slug: 'low-latency-hls',
    term: 'Low-latency HLS (LL-HLS)',
    category: 'streaming-formats',
    short:
      'An extension of HLS that publishes partial segments and lets players wait for updates, cutting live delay to a few seconds.',
    body: [
      'Standard HLS live streams often run 15 to 30 seconds behind real time, because players buffer several full segments before starting. Low-latency HLS, announced by Apple in 2019 and now part of the HLS specification, reduces this by publishing parts of a segment as soon as they are encoded.',
      'The playlist lists these partial segments with the EXT-X-PART tag and can include a preload hint for the next part. Players use blocking playlist reloads, asking the server to hold a request until a new part exists, so they learn about new media without repeated polling.',
      'In practice, LL-HLS commonly achieves a delay of roughly 2 to 6 seconds from camera to screen while still using HTTP and ordinary CDNs. It suits live classes, auctions and sports where viewers react to what is happening.',
    ],
    related: ['hls', 'cmaf', 'cdn', 'abr'],
    feature: 'live-streaming',
  },

  // ------------------------------------------------------------------- Piracy and access control
  {
    slug: 'dynamic-watermarking',
    term: 'Dynamic watermarking',
    category: 'piracy-security',
    short:
      'A visible overlay that shows details about the current viewer, such as a name, email or ID, on top of the video while it plays.',
    body: [
      'A dynamic watermark is generated for each playback session rather than burned into the video file. The player draws text such as the viewer’s name, email address, user ID, IP address or the date over the picture, usually at partial opacity so it does not get in the way of the content.',
      'Its main purpose is accountability. If someone records the screen and shares the result, the overlay identifies whose account the copy came from. Knowing this tends to discourage sharing in the first place.',
      'A watermark that moves around the frame at intervals is harder to crop or blur out than one in a fixed corner. Because it is visible, it can still be partly obscured by a determined attacker, which is why some high-value services add invisible forensic watermarks as well.',
    ],
    related: ['forensic-watermarking', 'screen-capture', 'token-authentication'],
    feature: 'dynamic-watermarking',
  },
  {
    slug: 'forensic-watermarking',
    term: 'Forensic watermarking',
    category: 'piracy-security',
    short:
      'An invisible, session-specific mark hidden in the video signal that can identify the source of a leak even after re-encoding.',
    body: [
      'Forensic watermarking embeds an identifier into the video itself using changes that viewers cannot see. A detection tool can later recover the identifier from a pirated copy, even if it has been re-encoded, resized or filmed from a screen.',
      'Two common approaches exist. In A/B watermarking, two slightly different versions of each segment are prepared and each viewer receives a unique sequence of A and B segments. In client-side watermarking, the player or device embeds the mark during playback.',
      'Forensic watermarks are used mostly for early-release films, premium series and live sports, where studios or leagues require them. They are more costly and complex than visible watermarks, and detection takes time, so they trace leaks rather than stop them.',
    ],
    related: ['dynamic-watermarking', 'screen-capture', 'transcoding'],
  },
  {
    slug: 'screen-capture',
    term: 'Screen capture',
    category: 'piracy-security',
    short:
      'Recording what is shown on a display with software or an external camera, the most common way protected video is copied.',
    body: [
      'DRM stops people from downloading and decrypting video files, but it cannot stop a picture from being shown on a screen. Screen capture tools record the output instead of the file, so they are the usual route for copying protected content.',
      'Some platforms can block capture of protected video. With hardware-backed DRM, many devices show black frames in recordings. Android apps can mark their window as secure so the system excludes it from screenshots and recordings, and iOS apps can detect when the screen is being captured or mirrored and pause playback.',
      'In desktop browsers, software-level DRM often cannot block capture tools, and nothing can stop someone from filming a screen with a separate camera. A visible watermark tied to the viewer makes such recordings traceable, which is the practical defence in those cases.',
    ],
    related: ['dynamic-watermarking', 'forensic-watermarking', 'widevine'],
    feature: 'app-integrity',
  },
  {
    slug: 'token-authentication',
    term: 'Token authentication',
    category: 'piracy-security',
    short:
      'Allowing playback only when the player presents a short-lived token that the content owner’s server issued for a specific viewer.',
    body: [
      'With token authentication, the video service does not decide on its own who may watch. The content owner’s application checks that the viewer is signed in and entitled to the video, then asks its backend to create a token. The player sends that token when it requests the manifest or a DRM licence.',
      'Tokens usually expire within minutes and can carry conditions such as the viewer’s ID, an allowed IP address or country, or the domain where playback may happen. A token copied from one session is therefore of little use to someone else.',
      'Tokens should be created only on a server, using a secret that never reaches the browser. Common formats include signed JSON Web Tokens and opaque one-time codes that the video service looks up.',
    ],
    related: ['signed-urls', 'multi-drm', 'dynamic-watermarking'],
    feature: 'video-api',
  },

  // ------------------------------------------------------------------- Video encoding
  {
    slug: 'bitrate',
    term: 'Bitrate',
    category: 'video-encoding',
    short:
      'The amount of data used per second of video, usually given in kilobits or megabits per second. It drives both quality and bandwidth.',
    body: [
      'Bitrate measures how many bits a stream uses for each second of playback. At a given resolution and codec, a higher bitrate generally means fewer compression artefacts, at the cost of larger files and more data for the viewer to download.',
      'Encoders can use a constant bitrate, which keeps data use steady, or a variable bitrate, which spends more bits on complex scenes and fewer on simple ones. Streaming services often use capped variable bitrate so quality improves without sudden spikes.',
      'Bitrate converts directly into delivery cost. A stream at 3 Mbps uses about 1.35 GB per hour of viewing (3 megabits × 3,600 seconds ÷ 8 bits per byte), so the choice of bitrates in an encoding ladder has a large effect on bandwidth bills.',
    ],
    related: ['abr', 'codec', 'transcoding'],
  },
  {
    slug: 'codec',
    term: 'Codec',
    category: 'video-encoding',
    short:
      'The algorithm that compresses and decompresses audio or video, such as H.264, HEVC, VP9, AV1, AAC or Opus.',
    body: [
      'A codec (coder-decoder) defines how raw video or audio is compressed for storage and transmission and how it is decoded for playback. Common video codecs are H.264 (AVC), H.265 (HEVC), VP9 and AV1. Common audio codecs are AAC and Opus.',
      'Newer codecs such as HEVC and AV1 can reach the same visual quality as H.264 at noticeably lower bitrates, but they take longer to encode and are not decoded in hardware on every older device. H.264 remains the most widely compatible choice.',
      'A codec is different from a container. MP4, MPEG-TS and WebM are containers that hold encoded streams plus timing and metadata. Streaming formats such as HLS and DASH then describe how those containers are split into segments.',
    ],
    related: ['transcoding', 'bitrate', 'cmaf'],
  },
  {
    slug: 'transcoding',
    term: 'Transcoding',
    category: 'video-encoding',
    short:
      'Decoding an uploaded video and re-encoding it into the resolutions, bitrates and formats needed for streaming.',
    body: [
      'Source files are usually large, high-bitrate masters in whatever format an editor exported. Transcoding decodes the source and encodes new versions, called renditions, at several resolutions and bitrates, often from 240p up to 1080p or 4K.',
      'The set of renditions is called an encoding ladder. A good ladder gives viewers on slow connections a watchable picture and viewers on fast connections full quality. Some services tune the ladder per video, since simple animation needs fewer bits than fast sport.',
      'After transcoding, the renditions are packaged into a streaming format such as HLS or DASH and, for protected content, encrypted. Packaging and encryption are separate steps from encoding, so the same renditions can serve more than one format.',
    ],
    related: ['codec', 'bitrate', 'abr', 'hls'],
    feature: 'video-hosting',
  },

  // ------------------------------------------------------------------- Playback and delivery
  {
    slug: 'abr',
    term: 'Adaptive bitrate streaming (ABR)',
    category: 'playback-delivery',
    short:
      'A technique where the player switches between several encoded qualities during playback to match the viewer’s network and device.',
    body: [
      'With adaptive bitrate streaming, each video is available in several renditions at different resolutions and bitrates. The manifest lists them all, and every rendition is split into segments that line up in time.',
      'The player measures how fast segments download and how much video is buffered, then picks the rendition to request next. If the connection slows, it steps down to avoid stalling. When there is headroom, it steps back up.',
      'ABR is the reason one link can serve a phone on mobile data and a smart TV on fibre. Both HLS and DASH are adaptive formats, and the quality of the experience depends on both the encoding ladder and the player’s switching logic.',
    ],
    related: ['bitrate', 'transcoding', 'hls', 'mpeg-dash'],
    feature: 'custom-player',
  },
  {
    slug: 'cdn',
    term: 'CDN (content delivery network)',
    category: 'playback-delivery',
    short:
      'A network of edge servers that cache video segments close to viewers, reducing start-up time, buffering and load on the origin.',
    body: [
      'A content delivery network places servers in many regions. When a viewer requests a segment, the nearest edge server returns it from its cache, or fetches it once from the origin storage and keeps it for the next viewer.',
      'Streaming suits CDNs well because segments are static files requested by many viewers. A high cache hit ratio means faster start-up, fewer stalls and lower cost at the origin.',
      'Large services often use more than one CDN and route each request to the provider performing best in that region. Access to cached segments can be restricted with signed URLs or tokens so the CDN does not serve content to anyone who finds a link.',
    ],
    related: ['signed-urls', 'abr', 'low-latency-hls'],
    feature: 'video-hosting',
  },
  {
    slug: 'signed-urls',
    term: 'Signed URLs',
    category: 'playback-delivery',
    short:
      'URLs that include an expiry time and a cryptographic signature, so a CDN or storage service only serves the file until the link expires.',
    body: [
      'A signed URL carries extra query parameters: typically an expiry timestamp, sometimes an allowed IP range or path prefix, and a signature computed over those values with a secret key. The CDN or storage service recomputes the signature and refuses the request if it does not match or the time has passed.',
      'Because streaming players request many segments, services often sign a path prefix or use signed cookies, so one authorisation covers a whole rendition rather than each file.',
      'Signed URLs stop links from working forever or being posted on other sites, but anyone holding a valid URL can use it until it expires. They work best with short lifetimes and alongside encryption and token-based playback authorisation.',
    ],
    related: ['token-authentication', 'cdn', 'aes-128'],
  },
];
