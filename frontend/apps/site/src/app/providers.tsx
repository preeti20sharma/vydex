'use client';

import { AppRouterCacheProvider } from '@mui/material-nextjs/v15-appRouter';
import { ThemeRoot } from '@vaultstream/ui';
import type { ReactNode } from 'react';

export function Providers({ children }: { children: ReactNode }) {
  return (
    // enableCssLayer puts MUI's styles in `@layer mui`, below Tailwind utilities.
    <AppRouterCacheProvider options={{ enableCssLayer: true }}>
      <ThemeRoot withStyledEngine={false}>{children}</ThemeRoot>
    </AppRouterCacheProvider>
  );
}
