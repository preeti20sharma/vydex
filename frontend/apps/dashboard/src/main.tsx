import { QueryClientProvider } from '@tanstack/react-query';
import { ThemeRoot } from '@vaultstream/ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';

import { queryClient } from './lib/queries';
import { createRouter } from './router';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('#root missing');

const router = createRouter();

createRoot(root).render(
  <StrictMode>
    <ThemeRoot withToasts>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ThemeRoot>
  </StrictMode>,
);
