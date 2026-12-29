import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { ThemeRoot } from '@vaultstream/ui';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';

import { queryClient } from '../lib/queries';
import { routes } from '../router';

/** Render the real route tree at `path` (without the /app basename). */
export function renderApp(path: string) {
  queryClient.clear();
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const utils = render(
    <ThemeRoot withToasts>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ThemeRoot>,
  );
  return { ...utils, router };
}

/** Render one component with the app's providers and a router, without the rest of the page. */
export function renderWithProviders(element: ReactNode) {
  queryClient.clear();
  const router = createMemoryRouter([{ path: '*', element }]);
  return render(
    <ThemeRoot withToasts>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ThemeRoot>,
  );
}
