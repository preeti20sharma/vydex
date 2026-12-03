import TextField from '@mui/material/TextField';
import { useMutation } from '@tanstack/react-query';
import { Card, CardHeader, useToast } from '@vaultstream/ui';
import { useState } from 'react';

import { api, ApiError, unwrap, type Me } from '../../lib/api';
import { keys, queryClient } from '../../lib/queries';
import { can } from '../../lib/permissions';

/** Organization profile. The name saves on blur, like every non-destructive dashboard form. */
export function OrganizationSettings({ me }: { me: Me }) {
  const toast = useToast();
  const org = me.active!.organization;
  const editable = can(me, 'manage_org');
  const [name, setName] = useState(org.name);
  const [error, setError] = useState<string | null>(null);

  const rename = useMutation({
    mutationFn: (value: string) =>
      unwrap(api.PATCH('/api/app/organization/', { body: { name: value } })),
    onSuccess: async (saved) => {
      setName(saved.name);
      setError(null);
      toast.saved();
      await queryClient.invalidateQueries({ queryKey: keys.me });
    },
    onError: (e) =>
      setError(e instanceof ApiError ? (e.fieldErrors().name ?? e.message) : 'Could not save.'),
  });

  function save() {
    const value = name.trim();
    if (value === org.name) return;
    if (value.length < 2) {
      setError('Use at least 2 characters.');
      return;
    }
    rename.mutate(value);
  }

  return (
    <Card>
      <CardHeader
        title="Organization"
        description={
          editable
            ? 'Changes save when you leave the field.'
            : 'Only owners and admins can change these.'
        }
      />
      <div className="grid max-w-lg gap-5">
        <TextField
          label="Account name"
          value={name}
          disabled={!editable}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          error={!!error}
          helperText={error ?? 'Shown to your team and on invoices.'}
          slotProps={{ htmlInput: { maxLength: 120 } }}
        />
        <dl className="grid grid-cols-2 gap-4 text-sm">
          <div className="flex flex-col-reverse">
            <dd className="font-mono text-text">{org.slug}</dd>
            <dt className="text-text-muted">Account ID</dt>
          </div>
          <div className="flex flex-col-reverse">
            <dd className="capitalize text-text">{org.role}</dd>
            <dt className="text-text-muted">Your permission</dt>
          </div>
        </dl>
      </div>
    </Card>
  );
}
