/**
 * MUI theme built from the design tokens.
 *
 * - `cssVariables` with the `class` selector: MUI emits `--mui-*` variables and switches modes by the
 *   `.light` / `.dark` class on <html>, the same class Tailwind's `dark:` variant and tokens.css use.
 * - MUI spacing stays on its 8 px default so built-in component paddings are untouched; layout
 *   spacing uses Tailwind's 4 px scale.
 */
import { createTheme, type Theme, type ThemeOptions } from '@mui/material/styles';
import type {} from '@mui/material/themeCssVarsAugmentation';

import { colors, fonts, motion, radii, typeScale, type ColorMode } from './tokens';

const px = (n: number) => `${n / 16}rem`;

function palette(mode: ColorMode) {
  const c = colors[mode];
  return {
    primary: {
      main: c.primary,
      dark: c.primaryHover,
      light: c.primaryHover,
      contrastText: c.onPrimary,
    },
    secondary: { main: c.accent, contrastText: c.onAccent },
    success: { main: c.success, contrastText: c.onAccent },
    warning: { main: c.warning, contrastText: c.onAccent },
    error: { main: c.danger, contrastText: mode === 'light' ? '#FFFFFF' : '#1F0510' },
    info: { main: mode === 'light' ? '#0369A1' : '#38BDF8' },
    background: { default: c.bg, paper: c.card },
    text: { primary: c.text, secondary: c.textMuted },
    divider: c.border,
  };
}

const heading = {
  fontFamily: fonts.heading,
  fontWeight: 700,
  letterSpacing: '-0.02em',
} as const;

const fluid = (min: number, max: number) =>
  `clamp(${px(min)}, calc(${px(min)} + (${max} - ${min}) * ((100vw - 20rem) / 60)), ${px(max)})`;

const options: ThemeOptions = {
  cssVariables: { colorSchemeSelector: 'class', cssVarPrefix: 'mui' },
  colorSchemes: {
    light: { palette: palette('light') },
    dark: { palette: palette('dark') },
  },
  shape: { borderRadius: radii.button },
  typography: {
    fontFamily: fonts.body,
    fontSize: 14,
    htmlFontSize: 16,
    h1: { ...heading, fontSize: fluid(36, typeScale.display), lineHeight: 1.08 },
    h2: { ...heading, fontSize: fluid(30, typeScale.h1), lineHeight: 1.12 },
    h3: { ...heading, fontSize: fluid(26, typeScale.h2), lineHeight: 1.18 },
    h4: { ...heading, fontSize: px(typeScale.h3), lineHeight: 1.25 },
    h5: { ...heading, fontSize: px(typeScale.h4), lineHeight: 1.35 },
    h6: { ...heading, fontSize: px(typeScale.body), lineHeight: 1.4 },
    subtitle1: { fontSize: px(typeScale.body), fontWeight: 500, lineHeight: 1.5 },
    subtitle2: { fontSize: px(typeScale.small), fontWeight: 600, lineHeight: 1.5 },
    body1: { fontSize: px(typeScale.body), lineHeight: 1.6 },
    body2: { fontSize: px(typeScale.small), lineHeight: 1.55 },
    caption: { fontSize: px(typeScale.caption), lineHeight: 1.5 },
    overline: { fontSize: px(typeScale.caption), fontWeight: 600, letterSpacing: '0.08em' },
    button: { fontWeight: 600, textTransform: 'none', letterSpacing: 0 },
  },
  transitions: {
    easing: { easeOut: motion.easeOut },
    duration: {
      shortest: motion.durationFast,
      shorter: motion.durationFast,
      short: 200,
      standard: motion.durationBase,
    },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: { fontFeatureSettings: '"cv11", "ss01"', WebkitFontSmoothing: 'antialiased' },
        'code, kbd, pre, samp': { fontFamily: fonts.mono },
        ':focus-visible': { outline: '2px solid var(--ring)', outlineOffset: 2 },
        '@media (prefers-reduced-motion: reduce)': {
          '*, *::before, *::after': {
            animationDuration: '0.01ms !important',
            transitionDuration: '0.01ms !important',
            scrollBehavior: 'auto !important',
          },
        },
      },
    },
    MuiButtonBase: {
      defaultProps: { disableRipple: false },
      styleOverrides: {
        root: { '&.Mui-focusVisible': { outline: '2px solid var(--ring)', outlineOffset: 2 } },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: {
          borderRadius: radii.button,
          transition: `background-color ${motion.durationFast}ms, color ${motion.durationFast}ms, border-color ${motion.durationFast}ms`,
        },
        sizeSmall: { padding: '6px 12px', fontSize: px(13) },
        sizeMedium: { padding: '9px 18px', fontSize: px(14) },
        sizeLarge: { padding: '12px 24px', fontSize: px(16) },
        outlined: ({ theme }) => ({ borderColor: theme.vars.palette.divider }),
      },
    },
    MuiIconButton: {
      styleOverrides: { root: { borderRadius: radii.button } },
    },
    MuiPaper: {
      styleOverrides: { root: { backgroundImage: 'none' } },
    },
    MuiCard: {
      defaultProps: { elevation: 0 },
      styleOverrides: {
        root: ({ theme }) => ({
          borderRadius: radii.card,
          border: `1px solid ${theme.vars.palette.divider}`,
          boxShadow: 'var(--elevation-card)',
        }),
      },
    },
    MuiChip: {
      styleOverrides: {
        root: { borderRadius: radii.pill, fontWeight: 500 },
        sizeSmall: { height: 22, fontSize: px(12) },
      },
    },
    MuiTooltip: {
      defaultProps: { arrow: true, enterDelay: 200 },
      styleOverrides: {
        tooltip: { fontSize: px(12), padding: '6px 10px', borderRadius: 8, lineHeight: 1.45 },
      },
    },
    MuiDialog: {
      styleOverrides: { paper: { borderRadius: radii.card } },
    },
    MuiDrawer: {
      styleOverrides: { paper: { backgroundImage: 'none' } },
    },
    MuiMenu: {
      styleOverrides: {
        paper: ({ theme }) => ({
          borderRadius: 12,
          border: `1px solid ${theme.vars.palette.divider}`,
          boxShadow: 'var(--elevation-card)',
        }),
      },
    },
    MuiPopover: {
      styleOverrides: {
        paper: ({ theme }) => ({
          borderRadius: 16,
          border: `1px solid ${theme.vars.palette.divider}`,
          boxShadow: 'var(--elevation-card)',
        }),
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: { borderRadius: radii.input },
        notchedOutline: ({ theme }) => ({ borderColor: theme.vars.palette.divider }),
      },
    },
    MuiTab: {
      styleOverrides: { root: { textTransform: 'none', fontWeight: 600, minHeight: 44 } },
    },
    MuiTabs: {
      styleOverrides: { root: { minHeight: 44 }, indicator: { height: 3, borderRadius: 3 } },
    },
    MuiAccordion: {
      defaultProps: { disableGutters: true, elevation: 0 },
      styleOverrides: {
        root: ({ theme }) => ({
          borderRadius: 16,
          border: `1px solid ${theme.vars.palette.divider}`,
          '&::before': { display: 'none' },
          '&:first-of-type, &:last-of-type': { borderRadius: 16 },
        }),
      },
    },
    MuiLinearProgress: {
      styleOverrides: { root: { height: 8, borderRadius: 999 }, bar: { borderRadius: 999 } },
    },
    MuiSkeleton: {
      defaultProps: { animation: 'wave' },
    },
    MuiTableCell: {
      styleOverrides: {
        head: ({ theme }) => ({
          fontWeight: 600,
          color: theme.vars.palette.text.secondary,
          backgroundColor: theme.vars.palette.background.paper,
        }),
        root: ({ theme }) => ({ borderColor: theme.vars.palette.divider }),
      },
    },
    MuiToggleButton: {
      styleOverrides: { root: { textTransform: 'none', fontWeight: 600 } },
    },
  },
};

export const theme: Theme = createTheme(options);
export { options as themeOptions };
