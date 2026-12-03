import GoogleIcon from '@mui/icons-material/Google';
import MicrosoftIcon from '@mui/icons-material/Microsoft';
import Divider from '@mui/material/Divider';
import { Button, Tooltip } from '@vaultstream/ui';
import { useState } from 'react';

import { redirectToProvider } from '../lib/auth';
import { useAuthConfig } from '../lib/queries';

const PROVIDERS = [
  { id: 'google', label: 'Continue with Google', icon: <GoogleIcon /> },
  { id: 'microsoft', label: 'Continue with Microsoft', icon: <MicrosoftIcon /> },
];

/**
 * Google and Microsoft sign-in. A provider whose client id is not configured on the server shows
 * as disabled, so local setups without OAuth apps still render the real layout.
 */
export function SocialButtons({ dividerLabel = 'or use your email' }: { dividerLabel?: string }) {
  const { data: config } = useAuthConfig();
  const [pending, setPending] = useState<string | null>(null);
  const enabled = new Set(config?.socialaccount?.providers.map((p) => p.id) ?? []);

  return (
    <>
      <div className="grid gap-3">
        {PROVIDERS.map((p) => {
          const available = enabled.has(p.id);
          const button = (
            <span className="block">
              <Button
                variant="outline"
                fullWidth
                startIcon={p.icon}
                disabled={!available || pending !== null}
                loading={pending === p.id}
                onClick={() => {
                  setPending(p.id);
                  void redirectToProvider(p.id, '/app/auth/callback');
                }}
              >
                {p.label}
              </Button>
            </span>
          );
          return available ? (
            <span key={p.id}>{button}</span>
          ) : (
            <Tooltip key={p.id} title="Not set up on this server yet">
              {button}
            </Tooltip>
          );
        })}
      </div>
      <Divider className="my-6 text-xs text-text-muted">{dividerLabel}</Divider>
    </>
  );
}
