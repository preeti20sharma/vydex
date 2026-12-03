'use client';

import CssBaseline from '@mui/material/CssBaseline';
import GlobalStyles from '@mui/material/GlobalStyles';
import { StyledEngineProvider, ThemeProvider } from '@mui/material/styles';
import type { ReactNode } from 'react';

import { theme } from './theme';
import { ToastProvider } from './components/Toast';

/** Layer order shared with Tailwind: utilities win over MUI without `!important`. */
export const CSS_LAYER_ORDER = '@layer theme, base, mui, components, utilities;';

export interface ThemeRootProps {
  children: ReactNode;
  /**
   * Wrap in `StyledEngineProvider enableCssLayer`. Vite apps keep the default; Next.js passes
   * `false` because `AppRouterCacheProvider options={{ enableCssLayer: true }}` does the same job.
   */
  withStyledEngine?: boolean;
  /** Mount the notistack toast provider (dashboard). */
  withToasts?: boolean;
  defaultMode?: 'light' | 'dark' | 'system';
}

export function ThemeRoot({
  children,
  withStyledEngine = true,
  withToasts = false,
  defaultMode = 'system',
}: ThemeRootProps) {
  const content = (
    <ThemeProvider theme={theme} defaultMode={defaultMode} disableTransitionOnChange>
      <GlobalStyles styles={CSS_LAYER_ORDER} />
      <CssBaseline enableColorScheme />
      {withToasts ? <ToastProvider>{children}</ToastProvider> : children}
    </ThemeProvider>
  );
  return withStyledEngine ? (
    <StyledEngineProvider enableCssLayer>{content}</StyledEngineProvider>
  ) : (
    content
  );
}
