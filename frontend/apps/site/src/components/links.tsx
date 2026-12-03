'use client';

import { Button, type ButtonProps } from '@vaultstream/ui';
import NextLink from 'next/link';
import type { ComponentProps } from 'react';

const isExternal = (href: string) => /^(https?:)?\/\//.test(href) || href.startsWith('mailto:');

/** A link styled as a design-system Button. Internal paths use client-side navigation. */
export function ButtonLink({ href, ...props }: ButtonProps & { href: string }) {
  if (isExternal(href) || href.startsWith('/app/')) return <Button href={href} {...props} />;
  return <Button href={href} LinkComponent={NextLink} {...props} />;
}

/** Plain text link with the site's link styling. */
export function TextLink({ className = '', ...props }: ComponentProps<typeof NextLink>) {
  return (
    <NextLink
      className={`font-medium text-primary underline-offset-4 hover:underline ${className}`}
      {...props}
    />
  );
}
