/**
 * Design tokens: the one source for colours, type, shape, spacing and motion.
 *
 * `tokens.css` (package root) is generated from this file (`pnpm tokens`) and a unit test fails if the
 * two drift. Tailwind maps its theme onto those CSS variables (`tailwind.css`), and the MUI theme
 * (`theme.ts`) is built from the same values, so every app reads one palette.
 */

export type ColorMode = 'light' | 'dark';

export interface ColorTokens {
  primary: string;
  primaryHover: string;
  /** Text/icon colour on a `primary` surface (WCAG AA in both modes). */
  onPrimary: string;
  /** Tinted background for selected rows, soft buttons, chips. */
  primarySoft: string;
  accent: string;
  onAccent: string;
  /** Hero and code surfaces. */
  ink: string;
  bg: string;
  card: string;
  border: string;
  text: string;
  textMuted: string;
  success: string;
  warning: string;
  danger: string;
  /**
   * Status colours for text and icons: 4.5:1 on the card, the page and the 14 % tinted badge
   * background in light mode (the fills above are too light for text there). Same as the fills in
   * dark mode, where those already pass.
   */
  successStrong: string;
  warningStrong: string;
  dangerStrong: string;
  /** Focus ring colour. */
  ring: string;
}

export const colors: Record<ColorMode, ColorTokens> = {
  light: {
    primary: '#0F766E',
    primaryHover: '#115E59',
    onPrimary: '#FFFFFF',
    primarySoft: 'rgba(15, 118, 110, 0.08)',
    accent: '#F59E0B',
    onAccent: '#0B1220',
    ink: '#0B1220',
    bg: '#F8FAFC',
    card: '#FFFFFF',
    border: '#E2E8F0',
    text: '#0F172A',
    textMuted: '#475569',
    success: '#10B981',
    warning: '#F59E0B',
    danger: '#E11D48',
    successStrong: '#047857',
    warningStrong: '#92400E',
    dangerStrong: '#BE123C',
    ring: '#0F766E',
  },
  dark: {
    primary: '#14B8A6',
    primaryHover: '#2DD4BF',
    onPrimary: '#042F2E',
    primarySoft: 'rgba(20, 184, 166, 0.14)',
    accent: '#FBBF24',
    onAccent: '#0B1220',
    ink: '#050913',
    bg: '#0B1220',
    card: '#111A2E',
    border: '#1E293B',
    text: '#E2E8F0',
    textMuted: '#94A3B8',
    success: '#34D399',
    warning: '#FBBF24',
    danger: '#FB7185',
    successStrong: '#34D399',
    warningStrong: '#FBBF24',
    dangerStrong: '#FB7185',
    ring: '#2DD4BF',
  },
};

/**
 * The "Fallback" faces (styles/fonts.css) are local Arial resized to the web font's width, so
 * text that paints before the web font arrives wraps the same way and nothing shifts on swap.
 */
export const fonts = {
  heading:
    "'Plus Jakarta Sans Variable', 'Plus Jakarta Sans', 'Plus Jakarta Sans Fallback', ui-sans-serif, system-ui, sans-serif",
  body: "'Inter Variable', 'Inter', 'Inter Fallback', ui-sans-serif, system-ui, sans-serif",
  mono: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
} as const;

/** Type scale in px: display, h1, h2, h3, h4, body, small, caption. */
export const typeScale = {
  display: 56,
  h1: 44,
  h2: 34,
  h3: 26,
  h4: 20,
  body: 16,
  small: 14,
  caption: 12,
} as const;

export const radii = {
  button: 10,
  input: 10,
  card: 20,
  pill: 9999,
} as const;

export const shadows = {
  card: {
    light: '0 1px 2px rgba(15, 118, 110, 0.06), 0 8px 24px rgba(15, 118, 110, 0.08)',
    dark: '0 1px 2px rgba(0, 0, 0, 0.4), 0 8px 24px rgba(0, 0, 0, 0.35)',
  },
  cardHover: {
    light: '0 2px 4px rgba(15, 118, 110, 0.08), 0 14px 32px rgba(15, 118, 110, 0.12)',
    dark: '0 2px 4px rgba(0, 0, 0, 0.45), 0 14px 32px rgba(0, 0, 0, 0.45)',
  },
} as const;

export const layout = {
  /** 4 px spacing base (Tailwind's default `--spacing: 0.25rem`). */
  spacingBase: 4,
  sectionPaddingDesktop: 96,
  sectionPaddingMobile: 64,
  contentMaxWidth: 1200,
} as const;

export const motion = {
  durationFast: 150,
  durationBase: 300,
  easeOut: 'cubic-bezier(0.16, 1, 0.3, 1)',
  revealDistance: 12,
  hoverLift: -2,
} as const;

const kebab = (s: string) => s.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);

/** Renders `tokens.css`. Light values sit on `:root` and `.light`, dark values on `.dark`. */
export function renderTokensCss(): string {
  const colorBlock = (mode: ColorMode) =>
    Object.entries(colors[mode])
      .map(([k, v]) => `  --${kebab(k)}: ${v};`)
      .join('\n');

  const shared = [
    `  --font-family-heading: ${fonts.heading};`,
    `  --font-family-body: ${fonts.body};`,
    `  --font-family-mono: ${fonts.mono};`,
    ...Object.entries(typeScale).map(([k, v]) => `  --text-size-${k}: ${v / 16}rem;`),
    ...Object.entries(radii).map(([k, v]) => `  --corner-${k}: ${v}px;`),
    `  --section-pad: ${layout.sectionPaddingMobile}px;`,
    `  --content-max: ${layout.contentMaxWidth}px;`,
    `  --duration-fast: ${motion.durationFast}ms;`,
    `  --duration-base: ${motion.durationBase}ms;`,
    `  --ease-out: ${motion.easeOut};`,
  ].join('\n');

  return [
    '/* Generated from src/tokens.ts by `pnpm tokens`. Do not edit by hand. */',
    '',
    ':root,',
    '.light {',
    '  color-scheme: light;',
    colorBlock('light'),
    `  --elevation-card: ${shadows.card.light};`,
    `  --elevation-card-hover: ${shadows.cardHover.light};`,
    '}',
    '',
    '.dark {',
    '  color-scheme: dark;',
    colorBlock('dark'),
    `  --elevation-card: ${shadows.card.dark};`,
    `  --elevation-card-hover: ${shadows.cardHover.dark};`,
    '}',
    '',
    ':root {',
    shared,
    '}',
    '',
    `@media (min-width: 768px) {`,
    '  :root {',
    `    --section-pad: ${layout.sectionPaddingDesktop}px;`,
    '  }',
    '}',
    '',
  ].join('\n');
}
