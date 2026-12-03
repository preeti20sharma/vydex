import { Button, type ButtonProps } from '@vaultstream/ui';
import { useHref, useLinkClickHandler } from 'react-router';

/** A Button that navigates inside the app like a router <Link> (real href, client-side click). */
export function ButtonLink({
  to,
  replace,
  ...rest
}: Omit<ButtonProps, 'href'> & { to: string; replace?: boolean }) {
  const href = useHref(to);
  const onClick = useLinkClickHandler<HTMLAnchorElement>(to, { replace });
  return <Button {...rest} href={href} onClick={onClick as unknown as ButtonProps['onClick']} />;
}
