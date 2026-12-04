import type * as Preset from '@docusaurus/preset-classic';
import type { Config } from '@docusaurus/types';
import type * as OpenApiPlugin from 'docusaurus-plugin-openapi-docs';
import { existsSync, readFileSync } from 'node:fs';
import { themes as prismThemes } from 'prism-react-renderer';

// Single brand source shared with the backend and the other apps.
const brand = JSON.parse(readFileSync(new URL('../../../brand.json', import.meta.url), 'utf8')) as {
  name: string;
  domain: string;
  tagline: string;
  playerGlobal: string;
};

// Hosts used in the guides' copy-paste examples. Override them for a self-hosted deployment.
const trimSlash = (url: string) => url.replace(/\/$/, '');
const apiUrl = trimSlash(process.env.DOCS_API_URL ?? `https://api.${brand.domain}`);
const playerUrl = trimSlash(process.env.DOCS_PLAYER_URL ?? `https://player.${brand.domain}`);

/** Guides write %BRAND%, %API_URL%, %PLAYER_URL% and %PLAYER_GLOBAL%; this fills them in. */
const TOKENS: Record<string, string> = {
  '%BRAND%': brand.name,
  '%API_URL%': apiUrl,
  '%PLAYER_URL%': playerUrl,
  '%PLAYER_GLOBAL%': brand.playerGlobal,
};

// The public API spec, copied from backend/openapi-public.yml by scripts/copy-openapi.mjs.
const specPath = 'static/openapi-public.yml';
if (!existsSync(new URL(specPath, import.meta.url))) {
  throw new Error(
    `${specPath} is missing. Run "node scripts/copy-openapi.mjs" (pnpm build runs it for you).`,
  );
}

const config: Config = {
  title: `${brand.name} Docs`,
  tagline: brand.tagline,
  favicon: 'img/favicon.svg',
  url: process.env.DOCS_URL ?? `https://docs.${brand.domain}`,
  baseUrl: '/',
  onBrokenLinks: 'throw',
  onBrokenAnchors: 'throw',
  markdown: {
    hooks: { onBrokenMarkdownLinks: 'throw' },
    preprocessor: ({ fileContent }) =>
      fileContent.replace(/%(BRAND|API_URL|PLAYER_URL|PLAYER_GLOBAL)%/g, (t) => TOKENS[t] ?? t),
  },
  i18n: { defaultLocale: 'en', locales: ['en'] },
  presets: [
    [
      'classic',
      {
        docs: {
          routeBasePath: '/',
          sidebarPath: './sidebars.ts',
          // Renders the generated API pages; ordinary guides look the same as before.
          docItemComponent: '@theme/ApiItem',
        },
        blog: false,
        theme: { customCss: './src/css/custom.css' },
      } satisfies Preset.Options,
    ],
  ],
  plugins: [
    [
      'docusaurus-plugin-openapi-docs',
      {
        id: 'api',
        docsPluginId: 'classic',
        config: {
          public: {
            specPath,
            // Generated on every build (scripts in package.json); not checked in.
            outputDir: 'docs/api',
            infoTemplate: 'api-templates/info.mustache',
            downloadUrl: '/openapi-public.yml',
            hideSendButton: true,
            sidebarOptions: { groupPathsBy: 'tag', categoryLinkSource: 'tag' },
          } satisfies OpenApiPlugin.Options,
        },
      },
    ],
  ],
  themes: ['docusaurus-theme-openapi-docs'],
  themeConfig: {
    colorMode: { respectPrefersColorScheme: true },
    navbar: {
      title: brand.name,
      logo: { alt: brand.name, src: 'img/favicon.svg' },
      items: [
        { type: 'docSidebar', sidebarId: 'docs', position: 'left', label: 'Guides' },
        { to: '/api', label: 'API reference', position: 'left', activeBaseRegex: '^/api' },
        { href: 'pathname:///openapi-public.yml', label: 'OpenAPI spec', position: 'right' },
      ],
    },
    footer: {
      style: 'dark',
      links: [
        {
          title: 'Get started',
          items: [
            { label: 'Quickstart', to: '/quickstart' },
            { label: 'Authentication', to: '/authentication' },
            { label: 'Errors', to: '/errors' },
          ],
        },
        {
          title: 'Guides',
          items: [
            { label: 'Uploading videos', to: '/uploading' },
            { label: 'OTPs and policies', to: '/otp-and-policies' },
            { label: 'Webhooks', to: '/webhooks' },
          ],
        },
        {
          title: 'Reference',
          items: [
            { label: 'API reference', to: '/api' },
            { label: 'Player URL parameters', to: '/player-parameters' },
            { label: 'player.js', to: '/player-sdk' },
          ],
        },
      ],
      copyright: `© ${new Date().getFullYear()} ${brand.name}`,
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
      additionalLanguages: ['bash', 'php', 'ruby', 'csharp', 'python', 'json', 'http'],
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
