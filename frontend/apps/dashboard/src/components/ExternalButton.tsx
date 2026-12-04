import { Button, type ButtonProps } from '@vaultstream/ui';

/** A Button that opens its href in a new tab (an invoice print view, a docs page, a calendar). */
export function ExternalButton(props: ButtonProps) {
  const newTab = { target: '_blank', rel: 'noreferrer' };
  return <Button {...props} {...newTab} />;
}
