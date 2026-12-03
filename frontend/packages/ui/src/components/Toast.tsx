'use client';

import { SnackbarProvider, useSnackbar, type OptionsObject } from 'notistack';
import { useMemo, type ReactNode } from 'react';

export function ToastProvider({ children }: { children: ReactNode }) {
  return (
    <SnackbarProvider
      maxSnack={3}
      autoHideDuration={4000}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      preventDuplicate
    >
      {children}
    </SnackbarProvider>
  );
}

export interface Toaster {
  success: (message: ReactNode, options?: OptionsObject) => void;
  error: (message: ReactNode, options?: OptionsObject) => void;
  info: (message: ReactNode, options?: OptionsObject) => void;
  warning: (message: ReactNode, options?: OptionsObject) => void;
  /** The short confirmation shown after an autosave-on-blur field is stored. */
  saved: () => void;
}

/** Toasts for the dashboard. Errors stay until dismissed; everything else hides after 4 s. */
export function useToast(): Toaster {
  const { enqueueSnackbar } = useSnackbar();
  return useMemo(
    () => ({
      success: (m, o) => enqueueSnackbar(m, { variant: 'success', ...o }),
      error: (m, o) =>
        enqueueSnackbar(m, { variant: 'error', persist: false, autoHideDuration: 8000, ...o }),
      info: (m, o) => enqueueSnackbar(m, { variant: 'info', ...o }),
      warning: (m, o) => enqueueSnackbar(m, { variant: 'warning', ...o }),
      saved: () =>
        enqueueSnackbar('Saved', { variant: 'success', autoHideDuration: 1500, key: 'autosave' }),
    }),
    [enqueueSnackbar],
  );
}
