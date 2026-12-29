import type * as Preset from '@docusaurus/preset-classic';
import type { Config } from '@docusaurus/types';
import { readFileSync } from 'node:fs';
import { themes as prismThemes } from 'prism-react-renderer';

// Single brand source shared with the backend and the other apps.
const brand = JSON.parse(readFileSync(new URL('../../../brand.json', import.meta.url), 'utf8')) as {
  name: string;
  domain: string;
  tagline: string;
  playerGlobal: string;
};

// The interactive API reference (Swagger UI) is served by the Django backend.
const apiUrl = process.env.API_URL ?? 'http://localhost:8000';

const playerUrl = (process.env.PLAYER_URL ?? `https://player.${brand.domain}`).replace(/\/$/, '');

const config: Config = {
  title: `${brand.name} Docs`,
  tagline: brand.tagline,
  favicon: 'img/favicon.svg',
  url: process.env.DOCS_URL ?? `https://docs.${brand.domain}`,
  baseUrl: '/',
  onBrokenLinks: 'throw',
  markdown: {
    hooks: { onBrokenMarkdownLinks: 'throw' },
    preprocessor: ({ fileContent }) =>
      fileContent
        .replaceAll('%PLAYER_URL%', playerUrl)
        .replaceAll('%PLAYER_GLOBAL%', brand.playerGlobal),
  },
  i18n: { defaultLocale: 'en', locales: ['en'] },
  presets: [
    [
      'classic',
      {
        docs: { routeBasePath: '/', sidebarPath: './sidebars.ts' },
        blog: false,
        theme: { customCss: './src/css/custom.css' },
      } satisfies Preset.Options,
    ],
  ],
  themeConfig: {
    colorMode: { respectPrefersColorScheme: true },
    navbar: {
      title: brand.name,
      logo: { alt: brand.name, src: 'img/favicon.svg' },
      items: [
        { type: 'docSidebar', sidebarId: 'docs', position: 'left', label: 'Guides' },
        { href: `${apiUrl}/api/docs/`, label: 'API reference', position: 'left' },
      ],
    },
    footer: { style: 'dark', copyright: `© ${new Date().getFullYear()} ${brand.name}` },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
      additionalLanguages: ['bash', 'php', 'ruby', 'csharp', 'python', 'json'],
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
