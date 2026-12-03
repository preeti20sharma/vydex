'use client';

import MuiButton, { type ButtonProps as MuiButtonProps } from '@mui/material/Button';
import { forwardRef } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'destructive';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends Omit<MuiButtonProps, 'variant' | 'color' | 'size'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner, keeps the width, and blocks clicks. */
  loading?: boolean;
}

const SIZE: Record<ButtonSize, MuiButtonProps['size']> = { sm: 'small', md: 'medium', lg: 'large' };

const VARIANT: Record<ButtonVariant, Pick<MuiButtonProps, 'variant' | 'color' | 'sx'>> = {
  primary: { variant: 'contained', color: 'primary' },
  secondary: {
    variant: 'contained',
    color: 'primary',
    sx: {
      backgroundColor: 'var(--primary-soft)',
      color: 'var(--primary)',
      '&:hover': { backgroundColor: 'var(--primary-soft)', filter: 'brightness(0.96)' },
    },
  },
  outline: { variant: 'outlined', color: 'primary' },
  ghost: { variant: 'text', color: 'inherit' },
  destructive: { variant: 'contained', color: 'error' },
};

/**
 * The one button. Five variants, three sizes, and a loading state.
 *
 * ```tsx
 * <Button variant="primary" size="lg" loading={saving}>Save</Button>
 * ```
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading = false, disabled, sx, ...rest },
  ref,
) {
  const v = VARIANT[variant];
  return (
    <MuiButton
      ref={ref}
      variant={v.variant}
      color={v.color}
      size={SIZE[size]}
      loading={loading}
      disabled={disabled}
      aria-busy={loading || undefined}
      sx={[...(v.sx ? [v.sx] : []), ...(Array.isArray(sx) ? sx : sx ? [sx] : [])]}
      {...rest}
    />
  );
});
